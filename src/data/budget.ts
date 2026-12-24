/**
 * What this computer has spent of the API's limits. The API counts megabytes read from its database per IP, in two
 * sliding windows, and answers 429 once either is used up. Its header only shows the tighter window, so the hour is
 * counted here, and a file keeps the count when the app restarts.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { API_HOUR, API_MINUTE, UNKNOWN_COST } from "../core/config.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Room for clock differences with the server. */
const MARGIN_MS = 1000;

const fileSchema = z.object({
  spent: z.array(
    z.object({ id: z.string().default(() => randomUUID()), at: z.number(), cost: z.number().nonnegative() }),
  ),
  costs: z.record(z.string(), z.number().nonnegative()),
  blockedUntil: z.number(),
});

interface Entry {
  id: string;
  at: number;
  cost: number;
}

export interface Budget {
  /**
   * Books the expected cost of a call, or returns how long to wait for it, in ms. "share" is the part of each limit
   * that the caller may use: what is left over stays free for more urgent work.
   */
  reserve(shape: string, share: number): { settle(cost?: number): void } | { waitMs: number };
  /** The API said that nothing is left until this time. */
  block(until: number): void;
  /** Units spent in the last hour. */
  readonly spent: number;
}

/** A call that costs nothing and never waits: builds, patches and assets do not count towards the limit. */
export const isFree = (path: string): boolean => !path.startsWith("/v1/analytics/");

/** Without a file, or after "isClosed", the count lives in memory only. */
export function openBudget(
  file: string | null,
  now: () => number = Date.now,
  isClosed: () => boolean = () => false,
): Budget {
  let spent: Entry[] = [];
  /** Calls of this process. Only it knows their real cost, and the file knows all the others better. */
  const own = new Set<string>();
  let costs = new Map<string, number>();
  let blockedUntil = 0;

  /**
   * Joins what other processes wrote since the last time.
   * ponytail: no lock file. Two writes in the same instant can lose one call, and the header of the API shows it.
   */
  function load(): void {
    if (file === null) return;
    try {
      const saved = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      // A clock that was set back must not block the app for days.
      spent = [
        ...saved.spent.filter(({ id, at }) => !own.has(id) && at <= now()),
        ...spent.filter(({ id }) => own.has(id)),
      ].filter(({ at }) => at > now() - HOUR_MS - MARGIN_MS);
      costs = new Map([...Object.entries(saved.costs), ...costs]);
      blockedUntil = Math.max(blockedUntil, Math.min(saved.blockedUntil, now() + HOUR_MS));
    } catch {
      // No file yet, or a broken one: the count in memory goes on.
    }
  }
  load();

  // Small and rare enough to write at once: a crash right after a heavy call must not forget it.
  function save(): void {
    if (file === null || isClosed()) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify({ spent, costs: Object.fromEntries(costs), blockedUntil }));
      renameSync(`${file}.tmp`, file);
    } catch {
      // Without a disk, the count goes on in memory.
    }
  }

  /** Time until the calls in the window leave room for this one. Null when it would never fit. */
  function waitIn(windowMs: number, limit: number, cost: number): number {
    const start = now() - windowMs - MARGIN_MS;
    const recent = spent.filter(({ at }) => at > start);
    let used = recent.reduce((sum, entry) => sum + entry.cost, 0);
    if (used === 0 || used + cost <= limit) return 0;
    for (const entry of recent.toSorted((a, b) => a.at - b.at)) {
      used -= entry.cost;
      if (used + cost <= limit || used <= 0) return entry.at - start;
    }
    return 0;
  }

  return {
    reserve(shape, share) {
      load();
      const cost = costs.get(shape) ?? UNKNOWN_COST;
      const waitMs = Math.max(
        blockedUntil - now(),
        waitIn(MINUTE_MS, API_MINUTE * share, cost),
        waitIn(HOUR_MS, API_HOUR * share, cost),
        0,
      );
      if (waitMs > 0) return { waitMs };
      const entry: Entry = { id: randomUUID(), at: now(), cost };
      own.add(entry.id);
      spent = [...spent, entry];
      save();
      return {
        settle(real) {
          load();
          if (real !== undefined) {
            entry.cost = real;
            // The next estimate forgets an unusual peak slowly, and learns a higher cost at once.
            if (real > 0) costs.set(shape, Math.max(real, (costs.get(shape) ?? 0) * 0.8));
          }
          entry.at = now(); // The API counts a call when it ends.
          save();
        },
      };
    },
    block(until) {
      load();
      blockedUntil = Math.max(blockedUntil, Math.min(until, now() + HOUR_MS));
      save();
    },
    get spent() {
      return spent.filter(({ at }) => at > now() - HOUR_MS).reduce((sum, { cost }) => sum + cost, 0);
    },
  };
}
