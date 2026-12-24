/** What the hero pages show besides the builds: numbers, matchups and the builds of the community. */
import { BADGE_FALLBACK, COMMUNITY_BUILDS } from "../core/config.ts";
import type { CommunityBuild, Meta } from "../core/types.ts";
import { type Api, type Period, periods } from "./api.ts";
import { optional, orShorter } from "./heroes.ts";

/** The same period as the bases: since the last patch, or 30 days. */
async function currentPeriod(api: Api, minBadge: number, now: number): Promise<Period> {
  const patchStart = await optional(api.patchStart());
  const [first] = periods(minBadge, patchStart, now, BADGE_FALLBACK);
  if (!first) throw new Error("No period to ask for");
  return first;
}

export async function loadMeta(api: Api, request: { minBadge: number; now: number }): Promise<Meta> {
  const period = await currentPeriod(api, request.minBadge, request.now);
  const [, [heroes, against]] = await orShorter(period, (each) =>
    Promise.all([api.heroStats(each), api.counters(each)]),
  );
  return { heroes, against };
}

/** Most marked builds of the week, each with its author, and its own result when enough matches used it. */
export async function loadCommunity(
  api: Api,
  request: { heroId: number; minBadge: number; now: number },
): Promise<CommunityBuild[]> {
  const period = await currentPeriod(api, request.minBadge, request.now);
  const [builds, results] = await Promise.all([api.popularBuilds(request.heroId), optional(api.buildStats(period))]);
  const shown = builds.slice(0, COMMUNITY_BUILDS);
  const authors = await optional(api.profiles(shown.flatMap(({ authorId }) => authorId ?? [])));
  return shown.map((build) => {
    const known = build.authorId ? authors?.get(build.authorId) : undefined;
    const author = known ? { name: known.name, image: known.image } : null;
    const row = results?.find(({ buildId }) => buildId === build.buildId);
    if (!row) return { ...build, author, result: null };
    const { wins, matches, minBadge, since, until } = row;
    return { ...build, author, result: { wins, matches, minBadge, since, until } };
  });
}
