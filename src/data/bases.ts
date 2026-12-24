import { buildBase, commonBuilds, likeness, otherStyles, rankCandidates, rankMainsBuilds } from "../core/base.ts";
import {
  BADGE_FALLBACK,
  DAY_S,
  MAX_CANDIDATES,
  MAX_STYLE_CANDIDATES,
  MAX_STYLES,
  MIN_BUILD_MATCHES,
  MIN_BUILD_PLAYERS,
  MIN_POOL_HEROES,
  SHORT_PERIOD_DAYS,
} from "../core/config.ts";
import { type HeroData } from "../core/heroData.ts";
import { type Pool, poolOf } from "../core/pool.ts";
import { isTwin } from "../core/style.ts";
import type { Assets, BaseBuild, BaseResult, PublishedBuild, Sample, StyleKey } from "../core/types.ts";
import { type Api, type BuildCandidate, type Period, periods } from "./api.ts";
import { ApiError } from "./client.ts";
import { isTemporary, loadMains, loadPeriod, type MainsData, orShorter, patient, withBuild } from "./heroes.ts";

export interface BaseRequest {
  minBadge: number;
  /** Unix seconds. */
  now: number;
  /** All playable heroes when absent. */
  heroIds?: readonly number[];
  /** Waits for new data instead of using an expired cache. */
  fresh?: boolean;
  /** Called when a hero is done, with or without a base. */
  onHero?: (heroId: number) => void;
}

const HEROES_AT_ONCE = 4;

/** One hero in one period. */
interface Job {
  api: Api;
  data: HeroData;
  period: Period;
  fresh: boolean;
}

/** Loads the purchases and the ability order of the players of the build, and builds the base. */
async function finish(
  { api, data: hero, period, fresh }: Job,
  mainsData: MainsData | undefined,
  sample: Sample,
  published?: PublishedBuild,
  style?: StyleKey,
): Promise<BaseBuild | null> {
  const [{ data, mains }, tree] = await Promise.all([
    withBuild(api, period, hero, mainsData, published, { daily: true, fresh }),
    // Everybody with the build at this rank. The same for the mains only costs 16 times more.
    patient(api.abilityTree(period, hero.hero.id, { buildId: published?.buildId, fresh })),
  ]);
  return buildBase(data, {
    sample,
    tree: tree ?? [],
    ...(mains ? { mains } : {}),
    ...(published ? { published } : {}),
    ...(style ? { style } : {}),
  });
}

async function fromCandidates(
  job: Job,
  mains: MainsData | undefined,
  everybody: readonly BuildCandidate[],
): Promise<BaseBuild | null> {
  // The builds of the mains come first, the common ones before the rare ones. The others follow by everybody's result.
  const preferred = rankMainsBuilds(mains?.candidates ?? [], mains && (await closenessOf(job, mains)));
  const others = rankCandidates(everybody.filter(({ players }) => players >= MIN_BUILD_PLAYERS)).filter((row) =>
    preferred.every(({ buildId }) => buildId !== row.buildId),
  );
  for (const candidate of [...preferred, ...others].slice(0, MAX_CANDIDATES)) {
    const published = await open(job.api, candidate);
    const base = published && (await finish(job, mains, sampleOf(candidate), published));
    if (base) return base;
  }
  return null;
}

/** How close each common build of the mains is to what they buy. Its lists are free, and the purchases are used again. */
async function closenessOf({ api, data, period, fresh }: Job, mains: MainsData): Promise<Map<number, number>> {
  const common = commonBuilds(mains.candidates);
  if (common.length < 2) return new Map();
  const [stats, ...builds] = await Promise.all([
    patient(api.itemStatsOf(period, data.hero.id, mains.players, { fresh })),
    ...common.map((candidate) => open(api, candidate)),
  ]);
  if (!stats) return new Map();
  const bought = { matches: mains.matches, stats };
  return new Map(builds.flatMap((build) => (build ? [[build.buildId, likeness(build, bought, data.items)]] : [])));
}

const sampleOf = ({ wins, matches, minBadge, since, until }: BuildCandidate): Sample => ({
  wins,
  matches,
  minBadge,
  since,
  until,
});

/** Null when this build cannot be used: one bad build does not stop the hero. */
async function open(api: Api, { buildId, heroId }: BuildCandidate): Promise<PublishedBuild | null> {
  try {
    const published = await api.publishedBuild(buildId);
    return published?.heroId === heroId ? published : null;
  } catch (error) {
    if (!(error instanceof ApiError) || isTemporary(error)) throw error;
    return null;
  }
}

