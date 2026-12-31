import { BADGE_FALLBACK, BADGE_LOWEST, MIN_MATCHUP_MATCHES } from "../core/config.ts";
import type { HeroData } from "../core/heroData.ts";
import { buildMatch } from "../core/match.ts";
import type { Pool } from "../core/pool.ts";
import { answerStrong } from "../core/strong.ts";
import type { Assets, BaseBuild, ItemStat, MatchBuild, Roster } from "../core/types.ts";
import type { Api } from "./api.ts";
import { type Period, periods } from "./periods.ts";
import { ApiError } from "./client.ts";
import { loadMains, loadMatchups, optional, orShorter, sameRun, withBuild } from "./heroes.ts";

export interface MatchRequest {
  matchId: string;
  roster: Roster;
  partial: boolean;
  base: BaseBuild;
  /** From the daily run. A match never asks the API for it: that is one expensive call per hero. */
  pool?: Pool | undefined;
  /** In the middle of the match: the build that the player follows, the strong enemies and the own souls. */
  update?: { from: MatchBuild; strong: readonly number[]; souls: number };
  /** Unix seconds. */
  now: number;
}

async function loadPeriod(api: Api, period: Period, heroId: number, enemies: readonly number[]) {
  const [every, totals, stats, power] = await Promise.all([
    loadMatchups(api, period, heroId),
    api.heroStats(period),
    api.itemStats(period),
    optional(api.itemPower(period)),
  ]);
  const matchups = new Map([...every].filter(([enemy]) => enemies.includes(enemy)));
  return {
    period,
    power: power?.get(heroId),
    heroTotal: totals.get(heroId),
    stats: stats.get(heroId) ?? new Map<number, ItemStat>(),
    matchups,
    smallest: Math.min(...enemies.map((enemy) => matchups.get(enemy)?.result.matches ?? 0)),
  };
}
type Loaded = Awaited<ReturnType<typeof loadPeriod>>;

/**
 * Loads what the match calculation needs, starting at the rank of the base and the last patch. When a
 * matchup has too few matches, it widens the period and then the rank, like the bases do.
 */
export async function computeMatch(api: Api, assets: Assets, request: MatchRequest): Promise<MatchBuild> {
  const { roster, base, now, pool } = request;
  const hero = assets.heroes.find((entry) => entry.id === roster.heroId);
  if (!hero) throw new Error(`Hero ${roster.heroId} is not in the current list`);
  const enemies = [...new Set(roster.enemies)];
  const patchStart = await optional(api.patchStart());
  // A picked build can have its result from a rank that nobody chose. The enemies count from a published one.
  const list = periods(Math.max(base.sample.minBadge, BADGE_LOWEST), patchStart, now, BADGE_FALLBACK);

  let best: Loaded | undefined;
  let failure: ApiError | undefined;
  for (const wanted of list) {
    let loaded: Loaded;
    try {
      [, loaded] = await orShorter(wanted, (period) =>
        sameRun(api, (each) => loadPeriod(each, period, hero.id, enemies)),
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (best) break; // The wider sample was a bonus: the match does not wait for it.
      failure ??= error;
      continue;
    }
    if (loaded.heroTotal && (!best || loaded.smallest > best.smallest)) best = loaded;
    if (loaded.smallest >= MIN_MATCHUP_MATCHES) break;
  }
  if (!best?.heroTotal) throw failure ?? new Error(`There are no results for ${hero.name} in this period`);

  const { heroTotal, stats, matchups, power, period } = best;
  const items = new Map(assets.items.map((item) => [item.id, item]));
  const month = list.find((entry) => entry.minBadge === period.minBadge && entry.variant === "30d") ?? period;
  const { buildId, also, anchor } = base.source;
  const published = buildId === undefined ? null : await optional(api.publishedBuild(buildId));
  const plain: HeroData = {
    hero,
    items,
    stats,
    heroTotal,
    matchups,
    ...(power ? { power } : {}),
    ...(pool ? { pool } : {}),
  };
  // An answer costs about what it delays, so the souls of each moment do not matter here.
  const { data } = await sameRun(api, async (each) => {
    // A base without mains is a second style, or a hero that few people play: its own players decide.
    const mains = base.mains ? await optional(loadMains(each, period, month, hero.id)) : null;
    return withBuild(each, period, plain, mains ?? undefined, published ?? undefined, {
      daily: false,
      ...(also ? { also } : {}),
      anchor,
    });
  });
  const { update } = request;
  return update ? answerStrong(update.from, data, update.strong, update.souls) : buildMatch({ ...request, data });
}
