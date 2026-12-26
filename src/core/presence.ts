/** What Deadlock is doing right now, read from console.log, and what Discord shows for it. */

import { parseLogLine, type LogEvent } from "./logParser.ts";
import { t } from "./text.ts";

export type Place = "menu" | "hideout" | "queue" | "match" | "sandbox" | "tutorial" | "watching";

export interface Presence {
  place: Place;
  /** ms, when the place, or the clock of the match, started */
  since: number;
  hideoutAt: number | null;
  /** Hero of the Hideout, as in the log: "hero_viper". */
  heroClass: string | null;
  matchId: string | null;
  party: number;
  /** When the game opened: a queue from the menu goes back to this time. */
  openedAt: number;
  /** The last map named. A count of players is about the party only in the Hideout. */
  map: string | null;
  /** The Hideout loaded on this computer and its first hero, the player's own, has not come yet. */
  awaitsHero: boolean;
  /** The number of the player in that Hideout. It stays when they change their hero, and each bot has its own. */
  heroSlot: string | null;
  /** The clock of this match already started. */
  clocked: boolean;
  /** Who was seen coming into the party, so that nobody is counted twice. */
  joined: readonly number[];
}

export type MatchMode = "standard" | "ranked" | "brawl";

export interface Activity {
  details: string;
  state?: string;
  since: number;
  party?: { size: number; max: number };
  picture?: { url: string; name: string };
}

export interface PresenceHero {
  id: number;
  className: string;
  name: string;
  image: string | null;
  hideout?: string | undefined;
}

const PARTY_MAX = 6;
const BRAWL_MAX = 4;

/** Every pattern starts where the message starts, so that chat text cannot imitate the game. */
const TIME = /^\uFEFF?(?:\d\d\/\d\d \d\d:\d\d:\d\d )?/;
const MAP = /^(?:\[Client\] Map: "([^"]*)"|\[(?:Client|Server)\] Created physics for (\S+))/;
const HERO = /^\[Server\] Loaded hero (\d+)\/(hero_\w+)/;
const PLAYERS = /^\[Client\] Players: (\d+) \(\d+ bots\) \/ \d+ humans/;
const QUEUE = /^\[GCClient\] Send msg \d+ \(k_EMsgClientToGC(Start|Stop)Matchmaking\)/;
const BROADCAST = /^(?:\[\w+\] )*Playing Broadcast/;
const NO_LOBBY = /^\[Hideout\] Hideout Lobby Connection State: NoLobby \(0\)/;

/** The game has just opened. */
export const openPresence = (at: number): Presence => ({
  place: "menu",
  since: at,
  hideoutAt: null,
  heroClass: null,
  matchId: null,
  party: 1,
  openedAt: at,
  map: null,
  awaitsHero: false,
  heroSlot: null,
  clocked: false,
  joined: [],
});

/** The same object when nothing changes, so that the caller can compare by identity. */
function change(presence: Presence, next: Partial<Presence>): Presence {
  const differs = Object.entries(next).some(([key, value]) => presence[key as keyof Presence] !== value);
  return differs ? { ...presence, ...next } : presence;
}

const alone = (presence: Presence): Presence =>
  change(presence, { party: 1, joined: presence.joined.length ? [] : presence.joined });

/** Arrives somewhere that is not a match, unless it is there already. */
function go(presence: Presence, place: Place, at: number): Presence {
  if (presence.place === place) return presence;
  const hideoutAt = place === "hideout" ? at : presence.hideoutAt;
  return { ...presence, place, since: at, hideoutAt, matchId: null };
}

function onMap(presence: Presence, map: string, at: number): Presence {
  const named = change(presence, { map });
  if (map === "dl_hideout") return go(named, "hideout", at);
  if (map === "hero_testing") return go(named, "sandbox", at);
  if (map === "new_player_basics") return go(named, "tutorial", at);
  return named;
}

function onParty(presence: Presence, event: Extract<LogEvent, { type: "party" }>, me: number | null): Presence {
  const { accountId, joined } = event;
  // My own arrival says nothing about how many were there: the count of the Hideout does.
  if (accountId === me) return joined ? presence : alone(presence);
  if (joined) {
    if (presence.joined.includes(accountId)) return presence;
    const party = Math.min(presence.party + 1, PARTY_MAX);
    return { ...presence, party, joined: [...presence.joined, accountId] };
  }
  const known = presence.joined.includes(accountId);
  const rest = known ? presence.joined.filter((id) => id !== accountId) : presence.joined;
  return change(presence, { party: Math.max(presence.party - 1, 1), joined: rest });
}

