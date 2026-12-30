/**
 * What the project calculates once a day for everybody. A workflow of the repository asks the API, and GitHub Pages
 * serves the bases of each rank and the statistics behind them, so an installation spends nothing of its own limit.
 * Without the files, or with old ones, the app asks the API by itself.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { BADGE_ORACLE, DAY_S, PUBLISHED_KEEP_MS } from "../core/config.ts";
import { type Crowd, crowdSchema } from "../core/crowd.ts";
import type { Pool } from "../core/pool.ts";
import { baseBuildSchema } from "../core/saved.ts";
import type { BaseResult } from "../core/types.ts";
import { readBody } from "./body.ts";
import { poolFile, poolSchema } from "./pool.ts";

export const PUBLISHED_URL = "https://1kookieh.github.io/hexed/data";
/** How long the list of files counts before it is asked for again. */
const INDEX_TTL_MS = 15 * 60_000;
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 8 * 1024 * 1024;

/** Time of each answer, by the name of its cache file. */
const indexSchema = z.object({ at: z.number(), answers: z.record(z.string().regex(/^[\w-]+\.json$/), z.number()) });
export type PublishedIndex = z.infer<typeof indexSchema>;
const heroId = z.number().int();
const basesSchema = z.object({
  at: z.number(),
  results: z.array(
    z.union([
      z.object({ heroId, build: baseBuildSchema, others: z.array(baseBuildSchema).optional() }),
      z.object({ heroId, reason: z.string().max(200) }),
    ]),
  ),
  pool: poolSchema,
});

export interface PublishedBases {
  at: number;
  results: BaseResult[];
  pool: Pool;
}

export interface Published {
  /** Null when there is nothing recent for this rank. */
  bases(minBadge: number): Promise<PublishedBases | null>;
  /** The cache entry of an answer, "same" when the one from "at" is still the newest, or null without one. */
  answer(minBadge: number, name: string, at: number): Promise<unknown>;
  /** How the players of the last month do. The one that came with the app is a little older. */
  crowd(): Promise<Crowd | null>;
}

/** "version" is the shape of the files: an older app does not read what a newer one publishes. */
export function openPublished(options: { version: string; fetch?: typeof fetch; now?: () => number }): Published {
  const { version, fetch: doFetch = fetch, now = Date.now } = options;
  const indexes = new Map<number, { until: number; index: Promise<PublishedIndex | null> }>();

  async function load(path: string): Promise<unknown> {
    try {
      const response = await doFetch(`${PUBLISHED_URL}/${version}/${path}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      return JSON.parse((await readBody(response, MAX_BYTES)).toString("utf8")) as unknown;
    } catch {
      return null; // The API has the same numbers.
    }
  }
  const isRecent = (at: number): boolean => at > now() - PUBLISHED_KEEP_MS && at < now() + 3_600_000;

  function indexOf(minBadge: number): Promise<PublishedIndex | null> {
    const known = indexes.get(minBadge);
    if (known && now() < known.until) return known.index;
    const index = load(`${minBadge}/index.json`).then((data) => {
      const parsed = indexSchema.safeParse(data);
      return parsed.success && isRecent(parsed.data.at) ? parsed.data : null;
    });
    indexes.set(minBadge, { until: now() + INDEX_TTL_MS, index });
    return index;
  }

  let crowd: { until: number; value: Promise<Crowd | null> } | undefined;

  return {
    crowd() {
      if (!crowd || now() >= crowd.until) {
        const value = load("crowd.json").then((data) => crowdSchema.safeParse(data).data ?? null);
        const asked = { until: now() + PUBLISHED_KEEP_MS, value };
        crowd = asked;
        // A failure is only of this moment.
        void value.then((found) => {
          if (!found) asked.until = now() + INDEX_TTL_MS;
        });
      }
      return crowd.value;
    },
    async bases(minBadge) {
      if (!(await indexOf(minBadge))) return null;
      const parsed = basesSchema.safeParse(await load(`${minBadge}/bases.json`));
      return parsed.success && isRecent(parsed.data.at) ? parsed.data : null;
    },
    async answer(minBadge, name, at) {
      const newest = (await indexOf(minBadge))?.answers[name];
      if (newest === undefined || !isRecent(newest) || newest < at) return null;
      if (newest === at) return "same";
      // The date of the entry decides how long it counts here, so it has to be the one of the list.
      const entry = z
        .object({ at: z.literal(newest) })
        .loose()
        .safeParse(await load(`${minBadge}/${name}`));
      return entry.success ? entry.data : null;
    },
  };
}

/**
 * The rank whose files have the answer to a request, or null when none has. Street Brawl has no ranks, so its numbers
 * go out once, with the lowest rank that is published.
 */
export function publishedRank(params: Record<string, unknown>): number | null {
  const { min_average_badge: badge, game_mode: mode } = params;
  if (typeof badge === "number") return badge;
  return badge === undefined && mode === "street_brawl" ? BADGE_ORACLE : null;
}

/** Answers that tell who somebody is have no place in a public file. */
const PRIVATE = /account_id|personaname|steamid/i;

/**
 * Writes the files that "openPublished" reads: the bases of one rank and the statistics of that rank in the cache.
 * Answers for the ranks below, which a rare hero needs, belong to the run of those ranks.
 */
export async function writePublished(
  folder: string,
  cacheDir: string,
  { minBadge, at, results, pool }: { minBadge: number; at: number; results: BaseResult[]; pool: Pool },
): Promise<number> {
  const answers: PublishedIndex["answers"] = {};
  await mkdir(folder, { recursive: true });
  const put = async (name: string, text: string): Promise<void> => {
    if (PRIVATE.test(text)) throw new Error(`${name} tells who a player is`);
    await writeFile(join(folder, name), text);
  };
  for (const name of await readdir(cacheDir)) {
    if (!/^(analytics|scoreboards)-[\w-]+\.json$/.test(name)) continue;
    const text = await readFile(join(cacheDir, name), "utf8");
    const { at: time, sent } = JSON.parse(text) as { at: number; sent: Record<string, unknown> };
    if (publishedRank(sent) !== minBadge || time < at - DAY_S * 1000) continue;
    await put(name, text);
    answers[name] = time;
  }
  const clean = results.map((entry) => ("build" in entry ? entry : { heroId: entry.heroId, reason: entry.reason }));
  await put("bases.json", JSON.stringify({ at, results: clean, pool: poolFile(pool) }));
  await put("index.json", JSON.stringify({ at, answers } satisfies PublishedIndex));
  return Object.keys(answers).length;
}
