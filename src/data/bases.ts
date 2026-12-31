import {
  anchorsOf,
  buildBase,
  commonBuilds,
  companions,
  firstMaxedAbility,
  focusVariants,
  likeness,
  otherStyles,
  pickedVariant,
  playsStyle,
  rankCandidates,
  rankMainsBuilds,
  styleWinFloor,
} from "../core/base.ts";
import {
  BADGE_FALLBACK,
  BADGE_LOWEST,
  DAY_S,
  MAX_CANDIDATES,
  MAX_STYLE_CANDIDATES,
  MAX_STYLES,
  MIN_BUILD_MATCHES,
  MIN_BUILD_PLAYERS,
  MIN_POOL_HEROES,
  MIN_RISING_MATCHES,
  NEW_STYLE_DAYS,
  PICKED_BUILDS,
  PICKED_FALLBACK,
  SHORT_PERIOD_DAYS,
} from "../core/config.ts";
import { type HeroData } from "../core/heroData.ts";
import { type Pool, poolOf } from "../core/pool.ts";
import { isClearBase, isTwin } from "../core/style.ts";
import {
  type Assets,
  type BaseBuild,
  type BaseResult,
  type PublishedBuild,
  type Sample,
  STYLE_KEYS,
  type StyleKey,
} from "../core/types.ts";
import type { Api, BuildCandidate } from "./api.ts";
import { lastDays, type Period, periods } from "./periods.ts";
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
  /** The hero as the players of another rank play it. */
  heroAt(period: Period): Promise<HeroData | null | undefined>;
}

/** Loads the purchases and the ability order of the players of the build, and builds the base. */
async function finish(
  { api, data: hero, period, fresh }: Job,
  mainsData: MainsData | undefined,
  sample: Sample,
  published?: PublishedBuild,
  style?: StyleKey,
  also: readonly PublishedBuild[] = [],
  anchor?: number,
  focus?: number,
  authored = false,
): Promise<BaseBuild | null> {
  const [{ data, mains, joined }, tree] = await Promise.all([
    withBuild(api, period, hero, mainsData, published, {
      daily: true,
      fresh,
      also: also.map(({ buildId }) => buildId),
      anchor,
    }),
    // Everybody with the build at this rank. The same for the mains only costs 16 times more.
    patient(api.abilityTree(period, hero.hero.id, { buildId: published?.buildId, anchor, fresh })),
  ]);
  return buildBase(data, {
    sample,
    tree: tree ?? [],
    ...(mains ? { mains } : {}),
    ...(published ? { published } : {}),
    ...(style ? { style } : {}),
    ...(anchor === undefined ? {} : { anchor }),
    ...(focus === undefined ? {} : { focus }),
    ...(authored ? { authored } : {}),
    also: also.filter(({ buildId }) => joined.includes(buildId)),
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
    patient(api.itemStatsOf(period, data.hero.id, mains.players, fresh)),
    ...common.map((candidate) => open(api, candidate)),
  ]);
  if (!stats) return new Map();
  const bought = { matches: mains.matches, stats };
  return new Map(builds.flatMap((build) => (build ? [[build.buildId, likeness(build, bought, data.items)]] : [])));
}

