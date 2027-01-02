/** A match that ended: both teams, what each player did and bought, and which team had more souls when. */
import { type RankView, rankView } from "./lobby.ts";
import type { Assets, Author, SlotType } from "./types.ts";
import { type AbilityView, abilityView, type HeroView, heroView } from "./view.ts";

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
  /** In the order of the match. The game also lists the steps of the abilities here. */
  buys: { id: number; at: number; soldAt: number | null }[];
  /** Souls at some moments of the match. The game takes a sample every 3 to 5 minutes. */
  worth: { at: number; souls: number }[];
}
export interface EndedMatch {
  matchId: number;
  at: number;
  duration: number;
  winner: number;
  players: EndedPlayer[];
}

export interface BoardItem {
  id: number;
  name: string;
  slot: SlotType;
  image: string | null;
  tier: number;
  /** The price in the shop. */
  price: number;
  at: number;
  /** When the player sold it. One that became a part of a larger item is not sold. */
  soldAt: number | null;
  isPart: boolean;
}
export interface BoardPlayer extends Omit<EndedPlayer, "heroId" | "team" | "buys" | "worth"> {
  hero: HeroView;
  name: string | null;
  /** The one of today: the match does not tell it. */
  rank: RankView | null;
  /** Whose history this is. */
  isShown: boolean;
  /** Highest-impact player on the winning team. */
  isMvp?: true;
  items: BoardItem[];
  /** One entry for each step, in the order of the match. */
  abilities: AbilityView[];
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
  /** Souls of both teams, in the order of "teams". */
  worth: { at: number; souls: number[] }[];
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
  const sides = [own, 1 - own];
  const teams = sides.map((side): BoardTeam => {
    const players = match.players
      .filter(({ team }) => team === side)
      .toSorted((a, b) => b.souls - a.souls)
      .map(({ heroId, team: _team, worth: _worth, buys, ...numbers }): BoardPlayer => {
        const { accountId } = numbers;
        const steps = assets.heroes.find(({ id }) => id === heroId)?.abilities ?? [];
        return {
          ...numbers,
          hero: heroView(assets, heroId),
          name: (accountId && extra.people?.get(accountId)?.name) || null,
          rank: rankView(assets, accountId ? extra.badges?.get(accountId) : null),
          isShown: accountId === extra.accountId,
          items: buys.flatMap(({ id, at, soldAt }) => {
            const item = known.get(id);
            if (!item) return [];
            // The game marks the parts of a larger item as sold in the second when the player buys that one.
            const isPart = buys.some((buy) => buy.at === soldAt && known.get(buy.id)?.components.includes(id));
            return {
              id,
              name: item.name,
              slot: item.slot,
              image: item.image,
              tier: item.tier,
              price: item.cost,
              at,
              soldAt: isPart ? null : soldAt,
              isPart,
            };
          }),
          abilities: buys.filter(({ id }) => steps.includes(id)).map(({ id }) => abilityView(assets, heroId, id)),
        };
      });
    const sum = (of: (player: BoardPlayer) => number): number => players.reduce((all, one) => all + of(one), 0);
    const [first] = players;
    if (side === match.winner && first) {
      const kdaOf = ({ kills, assists, deaths }: BoardPlayer): number => (kills + 0.6 * assists) / Math.max(1, deaths);
      const maxKda = Math.max(1, ...players.map(kdaOf));
      const maxDamage = Math.max(1, ...players.map(({ damage }) => damage));
      const maxSouls = Math.max(1, ...players.map(({ souls }) => souls));
      const maxObjectives = Math.max(1, ...players.map(({ objectives }) => objectives));
      const maxHealing = Math.max(1, ...players.map(({ healing }) => healing));
      const impact = (one: BoardPlayer): number =>
        0.3 * (kdaOf(one) / maxKda) +
        0.25 * (one.damage / maxDamage) +
        0.2 * (one.souls / maxSouls) +
        0.15 * (one.objectives / maxObjectives) +
        0.1 * (one.healing / maxHealing);
      const mvp = players.reduce((best, one) => (impact(one) > impact(best) ? one : best), first);
      mvp.isMvp = true;
    }
    return {
      ...{ name: TEAM_NAMES[side] ?? "", won: side === match.winner, players },
      ...{ kills: sum(({ kills }) => kills), souls: sum(({ souls }) => souls) },
    };
  });
  const times = [...new Set(match.players.flatMap(({ worth }) => worth.map(({ at }) => at)))].sort((a, b) => a - b);
  const worth = [0, ...times].map((at) => ({
    at,
    // Somebody who left has no later samples and keeps the last one.
    souls: sides.map((side) =>
      match.players
        .filter(({ team }) => team === side)
        .reduce((all, player) => all + (player.worth.findLast((sample) => sample.at <= at)?.souls ?? 0), 0),
    ),
  }));
  return { at: match.at * 1000, duration: match.duration, teams, worth };
}
