/** The rank and the days that a query covers. */
import { DAY_S, MAX_PERIOD_DAYS } from "../core/config.ts";
import type { Scope } from "../core/types.ts";
import type { Fetched } from "./client.ts";

/** Rank and period of a query, with the label that goes into the cache key. */
export interface Period extends Scope {
  variant: string;
  /** It ended with a later patch, so its numbers do not change any more. */
  isOver?: boolean;
  /** It ended too, and the next day asks for another one. */
  isPast?: boolean;
}

/**
 * From the best period to the wider ones: since the last balance patch, the next rank below since the patch, and only
 * then 30 days, which bring matches from before the patch, down to lower ranks.
 */
export function periods(
  minBadge: number,
  patchStart: number | null,
  nowS: number,
  fallback: readonly number[],
): Period[] {
  const monthAgo = Math.floor(nowS / DAY_S - MAX_PERIOD_DAYS) * DAY_S;
  const lower = fallback.filter((badge) => badge < minBadge);
  const month = (badge: number): Period => ({ minBadge: badge, since: monthAgo, until: nowS, variant: "30d" });
  const months = [minBadge, ...lower].map(month);
  if (patchStart === null || patchStart <= monthAgo || patchStart >= nowS) return months;
  const patch = (badge: number): Period => ({
    ...{ minBadge: badge, since: patchStart, until: nowS, variant: `patch-${patchStart}` },
  });
  return [...[minBadge, ...lower.slice(0, 1)].map(patch), ...months];
}

/** The last days of a period, for what is new. The cache tells a period that is over from the current one by its name. */
export function lastDays(period: Period, days: number): Period {
  const since = Math.floor(period.until / DAY_S - days) * DAY_S;
  return since > period.since
    ? { ...period, since, variant: period.isOver ? `${period.variant}-${days}d` : `${days}d` }
    : period;
}

/** The days before a period, as many as it has. */
export const daysBefore = (period: Period): Period => ({
  ...period,
  ...{ since: 2 * period.since - Math.floor(period.until / DAY_S) * DAY_S, until: period.since },
  ...{ variant: `${period.variant}-before`, isPast: true },
});

/** Period of an answer: a cached one can start on an earlier day, and it ends when the response arrived. */
export function sentScope(fetched: Fetched<unknown>, period: Period): Scope {
  return {
    minBadge: period.minBadge,
    since: Number(fetched.sent.min_unix_timestamp ?? period.since),
    until: period.isOver ? period.until : Math.floor(fetched.at / 1000),
  };
}
