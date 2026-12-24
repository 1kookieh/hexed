/** The scoreboard of a match that ended: both teams, what each player did and the items at the end. */
import { type RankView, rankView } from "./lobby.ts";
import type { Assets, Author, SlotType } from "./types.ts";
import { type HeroView, heroView } from "./view.ts";

export interface EndedPlayer {
  accountId: number | null;
  heroId: number;
  team: number;
  souls: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  objectives: number;
  /** With the barriers, as the players count it. */
  healing: number;
  /** What was not sold. The game also lists the steps of the abilities here. */
  itemIds: number[];
}
export interface EndedMatch {
  matchId: number;
  at: number;
  duration: number;
  winner: number;
  players: EndedPlayer[];
}

export interface BoardPlayer extends Omit<EndedPlayer, "heroId" | "team" | "itemIds"> {
  hero: HeroView;
  name: string | null;
  /** The one of today: the match does not tell it. */
  rank: RankView | null;
  /** Whose history this is. */
  isShown: boolean;
  items: { id: number; name: string; slot: SlotType; image: string | null }[];
}
export interface BoardTeam {
  name: string;
  won: boolean;
  kills: number;
  souls: number;
  players: BoardPlayer[];
}
export interface Board {
  at: number;
  duration: number;
  /** The team of the player whose history this is comes first. */
  teams: BoardTeam[];
}

const TEAM_NAMES = ["Hidden King", "Archmother"];

export function boardOf(
  assets: Assets,
  match: EndedMatch,
  extra: {
    accountId: number;
    people: ReadonlyMap<number, Author> | null;
    badges: ReadonlyMap<number, number> | null;
  },
): Board {
  const known = new Map([...assets.items, ...(assets.offers ?? [])].map((item) => [item.id, item]));
  const own = match.players.find(({ accountId }) => accountId === extra.accountId)?.team ?? match.winner;
  const teams = [own, 1 - own].map((side): BoardTeam => {
    const players = match.players
      .filter(({ team }) => team === side)
      .toSorted((a, b) => b.souls - a.souls)
      .map(({ heroId, team: _team, itemIds, ...numbers }): BoardPlayer => {
        const { accountId } = numbers;
        return {
          ...numbers,
          hero: heroView(assets, heroId),
          name: (accountId && extra.people?.get(accountId)?.name) || null,
          rank: rankView(assets, accountId ? extra.badges?.get(accountId) : null),
          isShown: accountId === extra.accountId,
          items: [...new Set(itemIds)].flatMap((id) => {
            const item = known.get(id);
            return item ? { id, name: item.name, slot: item.slot, image: item.image } : [];
          }),
        };
      });
    const sum = (of: (player: BoardPlayer) => number): number => players.reduce((all, one) => all + of(one), 0);
    return {
      ...{ name: TEAM_NAMES[side] ?? "", won: side === match.winner, players },
      ...{ kills: sum(({ kills }) => kills), souls: sum(({ souls }) => souls) },
    };
  });
  return { at: match.at * 1000, duration: match.duration, teams };
}
