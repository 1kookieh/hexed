/**
 * Grades from S to D. A grade only compares things of the same kind: heroes with heroes, and an item with the others of
 * its price. It says how far the result is from the usual one of the group, so there is always a middle and never a
 * promise of a win rate.
 */
import {
  GRADE_CUTS,
  GRADE_DOUBT,
  MIN_GRADED_GROUP,
  MIN_GRADED_PICKS,
  NORMAL_MAD,
  PICK_WORTH,
  S_MIN_PICK,
  WILSON_Z,
} from "./config.ts";
import { scopeText } from "./present.ts";
import type { Assets, HeroNumbers, Item, ItemPower, ItemStat } from "./types.ts";
import type { ItemView } from "./view.ts";

export const GRADES = ["S", "A", "B", "C", "D", "F"] as const;
export type Grade = (typeof GRADES)[number];

export interface Graded {
  /** Result to compare inside the group. */
  effect: number;
  /** Standard error of the effect. */
  error: number;
  /** Something that few people take can be good in their hands only, so it does not reach S. */
  isCommon: boolean;
}

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  return ((sorted[Math.ceil(half) - 1] ?? 0) + (sorted[Math.floor(half)] ?? 0)) / 2;
};

/**
 * How far each result is from the middle of its group, in units of the usual distance there. The doubt of the sample
 * comes off first, so a result that could be luck stays in the middle. One extreme result moves neither the middle
 * nor the unit, because both are medians.
 */
function gradeScores(rows: readonly Graded[]): number[] {
  const center = median(rows.map(({ effect }) => effect));
  const spread = NORMAL_MAD * median(rows.map(({ effect }) => Math.abs(effect - center)));
  return rows.map(({ effect, error }) => {
    const distance = effect - center;
    const sure = Math.sign(distance) * Math.max(0, Math.abs(distance) - GRADE_DOUBT * error);
    return spread > 1e-9 ? sure / spread : 0;
  });
}

export function gradesOf(rows: readonly Graded[]): Grade[] {
  return gradeScores(rows).map((score, index) => {
    const grade = GRADES[GRADE_CUTS.findIndex((cut) => score >= cut)] ?? "F";
    return grade === "S" && !rows[index]?.isCommon ? "A" : grade;
  });
}

/** Standard error of a win rate. */
export const rateError = (rate: number, matches: number): number => Math.sqrt((rate * (1 - rate)) / matches);

const sortedByGrade = <Row extends { grade: Grade; score: number }>(rows: Row[], idOf: (row: Row) => number): Row[] =>
  rows.sort((a, b) => GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade) || b.score - a.score || idOf(a) - idOf(b));

export interface HeroTier {
  heroId: number;
  grade: Grade;
  winRate: number;
  /** Part of the matches that have the hero. */
  pick: number;
  matches: number;
}

export interface ItemTier {
  item: ItemView;
  grade: Grade;
  /** What one purchase adds to the chance to win. */
  power: number;
  /** Part of the matches in which the hero, or any player, buys it. */
  pick: number;
  matches: number;
}

export interface TierList {
  scope: string;
  heroes: HeroTier[];
  /** By price, the cheapest first. */
  items: { price: number; rows: ItemTier[] }[];
}

interface TierData {
  heroes: ReadonlyMap<number, HeroNumbers>;
  items: ReadonlyMap<number, ReadonlyMap<number, ItemStat>>;
  power: ReadonlyMap<number, ReadonlyMap<number, ItemPower>>;
}

function heroTiers(assets: Assets, heroes: TierData["heroes"]): HeroTier[] {
  const rows = assets.heroes.flatMap(({ id }) => {
    const own = heroes.get(id);
    return own && own.matches >= MIN_GRADED_PICKS
      ? [{ heroId: id, winRate: own.wins / own.matches, pick: own.pick, matches: own.matches }]
      : [];
  });
  if (rows.length < MIN_GRADED_GROUP) return [];
  const graded = rows.map(({ winRate, matches, pick }) => ({
    effect: winRate + PICK_WORTH * pick,
    error: rateError(winRate, matches),
    isCommon: pick >= S_MIN_PICK.hero,
  }));
  const [scores, grades] = [gradeScores(graded), gradesOf(graded)];
  return sortedByGrade(
    rows.map((row, index) => ({ ...row, grade: grades[index] ?? "F", score: scores[index] ?? 0 })),
    ({ heroId }) => heroId,
  ).map(({ score: _, ...row }) => row);
}

/** The win rate of an item also counts who was already winning, so the grade uses its effect on the chance to win. */
function itemTiers(assets: Assets, data: TierData, heroId: number | null): TierList["items"] {
  const heroIds = heroId === null ? [...data.heroes.keys()] : [heroId];
  const played = heroIds.reduce((sum, id) => sum + (data.heroes.get(id)?.matches ?? 0), 0);
  const rowOf = (item: Item) => {
    let [matches, purchases, effect, doubt] = [0, 0, 0, 0];
    for (const id of heroIds) {
      matches += data.items.get(id)?.get(item.id)?.matches ?? 0;
      const power = data.power.get(id)?.get(item.id);
      if (!power) continue;
      purchases += power.purchases;
      effect += power.value * power.purchases;
      doubt += (((power.high - power.low) / (2 * WILSON_Z)) * power.purchases) ** 2;
    }
    if (purchases < MIN_GRADED_PICKS || matches === 0 || played === 0) return [];
    const { id, name, tier, slot, image, cost } = item;
    const view: ItemView = { id, name, tier, slot, image, price: cost, note: "" };
    const value = effect / purchases;
    const row = { item: view, power: value, pick: Math.min(1, matches / played), matches };
    return [{ ...row, error: Math.sqrt(doubt) / purchases }];
  };
  const prices = [...new Set(assets.items.map(({ cost }) => cost))].sort((a, b) => a - b);
  return prices.flatMap((price) => {
    const rows = assets.items.filter(({ cost }) => cost === price).flatMap(rowOf);
    if (rows.length === 0) return [];
    if (rows.length < MIN_GRADED_GROUP) return [];
    const graded = rows.map(({ power, pick, error }) => ({
      effect: power,
      error,
      // An item that does not help at all is not the best buy, even among worse ones.
      isCommon: pick >= S_MIN_PICK.item && power > 0,
    }));
    const [scores, grades] = [gradeScores(graded), gradesOf(graded)];
    const sorted = sortedByGrade(
      rows.map(({ error: _, ...row }, index) => ({ ...row, grade: grades[index] ?? "F", score: scores[index] ?? 0 })),
      ({ item }) => item.id,
    );
    return [{ price, rows: sorted.map(({ score: _, ...row }): ItemTier => row) }];
  });
}

/** Null without numbers of this rank. "heroId" is null for the purchases of all heroes. */
/** "shown" is the rank that the screen already says. */
export function tierList(assets: Assets, data: TierData, heroId: number | null, shown?: number): TierList | null {
  const scope = data.heroes.values().next().value;
  if (!scope) return null;
  return {
    scope: scopeText(assets, scope, shown),
    heroes: heroTiers(assets, data.heroes),
    items: itemTiers(assets, data, heroId),
  };
}