/** Bases of the other ways to play the hero, when enough matches of this rank are played like that. */
async function moreStyles(job: Job, everybody: readonly BuildCandidate[], first: BaseBuild): Promise<BaseBuild[]> {
  const common = everybody.toSorted((a, b) => b.matches - a.matches || a.buildId - b.buildId);
  const opened = await Promise.all(
    common.slice(0, MAX_STYLE_CANDIDATES).map(async (candidate) => {
      const published = await open(job.api, candidate);
      return published ? [{ ...candidate, published }] : [];
    }),
  );
  const bases = [first];
  for (const { key, candidates } of otherStyles(job.data, first.style.key, opened.flat())) {
    if (bases.length >= MAX_STYLES) break;
    for (const candidate of candidates.slice(0, MAX_CANDIDATES)) {
      // Without mains: most of them play the first style, and their purchases would bring its items back.
      const base = await finish(job, undefined, sampleOf(candidate), candidate.published, key);
      if (base?.style.key !== key || bases.some((other) => isTwin(base, other, job.data.items))) continue;
      bases.push(base);
      break;
    }
  }
  return bases.slice(1);
}

/**
 * Base of each hero, or the reason why there is none. Tries the requested rank and period, then
 * 30 days, then item results alone, and only then lower ranks. "pool" is what all these heroes buy against each enemy.
 */
export async function computeBases(
  api: Api,
  assets: Assets,
  request: BaseRequest,
): Promise<{ results: BaseResult[]; patchStart: number | null; pool?: Pool }> {
  const { fresh = false } = request;
  // Without the date of the patch, the period would mix matches from before it.
  const patchStart = await patient(api.patchStart(fresh));
  const list = periods(request.minBadge, patchStart, request.now, BADGE_FALLBACK);
  const done = new Map<number, { build: BaseBuild; others?: BaseBuild[] }>();
  const failures = new Map<number, ApiError>();
  const loadedHeroes = new Map<number, HeroData>();
  let pending = request.heroIds ? [...request.heroIds] : assets.heroes.map((hero) => hero.id);

  for (const [index, wanted] of list.entries()) {
    if (pending.length === 0) break;
    let loaded: Awaited<ReturnType<typeof loadPeriod>>;
    let builds: BuildCandidate[];
    let period: Period;
    try {
      [period, [loaded, builds]] = await orShorter(wanted, (each) =>
        Promise.all([loadPeriod(api, assets, each, fresh), api.buildStats(each, fresh)]),
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // Keep the heroes already done and try the next period.
      for (const heroId of pending) failures.set(heroId, error);
      if (isTemporary(error)) break; // A lower rank must not take the place of an answer that is only late.
      continue;
    }
    // A period this long is enough for item results. Older matches would only bring back items from before a patch.
    const isLong = period.until - period.since >= SHORT_PERIOD_DAYS * DAY_S;
    const lastOfRank = !list.slice(index + 1).some((later) => later.minBadge === period.minBadge);
    // Mains are found over the whole month, even when the statistics start at a recent patch.
    const month = list.find((entry) => entry.minBadge === period.minBadge && entry.variant === "30d") ?? period;
    // A few heroes at a time: when the hourly limit ends halfway, it has paid for whole heroes.
    const queue = [...pending];
    const next = async (): Promise<void> => {
      for (let heroId = queue.shift(); heroId !== undefined; heroId = queue.shift()) await calculate(heroId);
    };
    const calculate = async (heroId: number): Promise<void> => {
      try {
        const [hero, mains] = await Promise.all([
          loaded.hero(heroId),
          patient(loadMains(api, period, month, heroId, fresh)),
        ]);
        if (!hero) return;
        if (hero.matchups) loadedHeroes.set(heroId, hero);
        // Null is a failed query, and undefined a hero that few people main.
        const data: HeroData = mains === null ? { ...hero, missing: [...(hero.missing ?? []), "mains"] } : hero;
        const job: Job = { api, data, period, fresh };
        const own = builds.filter((row) => row.heroId === heroId);
        let base = await fromCandidates(job, mains ?? undefined, own);
        if (!base && (isLong || lastOfRank) && data.heroTotal.matches >= MIN_BUILD_MATCHES) {
          base = await finish(job, mains ?? undefined, data.heroTotal);
        }
        if (!base) return;
        done.set(heroId, { build: base });
        const others = await patient(moreStyles(job, own, base));
        if (others?.length) done.set(heroId, { build: base, others });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        failures.set(heroId, error);
      }
    };
    await Promise.all(Array.from({ length: HEROES_AT_ONCE }, next));
    pending = pending.filter((heroId) => {
      const failure = failures.get(heroId);
      const left = !done.has(heroId) && !(failure && isTemporary(failure));
      if (!left) request.onHero?.(heroId);
      return left;
    });
  }

  const ids = request.heroIds ?? assets.heroes.map((hero) => hero.id);
  const results = ids.map((heroId): BaseResult => {
    const bases = done.get(heroId);
    const failure = failures.get(heroId);
    // Another style can be the part that failed.
    if (bases) return { heroId, ...bases, ...(failure && isTemporary(failure) ? { temporary: true } : {}) };
    if (failure) return { heroId, reason: failure.message, temporary: isTemporary(failure) };
    return { heroId, reason: "Not enough matches at any rank in the last 30 days." };
  });
  // A run for a few heroes does not speak for all of them.
  const pool = loadedHeroes.size >= MIN_POOL_HEROES ? poolOf(loadedHeroes.values()) : undefined;
  return { results, patchStart, ...(pool ? { pool } : {}) };
}