const sampleOf = ({ wins, matches, minBadge, since, until }: Sample): Sample => ({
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

/**
 * The first base and those of the other ways to play the hero, when enough matches of this rank are played like that.
 * Each one joins the purchases of the good builds of its style, so no base follows a single author. They go into the
 * list one by one, so that a call that fails later does not take the ones before it away.
 */
async function allStyles(
  job: Job,
  mains: MainsData | undefined,
  everybody: readonly BuildCandidate[],
  bases: [BaseBuild, ...BaseBuild[]],
): Promise<void> {
  const [first] = bases;
  const common = everybody.toSorted((a, b) => b.matches - a.matches || a.buildId - b.buildId);
  const opened = (
    await Promise.all(
      common.slice(0, MAX_STYLE_CANDIDATES).map(async (candidate) => {
        const published = await open(job.api, candidate);
        return published ? [{ ...candidate, published }] : [];
      }),
    )
  ).flat();
  const { key: main } = first.style;
  const groups = otherStyles(job.data, main, opened);
  /** The builds that play like this one, by what its players buy. */
  const close = async (key: StyleKey, build: BuildCandidate): Promise<typeof opened> => {
    const { api, period, data, fresh } = job;
    const stats = await patient(api.itemStatsWith(period, data.hero.id, build.buildId, fresh));
    return stats ? companions(data, key, { ...build, stats }, opened) : [];
  };
  const join = (
    players: MainsData | undefined,
    key: StyleKey,
    lead: (typeof opened)[number],
    others: typeof opened,
    focus?: number,
  ): Promise<BaseBuild | null> => {
    const lists = others.map(({ published }) => published);
    return finish(job, players, together([lead, ...others]), lead.published, key, lists, undefined, focus);
  };

  const lead = opened.find((entry) => entry.buildId === first.source.buildId);
  const like = lead ? await close(main, lead) : [];
  const wide = lead && like.length > 0 ? await join(mains, main, lead, like) : null;
  if (wide?.style.key === main) bases[0] = wide;
  const mainFocus =
    (lead && firstMaxedAbility(job.data.hero, lead.published.abilityOrder)) ??
    firstMaxedAbility(job.data.hero, bases[0].abilityOrder);
  /** Two bases of one style need the ability in their names. */
  const addFocus = (base: BaseBuild): void => {
    if (base.style.key === main && bases[0].focus === undefined && mainFocus !== undefined)
      bases[0] = { ...bases[0], focus: mainFocus };
    bases.push(base);
  };
  for (const { style, focus, buildId } of PICKED_BUILDS.filter(({ heroId }) => heroId === job.data.hero.id)) {
    if (bases.length >= MAX_STYLES || (style === main && (focus === undefined || focus === mainFocus))) continue;
    if (bases.some((base) => base.style.key === style && base.focus === focus)) continue; // An earlier pick came out.
    const others = focus === undefined ? [] : pickedVariant(job.data, style, focus, opened);
    for (const candidate of [...(await openOne(buildId)), ...others].slice(0, MAX_CANDIDATES)) {
      const base = await picked(candidate, style, focus);
      if (!base) continue;
      addFocus(base);
      break;
    }
  }
  for (const { key, candidates } of groups) {
    if (bases.length >= MAX_STYLES) break;
    if (bases.some(({ style }) => style.key === key)) continue;
    const base = await another(key, candidates.slice(0, MAX_CANDIDATES));
    if (base) bases.push(base);
  }
  for (const { focus, candidates } of focusVariants(job.data, main, mainFocus, opened)) {
    if (bases.length >= MAX_STYLES) break;
    // Another build of the hero is about this ability already.
    if (bases.some((base) => base.focus === focus)) continue;
    const base = await anotherFocus(main, focus, candidates.slice(0, MAX_CANDIDATES));
    if (base) addFocus(base);
  }
  for (const key of STYLE_KEYS) {
    if (bases.length >= MAX_STYLES) break;
    // Tank and support items are shared across builds, so emerging anchors only look for damage styles.
    if (key === "tank" || key === "support" || bases.some(({ style }) => style.key === key)) continue;
    const base = await emerging(key);
    if (base) bases.push(base);
  }

  /** A style that people started to play before a published build of it got its matches. */
  async function emerging(key: StyleKey): Promise<BaseBuild | null> {
    const { api, data, fresh } = job;
    const floor = styleWinFloor(data);
    const period = lastDays(job.period, NEW_STYLE_DAYS);
    const [totals, purchases] = await Promise.all([
      patient(api.heroStats(period, fresh)),
      patient(api.itemStats(period, fresh)),
    ]);
    const [matches, stats] = [totals?.get(data.hero.id)?.matches, purchases?.get(data.hero.id)];
    if (!matches || !stats) return null;
    for (const anchor of anchorsOf(data, { matches, stats }, key)) {
      const group = await patient(api.itemStatsHaving(period, data.hero.id, anchor, fresh));
      const own = group?.get(anchor);
      if (!group || !own || own.wins / own.matches < floor) continue;
      const { wins, matches } = own;
      if (!playsStyle(data.items, { matches, stats: group }, key)) continue;
      const { minBadge, since, until } = period;
      const base = await finish(job, undefined, { wins, matches, minBadge, since, until }, undefined, key, [], anchor);
      if (base && fitsIn(base, key)) return base;
    }
    return null;
  }

  /** A clear example of its style that is not another base with a new name. */
  function fitsIn(base: BaseBuild, key: StyleKey, allowSameStyle = false): boolean {
    const { items } = job.data;
    return (
      base.style.key === key &&
      isClearBase(base, items) &&
      (allowSameStyle || !bases.some((other) => isTwin(base, other, items)))
    );
  }

  /** The best clear base of a style that differs from the ones already there. */
  async function another(key: StyleKey, candidates: typeof opened): Promise<BaseBuild | null> {
    for (const candidate of candidates) {
      const all = await close(key, candidate);
      // Together they can blur into what another base already is. Alone, the build may still be its own way to play.
      for (const others of all.length > 0 ? [all, []] : [all]) {
        // Without mains: most of them play the first style, and their purchases would bring its items back.
        const base = await join(undefined, key, candidate, others);
        if (base && fitsIn(base, key)) return base;
      }
    }
    return null;
  }

  /** One build by its ID, also when too few people play it for the list above, or play it only at lower ranks. */
  async function openOne(buildId: number): Promise<typeof opened> {
    const known = opened.find((entry) => entry.buildId === buildId);
    if (known) return [known];
    const { api, period, data, fresh } = job;
    for (const minBadge of [period.minBadge, ...PICKED_FALLBACK.filter((badge) => badge < period.minBadge)]) {
      const enough = minBadge === period.minBadge ? MIN_RISING_MATCHES : MIN_BUILD_MATCHES;
      const rows = await patient(api.buildStats({ ...period, minBadge }, fresh, enough, 0));
      const row = rows?.find((entry) => entry.heroId === data.hero.id && entry.buildId === buildId);
      if (!row) continue;
      const published = await open(api, row);
      return published ? [{ ...row, published }] : [];
    }
    return [];
  }

  /**
   * A build that the author wants. At a high rank so few people buy its items that they can fall out of it, and what is
   * left is another style. Then the purchases of a lower rank decide.
   */
  async function picked(
    candidate: (typeof opened)[number],
    style: StyleKey,
    focus?: number,
  ): Promise<BaseBuild | null> {
    const lower = BADGE_FALLBACK.filter((badge) => badge < job.period.minBadge && badge >= BADGE_LOWEST);
    for (const minBadge of [job.period.minBadge, ...lower]) {
      const period = { ...job.period, minBadge };
      const data = period.minBadge === job.period.minBadge ? job.data : await patient(job.heroAt(period));
      if (!data) continue;
      const { published } = candidate;
      const at = { ...job, period, data };
      const sample = { ...sampleOf(candidate), minBadge: Math.min(candidate.minBadge, minBadge) };
      const base = await finish(at, undefined, sample, published, style, [], undefined, focus, true);
      if (base && fitsIn(base, style, true)) return base;
    }
    return null;
  }

  /** A distinct ability-focused build within the main style (e.g. Grey Talon Guided Owl alongside Charged Shot). */
  async function anotherFocus(key: StyleKey, focus: number, candidates: typeof opened): Promise<BaseBuild | null> {
    for (const candidate of candidates) {
      const sameFocus = (await close(key, candidate)).filter(
        (other) => firstMaxedAbility(job.data.hero, other.published.abilityOrder) === focus,
      );
      for (const others of sameFocus.length > 0 ? [sameFocus, []] : [sameFocus]) {
        const base = await join(undefined, key, candidate, others, focus);
        if (base && fitsIn(base, key, true)) return base;
      }
    }
    return null;
  }
}

/** Results of several builds as one sample, over the same rank and period. */
const together = (list: readonly [Sample, ...Sample[]]): Sample => ({
  ...sampleOf(list[0]),
  wins: list.reduce((sum, { wins }) => sum + wins, 0),
  matches: list.reduce((sum, { matches }) => sum + matches, 0),
});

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
        const job: Job = {
          ...{ api, data, period, fresh },
          heroAt: async (other) => (await loadPeriod(api, assets, other, fresh)).hero(heroId),
        };
        const own = builds.filter((row) => row.heroId === heroId);
        let base = await fromCandidates(job, mains ?? undefined, own);
        if (!base && (isLong || lastOfRank) && data.heroTotal.matches >= MIN_BUILD_MATCHES) {
          base = await finish(job, mains ?? undefined, data.heroTotal);
        }
        if (!base) return;
        const bases: [BaseBuild, ...BaseBuild[]] = [base];
        try {
          await patient(allStyles(job, mains ?? undefined, own, bases));
        } finally {
          const [build, ...others] = bases;
          done.set(heroId, { build, ...(others.length > 0 ? { others } : {}) });
        }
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
