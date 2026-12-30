/**
 * What the Planner and the Items screens show: which heroes do well against a team, and which items everybody buys
 * against it. It only uses numbers that the daily run already brought, so opening these screens costs no request.
 */
import { hyperItems } from "./path.ts";
import { MIN_AGAINST_MATCHES } from "./config.ts";
import { pooledLift } from "./heroData.ts";
import type { Pool } from "./pool.ts";
import { allOf } from "./style.ts";
import { type Assets, type BaseResult, type Meta, type Step, STEPS } from "./types.ts";
import type { ItemView } from "./view.ts";

export interface ItemRow {
  item: ItemView;
  /** It can enter the build of a match, and the list of the Planner. */
  counter: boolean;
  /** Bases with the item in the path. */
  usedBy: { heroId: number; style: string; step: Step }[];
  /** How the purchases of all heroes change against an enemy. "value" is the logarithm, already pulled towards zero. */
  against: { heroId: number; value: number; ratio: number; matches: number }[];
}

export interface Duel {
  enemyId: number;
  winRate: number;
  /** Difference from the usual win rate of the hero. */
  change: number;
  matches: number;
}

export interface Insights {
  items: ItemRow[];
  duels: { heroId: number; winRate: number; list: Duel[] }[];
}

export function insightsOf(
  assets: Assets,
  data: { meta: Meta | null; bases: readonly BaseResult[]; pool: Pool | undefined },
): Insights {
  const { meta, bases, pool } = data;
  const usedBy = new Map<number, ItemRow["usedBy"]>();
  for (const entry of bases) {
    if (!("build" in entry)) continue;
    for (const base of allOf(entry)) {
      const { heroId, style, path } = base;
      for (const step of STEPS) {
        for (const { itemId } of step === "hyper" ? hyperItems(base) : path[step]) {
          const known = usedBy.get(itemId) ?? [];
          // Two bases of one style count once, with the place in the main one.
          if (known.some((use) => use.heroId === heroId && use.style === style.name)) continue;
          usedBy.set(itemId, [...known, { heroId, style: style.name, step }]);
        }
      }
    }
  }
  return {
    items: assets.items
      .map(({ id, name, tier, slot, image, cost, counter }): ItemRow => ({
        item: { id, name, tier, slot, image, price: cost, note: "" },
        counter,
        usedBy: usedBy.get(id) ?? [],
        against: [...(pool ?? [])].flatMap(([heroId, items]) => {
          const lift = pooledLift(items.get(id));
          return lift ? [{ heroId, value: lift.value, ratio: lift.ratio, matches: lift.matches }] : [];
        }),
      }))
      .sort((a, b) => a.item.name.localeCompare(b.item.name, "en")),
    duels: [...(meta?.heroes ?? [])]
      .filter(([, { matches }]) => matches > 0)
      .map(([heroId, { wins, matches }]) => ({
        heroId,
        winRate: wins / matches,
        list: [...(meta?.against.get(heroId) ?? [])]
          .filter(([, result]) => result.matches >= MIN_AGAINST_MATCHES)
          .map(([enemyId, result]) => {
            const winRate = result.wins / result.matches;
            return { enemyId, winRate, change: winRate - wins / matches, matches: result.matches };
          }),
      })),
  };
}
