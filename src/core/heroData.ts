/** What is known about one hero's items in one rank and period, and the questions both builds ask about it. */
import {
  API_MIN_PURCHASES,
  CLEANUP_MARGIN,
  EARLY_END_S,
  LIFT_K,
  MID_END_S,
  MIN_CROSS_SHARE,
  MIN_DRIFT_ITEMS,
  MIN_POWER_PURCHASES,
  MIN_PROVEN_SHARE,
  PATH_K,
  POPULAR_LEAD_S,
  SIMILAR_BUY_TIME_S,
  STAPLE_SHARE,
} from "./config.ts";
import type { Pool, PooledItem } from "./pool.ts";
import { wilson } from "./stats.ts";
import type {
  EnemyLift,
  TeamLift,
  Hero,
  Item,
  ItemFacts,
  ItemPower,
  ItemStat,
  MissingData,
  Phase,
  Sample,
  StyleKey,
  WinCount,
} from "./types.ts";

/** Results of the hero against one enemy, in the same rank and period as the hero data. */
export interface Matchup {
  result: WinCount;
  items: ReadonlyMap<number, ItemStat>;
}

/** Items bought in a group of matches. */
export interface Purchases {
  matches: number;
  stats: ReadonlyMap<number, ItemStat>;
  /** How many published builds are in it, when there is more than one. */
  builds?: number;
}

/**
 * The purchases of several builds as one group. Each build weighs the square root of its matches, so that the most
 * famous one speaks louder without speaking alone. The counts add up to the matches of all of them.
 */
export function joinPurchases(groups: readonly Purchases[]): Purchases {
  const matches = groups.reduce((sum, group) => sum + group.matches, 0);
  const weights = groups.reduce((sum, group) => sum + Math.sqrt(group.matches), 0);
  const stats = new Map<number, ItemStat>();
  for (const group of groups) {
    const scale = matches / (Math.sqrt(group.matches) * weights);
    for (const stat of group.stats.values()) {
      const old = stats.get(stat.itemId);
      const [before, added] = [old?.matches ?? 0, stat.matches * scale];
      const sold = (old?.sold ?? 0) + (stat.sold ?? 0) * scale;
      stats.set(stat.itemId, {
        itemId: stat.itemId,
        wins: (old?.wins ?? 0) + stat.wins * scale,
        matches: before + added,
        buyTime: before + added > 0 ? ((old?.buyTime ?? 0) * before + stat.buyTime * added) / (before + added) : 0,
        ...(old?.sold === undefined && stat.sold === undefined ? {} : { sold }),
      });
    }
  }
  return { matches, stats, builds: groups.length };
}

export interface HeroData {
  hero: Hero;
  items: ReadonlyMap<number, Item>;
  /** Results of the hero's items in the same rank and period as the sample. */
  stats: ReadonlyMap<number, ItemStat>;
  /** All matches of the hero in that rank and period. */
  heroTotal: Sample;
  /** Players who main the hero. They decide the order and the most common items when there are enough matches. */
  mains?: Purchases;
  /** The same players, only in matches with the published build that the base starts from. */
  path?: Purchases;
  /**
   * Those players alone say when an item is bought, because their way to play is not the one of the others. The times
   * here are for the items that the API leaves out, when too few people play the build.
   */
  ownTimes?: ReadonlyMap<number, number>;
  /** Average length of a match, in seconds. The path is what fits in one. */
  matchLength?: number;
  /** Average souls earned by the hero up to each moment, in seconds, in order. */
  income?: readonly { time: number; souls: number }[];
  /** Effect of each item on the chance to win. */
  power?: ReadonlyMap<number, ItemPower>;
  /** Target ability of each imbue item. */
  imbues?: ReadonlyMap<number, number>;
  /** Enemy hero -> results against it. */
  matchups?: ReadonlyMap<number, Matchup>;
  /** What all heroes buy against each enemy. It speaks for the items that this hero rarely buys. */
  pool?: Pool;
  /** Items that keep their place in the mid game, however few people buy them: the answers to an enemy team. */
  keep?: ReadonlySet<number>;
  /**
   * Phase that the base gave to each of its items. The match does not load the income of the hero, so it cannot find out
   * again which items wait for the late game, and with all of them back in the mid game no answer would ever fit.
   */
  placed?: ReadonlyMap<number, Phase>;
  /** What the API did not deliver this time. */
  missing?: MissingData[];
}

