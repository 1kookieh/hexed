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
  /** The model that the camera follows in a Hideout, when it was named after "heroClass". */
  heroModel: string | null;
  matchId: string | null;
  party: number;
  /** When the game opened: a queue from the menu goes back to this time. */
  openedAt: number;
  /** The last map named. A count of players is about the party only in the Hideout. */
  map: string | null;
  /** The Hideout loaded on this computer and the hero of the player has not come yet. */
  awaitsHero: boolean;
  /** The number of the player in that Hideout. It stays when they change their hero, and each bot has its own. */
  heroSlot: string | null;
  /** The numbers of the bots there. Their heroes may load before the one of the player. */
  bots: readonly string[];
  /** The clock of this match already started. */
  clocked: boolean;
  /** Who was seen coming into the party, so that nobody is counted twice. */
  joined: readonly number[];
  /** Somebody else is in the party, and the log never said who: the ones who were there before the player. */
  hasStranger: boolean;
  /** The size that the mod counts on the screen. It goes before the lines of the game. Null without the mod. */
  counted: number | null;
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
  model?: string | undefined;
}

const PARTY_MAX = 6;
const BRAWL_MAX = 4;

/** Every pattern starts where the message starts, so that chat text cannot imitate the game. */
const TIME = /^\uFEFF?(?:\d\d\/\d\d \d\d:\d\d:\d\d )?/;
const MAP = /^(?:\[Client\] Map: "([^"]*)"|\[(?:Client|Server)\] Created physics for (\S+))/;
const HERO = /^\[Server\] Loaded hero (\d+)\/(hero_\w+)/;
const BOT = /^Created bot (\d+)\/hero_/;
/** Follows a line about the same model without a time of its own, so it may start with a space. */
const CAMERA = /^(?:\[Client\])? ?VMDL Camera Pose Success! "(models\/heroes[\w/]+)\.vmdl"/;
const PLAYERS = /^\[Client\] Players: (\d+) \(\d+ bots\) \/ \d+ humans/;
const QUEUE = /^\[GCClient\] Send msg \d+ \(k_EMsgClientToGC(Start|Stop)Matchmaking\)/;
const BROADCAST = /^(?:\[\w+\] )*Playing Broadcast/;
/** The Hideout that a party shares: 0 is none, and -1 is a match or a game that still opens. */
const SHARED = /^\[Hideout\] Hideout Lobby Connection State: \w+ \((-?\d+)\)/;

/** The game has just opened. */
export const openPresence = (at: number): Presence => ({
  place: "menu",
  since: at,
  hideoutAt: null,
  heroClass: null,
  heroModel: null,
  matchId: null,
  party: 1,
  openedAt: at,
  map: null,
  awaitsHero: false,
  heroSlot: null,
  bots: [],
  clocked: false,
  joined: [],
  hasStranger: false,
  counted: null,
});

/** The same object when nothing changes, so that the caller can compare by identity. */
function change(presence: Presence, next: Partial<Presence>): Presence {
  const differs = Object.entries(next).some(([key, value]) => presence[key as keyof Presence] !== value);
  return differs ? { ...presence, ...next } : presence;
}

const alone = (presence: Presence): Presence =>
  change(presence, { party: 1, joined: presence.joined.length ? [] : presence.joined, hasStranger: false });

/** The player and everybody known to be with them. The count of the Hideout misses who has not loaded it yet. */
const known = ({ joined, hasStranger }: Presence): number =>
  Math.min(1 + joined.length + Number(hasStranger), PARTY_MAX);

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
  // Nobody joins an empty party. The count of the Hideout says whether there were more.
  if (accountId === me) return joined ? { ...alone(presence), party: 2, hasStranger: true } : alone(presence);
  if (joined) {
    if (presence.joined.includes(accountId)) return presence;
    const party = Math.min(presence.party + 1, PARTY_MAX);
    return { ...presence, party, joined: [...presence.joined, accountId] };
  }
  const left = presence.joined.includes(accountId)
    ? { ...presence, joined: presence.joined.filter((id) => id !== accountId) }
    : change(presence, { hasStranger: false });
  return change(left, { party: Math.max(presence.party - 1, known(left)) });
}

/** `at` is the time of the line, and `me` the account of the player. */
export function presenceAfter(presence: Presence, line: string, at: number, me: number | null): Presence {
  const next = afterLine(presence, line, at, me);
  // The mod writes only a change, so no line of the game may move the size away. It stays during a match.
  return next.counted === null || next.place === "match" ? next : change(next, { party: next.counted });
}

