/** What players do now: published builds that took off in the last days, and what stands out among the bases. */
import {
  MAX_RISING,
  MIN_META_MATCHES,
  MIN_RISING_GROWTH,
  MIN_RISING_SHARE,
  NEW_BUILD_GROWTH,
  TOP_META,
} from "./config.ts";
import { basesOf } from "./style.ts";
import type { BaseBuild, BaseResult, Rise, Sample } from "./types.ts";

type Played = Sample & { heroId: number; buildId: number };
/** Builds and heroes over the same days. */
export interface Span<T extends Played> {
  days: number;
  builds: readonly T[];
  heroes: ReadonlyMap<number, { matches: number }>;
}
export interface Spans<T extends Played> {
  month: Span<T>;
  /** The last days of that month. */
  recent: readonly Span<T>[];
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
  if (found) return { kind: found.rise.now >= found.rise.before * NEW_BUILD_GROWTH ? "new" : "fire", rise: found.rise };
  const rate = ({ sample }: BaseBuild): number => sample.wins / sample.matches;
  if (base.sample.matches < MIN_META_MATCHES) return null;
  const better = all
    .flatMap((result) => basesOf(result))
    .filter((each) => each.sample.matches >= MIN_META_MATCHES && rate(each) > rate(base));
  return better.length < TOP_META ? { kind: "meta", place: better.length + 1 } : null;
}