const shareIn = ({ stats, matches }: Purchases, itemId: number): number =>
  matches > 0 ? (stats.get(itemId)?.matches ?? 0) / matches : 0;

/** Share of all matches of the hero in which the item was bought. */
export const adoption = (data: HeroData, itemId: number): number =>
  shareIn({ stats: data.stats, matches: data.heroTotal.matches }, itemId);

/** Share among the players who main the hero, or among everybody when there are too few of them. */
export const mainShare = (data: HeroData, itemId: number): number =>
  data.mains ? shareIn(data.mains, itemId) : adoption(data, itemId);

/** Share among those players in matches with the published build. */
const buildShare = (data: HeroData, itemId: number): number =>
  data.path && data.path.matches > 0 ? shareIn(data.path, itemId) : mainShare(data, itemId);

/**
 * How common the item is, for the players of the build and for all the mains. Players follow the list on their screen,
 * so their share alone says what the author wrote. The geometric mean asks for both: what one group never buys stays out.
 */
export const popularity = (data: HeroData, itemId: number): number =>
  Math.sqrt(buildShare(data, itemId) * mainShare(data, itemId));

/**
 * How much the players of a style want the item in the path. Who follows a published build lacks what its author forgot,
 * so an item of the style that most mains buy counts with the plain mean of both shares.
 */
export const wantedShare = (data: HeroData, style: StyleKey, item: Item): number => {
  const mains = mainShare(data, item.id);
  const isStaple = mains >= STAPLE_SHARE && belongs(style, item);
  return isStaple ? (buildShare(data, item.id) + mains) / 2 : popularity(data, item.id);
};

/** The larger of both shares: what one group nearly always has is part of how it plays, and is not for sale. */
export const topShare = (data: HeroData, itemId: number): number =>
  Math.max(buildShare(data, itemId), mainShare(data, itemId));

/**
 * True for an item that the style is about. A tank takes damage of any kind, and a melee build uses its abilities. The
 * melee items that the store sells as spirit ones belong to a spirit build too.
 */
export function belongs(style: StyleKey, { melee, support, slot }: Item): boolean {
  if (style === "tank") return true;
  if (style === "support") return support === true || slot === "spirit" || (slot === "vitality" && !melee);
  if (style === "gun") return !melee && slot !== "spirit";
  if (style === "melee") return melee === true || slot !== "weapon";
  return slot === "spirit" || (slot === "vitality" && !melee);
}

/**
 * False for an item of another kind that is not a habit of this style. Many good builds are mixed, so what decides is
 * how many players of the style buy it. When all of them follow one author, that may only be the taste of this author,
 * so the mains must buy it too.
 */
export function suitsStyle(data: HeroData, style: StyleKey, item: Item): boolean {
  if (belongs(style, item)) return true;
  const usual = MIN_CROSS_SHARE[phaseOf(data, item)];
  const needed = isProven(data, item.id) ? Math.min(usual, MIN_PROVEN_SHARE) : usual;
  const [own, mains] = [buildShare(data, item.id), mainShare(data, item.id)];
  if (data.path && own < needed) return false;
  const isAgreed = (data.path?.builds ?? 1) > 1;
  return isAgreed || mains >= STAPLE_SHARE || (data.path !== undefined && data.mains !== data.path && mains >= needed);
}

/**
 * True for an opening of another kind that enough of these players buy to be worth a look, such as High-Velocity Rounds
 * on a mage. Later on, such an item is most of the time an answer to one enemy.
 */
export const isSideOpening = (data: HeroData, style: StyleKey, item: Item): boolean =>
  !belongs(style, item) && phaseOf(data, item) === "early" && topShare(data, item.id) >= MIN_PROVEN_SHARE;

/** Souls earned up to a moment, or null without data. After the last point, the income goes on at the same pace. */
export function soulsAt({ income }: HeroData, time: number): number | null {
  if (!income || income.length < 2) return null;
  const next = income.findIndex((point) => point.time >= time);
  const index = next < 0 ? income.length - 1 : next;
  const from = index === 0 ? { time: 0, souls: 0 } : income[index - 1];
  const to = income[index];
  if (!from || !to) return null;
  return from.souls + ((to.souls - from.souls) * (time - from.time)) / (to.time - from.time);
}

