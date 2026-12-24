/** Loads what the builds need about a hero: totals, items, effects, mains, imbue votes and matchups. */
import { MIN_MAINS_TOTAL, NEW_STYLE_DAYS, SHORT_PERIOD_DAYS } from "../core/config.ts";
import { type HeroData, joinPurchases, type Matchup, type Purchases } from "../core/heroData.ts";
import { imbueTargets } from "../core/imbue.ts";
import type { Assets, Mains, MissingData, PublishedBuild } from "../core/types.ts";
import { type Api, type BuildCandidate, createApi, DAILY_TTL, lastDays, type Period, type Players } from "./api.ts";
import { isFree } from "./budget.ts";
import { ApiError } from "./client.ts";

/** Null instead of an error of the API: this data improves the build, and the build says what was missing. */
export async function optional<T>(job: Promise<T>): Promise<T | null> {
  try {
    return await job;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** The answer may come later today, so it says nothing about the hero. */
export const isTemporary = ({ kind, status = 0 }: ApiError): boolean =>
  kind === "offline" || kind === "limit" || (status >= 500 && status !== 504);

/** The same for the daily run, except when the answer is only late: a base can wait for it, a match cannot. */
export async function patient<T>(job: Promise<T>): Promise<T | null> {
  try {
    return await job;
  } catch (error) {
    if (error instanceof ApiError && !isTemporary(error)) return null;
    throw error;
  }
}

/**
 * Loads a period, or its last days when the API runs out of time. All its queries change together: purchases of
 * 14 days divided by the matches of 30 would look like an item that people stopped buying.
 */
export async function orShorter<T>(period: Period, load: (period: Period) => Promise<T>): Promise<[Period, T]> {
  try {
    return [period, await load(period)];
  } catch (error) {
    const short = lastDays(period, SHORT_PERIOD_DAYS);
    if (!(error instanceof ApiError) || error.status !== 504 || short === period) throw error;
    return [short, await load(short)];
  }
}

/**
 * Loads statistics that are divided by each other, all from the same daily run. A run that stopped halfway leaves
 * new totals beside old purchases, so whatever is much older than the newest answer is asked for again.
 */
export async function sameRun<T>(api: Api, load: (api: Api) => Promise<T>): Promise<T> {
  let [oldest, newest] = [Infinity, 0];
  const from = (notBefore: number): Api =>
    createApi({
      async get(request) {
        let answer = await api.client.get(request);
        if (isFree(request.path)) return answer;
        if (answer.at < notBefore) answer = await api.client.get({ ...request, ttlMs: 0, fresh: true });
        oldest = Math.min(oldest, answer.at);
        newest = Math.max(newest, answer.at);
        return answer;
      },
    });
  const loaded = await load(from(0));
  return newest - oldest > DAILY_TTL ? load(from(newest - DAILY_TTL)) : loaded;
}

/** Results of the hero, and of each item, against every enemy. */
export async function loadMatchups(
  api: Api,
  period: Period,
  heroId: number,
  fresh = false,
): Promise<Map<number, Matchup>> {
  const [results, items] = await Promise.all([
    api.counters(period, fresh),
    api.itemStatsByEnemy(period, heroId, fresh),
  ]);
  return new Map(
    [...(results.get(heroId) ?? [])].flatMap(([enemy, result]): [number, Matchup][] => {
      const against = items.get(enemy);
      return against ? [[enemy, { result, items: against }]] : [];
    }),
  );
}

/** Everything about one period that comes for all heroes at once. */
export async function loadPeriod(api: Api, assets: Assets, period: Period, fresh: boolean) {
  const [heroTotals, itemStats, power] = await Promise.all([
    api.heroStats(period, fresh),
    api.itemStats(period, fresh),
    patient(api.itemPower(period, fresh)),
  ]);
  const items = new Map(assets.items.map((item) => [item.id, item]));

  return {
    async hero(heroId: number): Promise<HeroData | null> {
      const hero = assets.heroes.find((entry) => entry.id === heroId);
      const heroTotal = heroTotals.get(heroId);
      const stats = itemStats.get(heroId);
      if (!hero || !heroTotal || !stats) return null;
      const missing: MissingData[] = power ? [] : ["power"];
      const data: HeroData = { hero, items, stats, heroTotal, missing };
      const own = power?.get(heroId);
      if (own) data.power = own;
      const matchups = await patient(loadMatchups(api, period, heroId, fresh));
      return matchups ? { ...data, matchups } : { ...data, missing: [...missing, "matchups"] };
    },
  };
}

const followersOf = async (
  api: Api,
  period: Period,
  { buildId }: PublishedBuild,
): Promise<BuildCandidate | undefined> =>
  (await optional(api.buildStats(period)))?.find((row) => row.buildId === buildId);

export interface MainsData {
  players: Players;
  matches: number;
  candidates: BuildCandidate[];
}

/** Players who main the hero, found over a whole month, and what they did in the period. Undefined when they are too few. */
export async function loadMains(
  api: Api,
  period: Period,
  month: Period,
  heroId: number,
  fresh = false,
): Promise<MainsData | undefined> {
  const players = await api.mains(month, heroId, fresh);
  if (players.count === 0) return undefined;
  const { matches, candidates } = await api.resultsOf(period, heroId, players, fresh);
  return matches >= MIN_MAINS_TOTAL ? { players, matches, candidates } : undefined;
}

/** The players who bought an item, as a group. Everybody in it has the item, so its own row counts them. */
function buyersOf(stats: Purchases["stats"] | null, itemId = 0): Purchases | undefined {
  const matches = stats?.get(itemId)?.matches;
  return stats && matches ? { matches, stats } : undefined;
}

/**
 * Adds what depends on the published build and on the mains: purchases, imbue targets and income. Without mains,
 * the players of the build speak for the hero: in a second style, the usual items are those of the other one.
 */
export async function withBuild(
  api: Api,
  period: Period,
  data: HeroData,
  mains: MainsData | undefined,
  published: PublishedBuild | undefined,
  options: { daily: boolean; fresh?: boolean; also?: readonly number[]; anchor?: number | undefined },
): Promise<{ data: HeroData; mains?: Mains; joined: readonly number[] }> {
  const { daily, fresh = false, also = [], anchor } = options;
  const extra = daily ? patient : optional;
  const heroId = data.hero.id;
  const uses = published && mains?.candidates.find(({ buildId }) => buildId === published.buildId);
  const joined = published && also.length > 0 ? [published.buildId, ...also] : [];
  const followers = published && !uses && joined.length === 0 ? await followersOf(api, period, published) : undefined;
  const [everyMatch, withPublished, voters, income, matchLength, groups, buyers] = await Promise.all([
    mains && extra(api.itemStatsOf(period, heroId, mains.players, { fresh })),
    joined.length > 0
      ? null
      : mains && uses
        ? extra(api.itemStatsOf(period, heroId, mains.players, { buildId: published.buildId, fresh }))
        : published && followers
          ? extra(api.itemStatsWith(period, heroId, published.buildId, fresh))
          : null,
    extra(api.popularBuilds(heroId)),
    daily ? extra(api.income(period, heroId)) : null,
    daily ? extra(api.matchLength(period)) : null,
    // Everybody with each build: the same for the mains only costs 16 times more.
    Promise.all(
      joined.map(async (buildId): Promise<Purchases[]> => {
        const row = (await extra(api.buildStats(period, fresh)))?.find((entry) => entry.buildId === buildId);
        const stats = row && (await extra(api.itemStatsWith(period, heroId, buildId, fresh)));
        return stats ? [{ matches: row.matches, stats }] : [];
      }),
    ),
    anchor === undefined ? null : extra(api.itemStatsHaving(lastDays(period, NEW_STYLE_DAYS), heroId, anchor, fresh)),
  ]);
  const missing = [...(data.missing ?? [])];
  if (mains && !everyMatch) missing.push("mains");
  if (!voters) missing.push("imbue");
  if (daily && (!income || !matchLength)) missing.push("income");
  const buildMatches = (uses ?? followers)?.matches;
  // Without the build that the base starts from, the others would tell another story: the mains speak alone then.
  const together = groups[0]?.length ? groups.flat() : [];
  const single =
    buildMatches && withPublished ? { matches: buildMatches, stats: withPublished } : buyersOf(buyers, anchor);
  const path = together.length > 0 ? joinPurchases(together) : single;
  const own = mains ? everyMatch && { matches: mains.matches, stats: everyMatch } : path;
  return {
    data: {
      ...data,
      imbues: imbueTargets(data.hero, data.items, voters ?? [], published),
      ...(income ? { income } : {}),
      ...(matchLength ? { matchLength } : {}),
      ...(own ? { mains: own } : {}),
      ...(path ? { path } : {}),
      missing,
    },
    ...(mains && everyMatch
      ? { mains: { players: mains.players.count, matches: mains.matches, buildMatches: uses?.matches ?? 0 } }
      : {}),
    // The builds whose purchases arrived.
    joined: together.length > 0 ? joined.filter((_, i) => groups[i]?.length) : [],
  };
}
