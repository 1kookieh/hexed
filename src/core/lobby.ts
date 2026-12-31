/** Who is in the party or in the match: name, picture and rank of each player, and who plays with friends. */
import type { Assets, Author } from "./types.ts";
import { type HeroView, heroView } from "./view.ts";

/** One of the 12 players, as the broadcast of the match shows them. Bots have no account. */
export interface LivePlayer {
  accountId: number | null;
  heroId: number;
  isAlly: boolean;
  lane: number;
}

export interface SteamPerson extends Author {
  friends: readonly number[];
}

export interface RankView {
  name: string;
  image: string | null;
}

export interface LobbyPerson {
  /** Place in the list. */
  key: number;
  /** Opens the profile. Null for a bot. */
  accountId: number | null;
  /** Null for a bot, and for an account that the API does not know. */
  person: Author | null;
  isBot: boolean;
  isMe: boolean;
  rank: RankView | null;
  hero: HeroView | null;
  /** Players of one team with the same number are friends on Steam. */
  group: number | null;
}

export interface LobbyTeam {
  players: LobbyPerson[];
  /** Mean of the players who have a rank. "of" tells how many. */
  average: { rank: RankView; of: number } | null;
}

export interface Lobby {
  kind: "party" | "match";
  /** Some names or ranks did not load. */
  isPartial: boolean;
  mine: LobbyTeam;
  enemies: LobbyTeam | null;
}

const DIVISIONS = 6;

/** Rank for a badge such as 85, or null without one. */
export function rankView(assets: Assets, badge: number | null | undefined): RankView | null {
  const tier = badge ? assets.ranks.find((rank) => rank.tier === Math.floor(badge / 10)) : undefined;
  return badge && tier ? { name: `${tier.name} ${badge % 10}`, image: tier.image ?? null } : null;
}

/** Badges go from x1 to x6 in each tier, so the mean uses the position on the whole ladder. */
export function averageBadge(badges: readonly number[]): number | null {
  const ranked = badges.filter((badge) => badge > 0);
  if (ranked.length === 0) return null;
  const steps = ranked.map((badge) => Math.floor(badge / 10) * DIVISIONS + (badge % 10) - 1);
  const mean = Math.round(steps.reduce((sum, step) => sum + step, 0) / steps.length);
  return Math.floor(mean / DIVISIONS) * 10 + (mean % DIVISIONS) + 1;
}

type People = ReadonlyMap<number, SteamPerson>;

const areFriends = (people: People, a: number, b: number): boolean =>
  !!people.get(a)?.friends.includes(b) || !!people.get(b)?.friends.includes(a);

/**
 * The game does not write who was in a party before the player came in. The teammates of the last match who are friends
 * of somebody in the party are those people.
 */
function wholeParty(party: readonly number[], allies: readonly number[], people: People): number[] {
  const all = [...party];
  for (const one of all)
    for (const ally of allies) if (!all.includes(ally) && areFriends(people, one, ally)) all.push(ally);
  return all;
}

/** Friends of friends count as one group. Each group is a list of accounts. */
export function friendGroups(ids: readonly number[], people: People): number[][] {
  const left = new Set(ids);
  const groups: number[][] = [];
  for (const first of ids) {
    if (!left.delete(first)) continue;
    const group = [first];
    for (const one of group)
      for (const other of left)
        if (areFriends(people, one, other)) {
          left.delete(other);
          group.push(other);
        }
    if (group.length > 1) groups.push(group);
  }
  return groups;
}

export interface LobbyData {
  me: number;
  /** Null outside a match. */
  players: readonly LivePlayer[] | null;
  party: readonly number[];
  /** Teammates of the last match of this party. */
  allies?: readonly number[];
  /** Null when they did not load. */
  people: People | null;
  badges: ReadonlyMap<number, number> | null;
}

export function lobbyOf(assets: Assets, { me, players, party, allies = [], ...loaded }: LobbyData): Lobby {
  const people = loaded.people ?? new Map<number, SteamPerson>();
  const badges = loaded.badges ?? new Map<number, number>();
  const isPartial = !loaded.people || !loaded.badges;
  let key = 0;
  let group = 0;
  const team = (list: readonly Pick<LivePlayer, "accountId" | "heroId">[]): LobbyTeam => {
    const ids = list.flatMap(({ accountId }) => accountId ?? []);
    const groupOf = new Map<number, number>();
    // In the party everybody is together, so there is nothing to tell apart.
    for (const friends of players ? friendGroups(ids, people) : []) {
      group += 1;
      for (const id of friends) groupOf.set(id, group);
    }
    const own = ids.flatMap((id) => badges.get(id) || []);
    const rank = rankView(assets, averageBadge(own));
    return {
      average: rank && { rank, of: own.length },
      players: list.map(({ accountId, heroId }) => {
        const person = accountId === null ? undefined : people.get(accountId);
        return {
          key: key++,
          accountId,
          person: person ? { name: person.name, image: person.image } : null,
          isBot: accountId === null,
          isMe: accountId === me,
          rank: rankView(assets, accountId === null ? null : badges.get(accountId)),
          hero: heroId > 0 ? heroView(assets, heroId) : null,
          group: (accountId !== null && groupOf.get(accountId)) || null,
        };
      }),
    };
  };
  if (!players) {
    const mine = team(wholeParty(party, allies, people).map((accountId) => ({ accountId, heroId: 0 })));
    return { kind: "party", isPartial, mine, enemies: null };
  }
  const sorted = players.toSorted((a, b) => a.lane - b.lane || a.heroId - b.heroId);
  return {
    kind: "match",
    isPartial,
    mine: team(sorted.filter(({ isAlly }) => isAlly)),
    enemies: team(sorted.filter(({ isAlly }) => !isAlly)),
  };
}
