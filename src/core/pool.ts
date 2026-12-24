/**
 * What all heroes buy against each enemy. One hero buys a defense so rarely that its own numbers are noise, and
 * the same enemies make everybody buy it.
 */
import { MIN_POOL_EXPECTED } from "./config.ts";
import { adoption, type HeroData } from "./heroData.ts";

export interface PooledItem {
  /** Purchases against the enemy, and how many there would be if it changed nothing. */
  bought: number;
  expected: number;
  /** Matches against the enemy of the heroes that count here. */
  matches: number;
}

/** Enemy hero -> item -> purchases of all heroes. */
export type Pool = ReadonlyMap<number, ReadonlyMap<number, PooledItem>>;

export function poolOf(heroes: Iterable<HeroData>): Pool {
  const pool = new Map<number, Map<number, PooledItem>>();
  // In a fixed order, because the order of a sum of fractions changes its last digits.
  for (const data of [...heroes].sort((a, b) => a.hero.id - b.hero.id)) {
    for (const [enemy, { result, items }] of data.matchups ?? []) {
      const all = pool.get(enemy) ?? new Map<number, PooledItem>();
      pool.set(enemy, all);
      for (const itemId of data.stats.keys()) {
        const expected = adoption(data, itemId) * result.matches;
        // Chosen by what was expected: the API leaves out the rare purchases, and choosing by them would hide the lows.
        if (expected < MIN_POOL_EXPECTED) continue;
        const sum = all.get(itemId) ?? { bought: 0, expected: 0, matches: 0 };
        all.set(itemId, {
          bought: sum.bought + (items.get(itemId)?.matches ?? 0),
          expected: sum.expected + expected,
          matches: sum.matches + result.matches,
        });
      }
    }
  }
  return pool;
}
