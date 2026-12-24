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

/** The published builds that most matches of the hero use at this rank, each with its result and its author. */
export async function loadCommunity(
  api: Api,
  request: { heroId: number; minBadge: number; now: number },
): Promise<CommunityBuild[]> {
  const period = await currentPeriod(api, request.minBadge, request.now);
  const [results, popular] = await Promise.all([api.buildStats(period), optional(api.popularBuilds(request.heroId))]);
  const rows = results
    .filter(({ heroId }) => heroId === request.heroId)
    .sort((a, b) => b.matches - a.matches || a.buildId - b.buildId)
    .slice(0, COMMUNITY_BUILDS);
  // Most of them come in one call. An author can also have deleted the build since.
  const known = new Map(popular?.map((build) => [build.buildId, build]));
  const found = await Promise.all(
    rows.map(async (row) => ({
      row,
      build: known.get(row.buildId) ?? (await optional(api.publishedBuild(row.buildId))),
    })),
  );
  const authors = await optional(api.profiles(found.flatMap(({ build }) => build?.authorId ?? [])));
  return found.flatMap(({ build, row }) => {
    if (!build) return [];
    const person = build.authorId ? authors?.get(build.authorId) : undefined;
    const { wins, matches, minBadge, since, until } = row;
    return [
      {
        ...build,
        author: person ? { name: person.name, image: person.image } : null,
        result: { wins, matches, minBadge, since, until },
      },
    ];
  });
}