function afterLine(presence: Presence, line: string, at: number, me: number | null): Presence {
  const text = line.replace(TIME, "").trimEnd();
  const { place } = presence;

  const map = MAP.exec(text);
  if (map) {
    // A map that begins to load: the number is of the Hideout before.
    const before = map[1] === undefined ? presence : change(presence, { heroSlot: null });
    const next = onMap(before, map[1] ?? map[2] ?? "", at);
    // Only a Hideout of this computer has a server here: at a friend's, only the camera tells the hero.
    const isOwn = text.startsWith("[Server]") && map[2] === "dl_hideout";
    return isOwn ? change(next, { awaitsHero: true, bots: next.bots.length ? [] : next.bots }) : next;
  }

  const bot = BOT.exec(text)?.[1];
  if (bot) return presence.bots.includes(bot) ? presence : { ...presence, bots: [...presence.bots, bot] };

  const hero = HERO.exec(text);
  if (hero) {
    const [, heroSlot = "", heroClass = ""] = hero;
    // The first one that is not a bot is the player, the others are friends. Other maps load heroes too.
    const isMine = presence.awaitsHero ? !presence.bots.includes(heroSlot) : heroSlot === presence.heroSlot;
    if (!isMine || presence.map !== "dl_hideout") return presence;
    return change(presence, { heroClass, heroSlot, heroModel: null, awaitsHero: false });
  }

  // In a match the camera also follows the others. In a Hideout it leaves the player only for an instant, and in the own
  // one the lines above are enough.
  const heroModel = CAMERA.exec(text)?.[1];
  if (heroModel) {
    const counts = presence.map === "dl_hideout" && presence.heroSlot === null;
    return counts ? change(presence, { heroModel }) : presence;
  }

  const players = PLAYERS.exec(text)?.[1];
  if (players) {
    if (place === "match" || presence.map !== "dl_hideout") return presence;
    // After a match each one comes back at their own pace: who is still loading did not leave the party.
    return change(presence, { party: Math.min(Math.max(Number(players), known(presence)), PARTY_MAX) });
  }

  const queue = QUEUE.exec(text)?.[1];
  if (queue === "Start") return place === "menu" || place === "hideout" ? go(presence, "queue", at) : presence;
  if (queue === "Stop") {
    if (place !== "queue") return presence;
    const { hideoutAt, openedAt } = presence;
    return { ...presence, place: hideoutAt === null ? "menu" : "hideout", since: hideoutAt ?? openedAt };
  }

  if (BROADCAST.test(text)) return go(presence, "watching", at);
  const shared = SHARED.exec(text)?.[1];
  if (shared === "0") return place === "hideout" ? alone(presence) : presence;
  if (Number(shared) > 0 && place !== "match") {
    // Only a party of two or more has one.
    const next = change(presence, { hasStranger: presence.hasStranger || presence.joined.length === 0 });
    return change(next, { party: Math.max(presence.party, known(next)) });
  }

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
    case "party-size":
      return change(presence, { counted: event.size });
    case "party":
    case "party-closed": {
      const next = event.type === "party" ? onParty(presence, event, me) : alone(presence);
      // The size stays during a match, but who left has to count again when they come back.
      return place === "match" ? change(presence, { joined: next.joined, hasStranger: next.hasStranger }) : next;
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

/** The hero that the player has in the Hideout, as far as the log tells. */
export function hideoutHero<H extends Pick<PresenceHero, "className" | "model">>(
  { heroClass, heroModel }: Presence,
  heroes: readonly H[],
): H | undefined {
  // A model that nobody has, as a new skin, says that the hero before may be wrong: no hero is better.
  const hasModels = heroModel !== null && heroes.some(({ model }) => model);
  return heroes.find((known) => (hasModels ? known.model === heroModel : known.className === heroClass));
}

export function activityOf(
  presence: Presence,
  facts: { heroes: readonly PresenceHero[]; matchHeroId: number | null; mode: MatchMode | null },
): Activity {
  const { place, since } = presence;
  const { heroes, matchHeroId, mode } = facts;
  const hero = place === "match" ? heroes.find(({ id }) => id === matchHeroId) : hideoutHero(presence, heroes);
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
