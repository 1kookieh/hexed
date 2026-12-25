/** What players do now: published builds that took off in the last days, and what stands out among the bases. */
import {
  CORE_SHARE,
  MAX_RISING,
  MIN_META_MATCHES,
  MIN_RISING_GROWTH,
  MIN_RISING_MATCHES,
  MIN_RISING_SHARE,
  MIN_WAY_ITEMS,
  NEW_BUILD_GROWTH,
  NEW_WAY_GROWTH,
  NEW_WAY_MAX_BEFORE,
  TOP_META,
} from "./config.ts";
import { allItems, usualItems } from "./path.ts";
import { basesOf } from "./style.ts";
import type { BaseBuild, BaseResult, Rise, Sample } from "./types.ts";

type Played = Sample & { heroId: number; buildId: number };
/** Builds and heroes over the same days. */
export interface Span<T extends Played> {
  days: number;
  builds: readonly T[];
  heroes: ReadonlyMap<number, { matches: number }>;
}
/** What the players of each hero bought in some days. */
export interface Bought {
  heroes: ReadonlyMap<number, { matches: number }>;
  items: ReadonlyMap<number, ReadonlyMap<number, { matches: number }>>;
}
export interface Spans<T extends Played> {
  month: Span<T>;
  /** The last days of that month. */
  recent: readonly Span<T>[];
  /** The last days, and the month before the last one. */
  bought?: { days: number; now: Bought; before: Bought } | null;
}

/**
 * How much the share of some builds of a hero grew together, against the month without those days, and the span where it
 * grew more: two days for what came out yesterday, a week for what goes on. Null when they did not take off.
 */
function riseOf<T extends Played>(heroId: number, ids: ReadonlySet<number>, { month, recent }: Spans<T>) {
  const heroIn = ({ heroes }: Span<T>): number => heroes.get(heroId)?.matches ?? 0;
  const played = ({ builds }: Span<T>): number =>
    builds.reduce((sum, each) => (each.heroId === heroId && ids.has(each.buildId) ? sum + each.matches : sum), 0);
  let best: { rise: Rise; span: Span<T> } | null = null;
  for (const span of recent) {
    const total = heroIn(span);
    const earlier = heroIn(month) - total;
    if (total <= 0 || earlier <= 0) continue;
    const now = played(span) / total;
    // A build that the month does not list had too few matches: all of them are new.
    const before = Math.max(0, played(month) - played(span)) / earlier;
    if (now < MIN_RISING_SHARE || now < before * MIN_RISING_GROWTH) continue;
    if (!best || now - before > best.rise.now - best.rise.before)
      best = { rise: { now, before, days: span.days }, span };
  }
  return best;
}

/**
 * How much a style grew, by the items that no other base of the hero has. The middle one speaks for all: one item can
 * grow by itself. Null when it is not new, or when the style has too few items of its own to tell.
 */
function newWay(
  heroId: number,
  base: BaseBuild,
  others: readonly BaseBuild[],
  bought: Spans<Played>["bought"],
): Rise | null {
  // Without the items of the month before, everything would look new.
  if (!bought?.before.items.has(heroId) || others.length === 0) return null;
  const shared = new Set(others.flatMap(({ path }) => allItems(path).map(({ itemId }) => itemId)));
  const own = usualItems(base.path).filter(
    ({ itemId, facts }) => !shared.has(itemId) && (facts?.share ?? 0) >= CORE_SHARE,
  );
  if (own.length < MIN_WAY_ITEMS) return null;
  const middle = ({ items }: Bought): number =>
    own.map(({ itemId }) => items.get(heroId)?.get(itemId)?.matches ?? 0).sort((a, b) => a - b)[
      Math.floor(own.length / 2)
    ] ?? 0;
  const [total, earlier] = [bought.now, bought.before].map(({ heroes }) => heroes.get(heroId)?.matches ?? 0);
  if (!total || !earlier || middle(bought.now) < MIN_RISING_MATCHES) return null;
  const [now, before] = [middle(bought.now) / total, middle(bought.before) / earlier];
  const isNew = now >= MIN_RISING_SHARE && before <= NEW_WAY_MAX_BEFORE && now >= before * NEW_WAY_GROWTH;
  return isNew ? { now, before, days: bought.days, byItems: true } : null;
}

/** The builds of a hero that grew the most, each with its result in those days. "known" are the ones to leave out. */
export function risingBuilds<T extends Played>(
  heroId: number,
  spans: Spans<T>,
  known: ReadonlySet<number>,
): (T & { rise: Rise })[] {
  const ids = new Set(
    spans.recent.flatMap(({ builds }) =>
      builds.filter((each) => each.heroId === heroId && !known.has(each.buildId)).map(({ buildId }) => buildId),
    ),
  );
  const growth = ({ rise }: { rise: Rise }): number => rise.now - rise.before;
  return [...ids]
    .flatMap((id) => {
      const found = riseOf(heroId, new Set([id]), spans);
      const row = found?.span.builds.find(({ buildId }) => buildId === id);
      return found && row ? [{ ...row, rise: found.rise }] : [];
    })
    .sort((a, b) => growth(b) - growth(a) || a.buildId - b.buildId)
    .slice(0, MAX_RISING);
}

/** What stands out in a base: next to nobody played it before, it took off, or it wins more than almost any other. */
export type Mark = { kind: "new" | "fire"; rise: Rise } | { kind: "meta"; place: number };

/** "all" are the bases of every hero, for the place in the meta. Without "spans" only that one is known. */
export function markOf<T extends Played>(
  heroId: number,
  base: BaseBuild,
  all: readonly BaseResult[],
  spans: Spans<T> | null,
): Mark | null {
  const { buildId, also = [] } = base.source;
  const found = spans && riseOf(heroId, new Set([...(buildId === undefined ? [] : [buildId]), ...also]), spans);
  if (found && found.rise.now >= found.rise.before * NEW_BUILD_GROWTH) return { kind: "new", rise: found.rise };
  const others = basesOf(all.find((result) => result.heroId === heroId)).filter((each) => each !== base);
  const way = newWay(heroId, base, others, spans?.bought);
  if (way) return { kind: "new", rise: way };
  if (found) return { kind: "fire", rise: found.rise };
  const rate = ({ sample }: BaseBuild): number => sample.wins / sample.matches;
  if (base.sample.matches < MIN_META_MATCHES) return null;
  const better = all
    .flatMap((result) => basesOf(result))
    .filter((each) => each.sample.matches >= MIN_META_MATCHES && rate(each) > rate(base));
  return better.length < TOP_META ? { kind: "meta", place: better.length + 1 } : null;
}