/** The moment at which the hero has earned so many souls, in seconds. The end of what is known when it is more. */
export function timeOf({ income = [] }: HeroData, souls: number): number | null {
  const at = income.findIndex((point) => point.souls >= souls);
  const [from, to] = [income[at - 1], income[at]];
  if (!to) return income.at(-1)?.time ?? null;
  if (!from) return to.time;
  return from.time + ((to.time - from.time) * (souls - from.souls)) / (to.souls - from.souls || 1);
}

/** Effect of the item, only with enough purchases. */
export function powerOf(data: HeroData, itemId: number): ItemPower | undefined {
  const power = data.power?.get(itemId);
  return power && power.purchases >= MIN_POWER_PURCHASES ? power : undefined;
}

/** True when even the worst case of the item raises the chance to win. */
export const isProven = (data: HeroData, itemId: number): boolean => (powerOf(data, itemId)?.low ?? 0) > 0;

/**
 * Average purchase time in seconds: from everybody, to the players who main the hero, to those players with
 * this build. Each step takes over as its own sample grows. With "ownTimes", only the ones of the build count.
 */
export function buyTime(data: HeroData, itemId: number): number | null {
  if (data.ownTimes) {
    const own = data.path?.stats.get(itemId);
    const known = own && own.matches > 0 ? own.buyTime : data.ownTimes.get(itemId);
    if (known !== undefined) return known;
  }
  let time: number | null = null;
  for (const stats of [data.stats, data.mains?.stats, data.path?.stats]) {
    const row = stats?.get(itemId);
    if (!row || row.matches === 0) continue;
    time = time === null ? row.buyTime : (row.buyTime * row.matches + time * PATH_K) / (row.matches + PATH_K);
  }
  return time;
}

/**
 * Place of the item in the purchase order, in seconds. Averages a few seconds apart say nothing, so an
 * item that everybody buys comes a little before one that few buy.
 */
export function momentOf(data: HeroData, itemId: number): number | null {
  const time = buyTime(data, itemId);
  return time === null ? null : time - POPULAR_LEAD_S * popularity(data, itemId);
}

export const phaseAt = (moment: number): Phase =>
  moment < EARLY_END_S ? "early" : moment < MID_END_S ? "mid" : "late";

/** Phase in which an item is usually bought. The price never decides, unless there is no data. */
export function phaseOf(data: HeroData, item: Item): Phase {
  const moment = momentOf(data, item.id);
  if (moment !== null) return phaseAt(moment);
  if (item.tier <= 2) return "early";
  return item.tier === 3 ? "mid" : "late";
}

/** True when the first item is worse than the second one even in its best case. */
export function clearlyWorse(data: HeroData, itemId: number, otherId: number): boolean {
  const [power, other] = [powerOf(data, itemId), powerOf(data, otherId)];
  if (power && other) return power.high + CLEANUP_MARGIN < other.low;
  // Without effects, only the win rate is left. Items bought later look better, so times must be close.
  const [stat, target] = [data.stats.get(itemId), data.stats.get(otherId)];
  if (!stat || !target || Math.abs(stat.buyTime - target.buyTime) > SIMILAR_BUY_TIME_S) return false;
  const [range, goal] = [wilson(stat), wilson(target)];
  return range !== null && goal !== null && range.high + CLEANUP_MARGIN < goal.low;
}

export interface Lift {
  /** Share of purchases against this enemy, divided by the usual share. */
  ratio: number;
  /** Logarithm of the ratio, pulled towards all heroes, or towards zero, by the purchases expected in the sample. */
  value: number;
  matches: number;
  /** The ratio and the matches are from all heroes together. */
  everyone?: true;
}

/** How much more often all heroes buy the item against this enemy. */
export function pooledLift(pooled: PooledItem | undefined): Lift | null {
  if (!pooled || pooled.bought === 0) return null;
  const { bought, expected, matches } = pooled;
  const ratio = bought / expected;
  return { ratio, value: (Math.log(ratio) * expected) / (expected + LIFT_K), matches, everyone: true };
}