/** `at` is the time of the line, and `me` the account of the player. */
export function presenceAfter(presence: Presence, line: string, at: number, me: number | null): Presence {
  const text = line.replace(TIME, "").trimEnd();
  const { place } = presence;

  const map = MAP.exec(text);
  if (map) {
    const next = onMap(presence, map[1] ?? map[2] ?? "", at);
    // Only a Hideout of this computer has a server here: at a friend's, the hero of before stays.
    return text.startsWith("[Server]") && map[2] === "dl_hideout" ? change(next, { awaitsHero: true }) : next;
  }

  const hero = HERO.exec(text);
  if (hero) {
    const [, heroSlot = "", heroClass = ""] = hero;
    // The first one is the player, the others are bots and friends. Other maps load heroes too.
    const isMine = presence.awaitsHero || heroSlot === presence.heroSlot;
    if (!isMine || presence.map !== "dl_hideout") return presence;
    return change(presence, { heroClass, heroSlot, awaitsHero: false });
  }

  const players = PLAYERS.exec(text)?.[1];
  if (players) {
    if (place === "match" || presence.map !== "dl_hideout") return presence;
    // After a match each one comes back at their own pace: who is still loading did not leave the party.
    const known = 1 + presence.joined.length;
    return change(presence, { party: Math.min(Math.max(Number(players), known), PARTY_MAX) });
  }

  const queue = QUEUE.exec(text)?.[1];
  if (queue === "Start") return place === "menu" || place === "hideout" ? go(presence, "queue", at) : presence;
  if (queue === "Stop") {
    if (place !== "queue") return presence;
    const { hideoutAt, openedAt } = presence;
    return { ...presence, place: hideoutAt === null ? "menu" : "hideout", since: hideoutAt ?? openedAt };
  }

  if (BROADCAST.test(text)) return go(presence, "watching", at);
  if (NO_LOBBY.test(text)) return place === "hideout" ? alone(presence) : presence;

  const event = parseLogLine(line);
  switch (event?.type) {
    case "match-created": {
      const { matchId } = event;
      // The game says it again when it connects again: the clock goes on.
      if (place === "match" && presence.matchId === matchId) return presence;
      return { ...presence, place: "match", since: at, matchId, clocked: false };
    }
    case "clock-started":
      return place === "match" && !presence.clocked ? { ...presence, since: at, clocked: true } : presence;
    case "party":
    case "party-closed": {
      const next = event.type === "party" ? onParty(presence, event, me) : alone(presence);
      // The size stays during a match, but who left has to count again when they come back.
      return place === "match" ? change(presence, { joined: next.joined }) : next;
    }
    default:
      return presence;
  }
}

/** The words are the ones of the game itself. */
function detailsOf(place: Place, hero: PresenceHero | undefined, mode: MatchMode | null): string {
  switch (place) {
    case "menu":
      return t("Main Menu");
    case "hideout":
      return hero?.hideout || t("Relaxing In The Hideout");
    case "queue":
      return t("Finding Match");
    case "watching":
      return t("Spectating a Match");
    case "sandbox":
      return t("Sandbox Mode"); // The log does not say with which hero.
    case "tutorial":
      return t("Tutorial");
    case "match": {
      if (!mode && !hero) return t("In a Match");
      const names = { standard: t("Standard"), ranked: t("Ranked"), brawl: t("Street Brawl") };
      const called = mode ? names[mode] : "Deadlock";
      return hero ? t("{mode}: {hero}", { mode: called, hero: hero.name }) : called;
    }
  }
}

export function activityOf(
  presence: Presence,
  facts: { heroes: readonly PresenceHero[]; matchHeroId: number | null; mode: MatchMode | null },
): Activity {
  const { place, since, heroClass } = presence;
  const { heroes, matchHeroId, mode } = facts;
  const hero = heroes.find((known) => (place === "match" ? known.id === matchHeroId : known.className === heroClass));
  const activity: Activity = { details: detailsOf(place, hero, mode), since };
  if (place === "hideout" || place === "queue" || place === "match") {
    const max = mode === "brawl" ? BRAWL_MAX : PARTY_MAX;
    activity.state = presence.party > 1 ? t("In a Party") : t("Playing Solo");
    activity.party = { size: Math.min(presence.party, max), max };
  }
  const pictured = place === "hideout" || place === "queue" || place === "match";
  if (pictured && hero?.image) activity.picture = { url: hero.image, name: hero.name };
  return activity;
}