/** How much more often the item is bought against this enemy. Null without data, or when the hero never buys it. */
export function liftAgainst(data: HeroData, itemId: number, enemy: number): Lift | null {
  const usual = adoption(data, itemId);
  if (usual === 0) return null;
  const matchup = data.matchups?.get(enemy);
  const matches = matchup?.result.matches ?? 0;
  const pooled = pooledLift(data.pool?.get(enemy)?.get(itemId));
  const expected = usual * matches;
  // The API leaves rare purchases out. A missing one says nothing, unless there should be many.
  const bought = matchup?.items.get(itemId)?.matches || (expected >= LIFT_K ? API_MIN_PURCHASES : 0);
  if (matches === 0 || bought === 0) return pooled;
  const ratio = bought / matches / usual;
  const value = (Math.log(ratio) * expected + (pooled?.value ?? 0) * LIFT_K) / (expected + LIFT_K);
  // The number shown is the one that weighs more, unless it says the opposite of the result.
  const own = { ratio, value, matches };
  const all = pooled && { ...pooled, value };
  const [first, second] = expected >= LIFT_K || !all ? [own, all] : [all, own];
  return second && value > 0 && first.ratio <= 1 ? second : first;
}

/**
 * What a whole tier does against an enemy. Against some of them every expensive item is bought more, or less, often,
 * which says nothing about one of them. By tier, the mean lift, where each item weighs what it is bought.
 */
export function tierDrift(data: HeroData, enemy: number): Map<number, number> {
  const tiers = new Map<number, { sum: number; weight: number; items: number }>();
  for (const { id, tier } of data.items.values()) {
    const lift = liftAgainst(data, id, enemy);
    if (!lift) continue;
    const weight = adoption(data, id);
    const total = tiers.get(tier) ?? { sum: 0, weight: 0, items: 0 };
    tiers.set(tier, {
      sum: total.sum + lift.value * weight,
      weight: total.weight + weight,
      items: total.items + 1,
    });
  }
  return new Map(
    [...tiers].map(([tier, { sum, weight, items }]) => [tier, items >= MIN_DRIFT_ITEMS ? sum / weight : 0]),
  );
}

/** Enemies that make players buy the item, strongest first, down to half of the strongest. */
export function strongestAgainst(
  data: HeroData,
  itemId: number,
  enemies: Iterable<number>,
  minimum: number,
): EnemyLift[] {
  return [...enemies]
    .flatMap((heroId) => {
      const lift = liftAgainst(data, itemId, heroId);
      return lift && lift.value > minimum ? [{ heroId, ...lift }] : [];
    })
    .sort((a, b) => b.value - a.value || a.heroId - b.heroId)
    .filter(({ value }, _, all) => value >= (all[0]?.value ?? 0) / 2)
    .slice(0, 3)
    .map(({ value: _, ...shown }) => shown);
}

/**
 * How much more the item is bought against the whole team. The logarithms of all the enemies add up, the ones that
 * make it a worse choice too, so nobody in the team is left out. Null when no enemy has data.
 */
export function teamLift(data: HeroData, itemId: number, enemies: readonly number[]): TeamLift | null {
  const lifts = enemies.flatMap((heroId) => {
    const lift = liftAgainst(data, itemId, heroId);
    return lift ? [{ heroId, ...lift }] : [];
  });
  if (lifts.length === 0) return null;
  const top = lifts
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.heroId - b.heroId)
    .slice(0, 2)
    .map(({ heroId }) => heroId);
  return {
    ratio: Math.exp(lifts.reduce((sum, { value }) => sum + value, 0)),
    ...(top.length > 0 ? { top } : {}),
    // One match has six enemies, so a sum would count it up to six times.
    matches: Math.max(...lifts.map(({ matches }) => matches)),
    ...(lifts.some(({ everyone }) => everyone) ? { everyone: true as const } : {}),
  };
}

/** Numbers of the item that the note and the interface show. */
export function factsOf(data: HeroData, itemId: number): ItemFacts | undefined {
  const time = buyTime(data, itemId);
  if (time === null) return undefined;
  const power = powerOf(data, itemId);
  // The group that buys it most says why the item is here. The API leaves rare purchases out of a small group.
  const own = data.path ? shareIn(data.path, itemId) : 0;
  const mains = data.mains ? shareIn(data.mains, itemId) : 0;
  const group = own > 0 && own >= mains ? "build" : mains > 0 ? "mains" : "all";
  const shown = group === "build" ? data.path : group === "mains" ? data.mains : undefined;
  const players = shown ?? { stats: data.stats, matches: data.heroTotal.matches };
  return {
    // A player who sells an item and buys it again counts twice.
    share: Math.min(1, shareIn(players, itemId)),
    matches: players.matches,
    group,
    buyTime: Math.round(time),
    ...(power ? { power } : {}),
  };
}
