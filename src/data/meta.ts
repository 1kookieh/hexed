/** What the hero pages show besides the builds: numbers, matchups and the builds of the community. */
import { BADGE_FALLBACK, BROKER_DAYS, BROKER_MIN_HERO, COMMUNITY_BUILDS, DAY_S } from "../core/config.ts";
import { type BrokerMarks, brokerMarks, type BrokerView, brokerView, sumStats } from "../core/broker.ts";
import { type TierList, tierList } from "../core/tiers.ts";
import type { Assets, CommunityBuild, Meta } from "../core/types.ts";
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

/** Grades of the heroes, and of the items for one hero or for all of them. The daily run left these answers in the cache. */
export async function loadTiers(
  api: Api,
  assets: Assets,
  request: { heroId: number | null; minBadge: number; now: number; patch?: number | null },
): Promise<TierList | null> {
  const { minBadge, now, patch } = request;
  const patches = patch ? await api.patches() : [];
  const next = patches[patches.indexOf(patch ?? 0) - 1];
  const period: Period =
    patch && next
      ? { minBadge, since: patch, until: next, variant: `patch-${patch}-${next}`, isOver: true }
      : await currentPeriod(api, minBadge, now);
  const [, [heroes, items, power]] = await orShorter(period, (each) =>
    Promise.all([api.heroStats(each), api.itemStats(each), api.itemPower(each)]),
  );
  return tierList(assets, { heroes, items, power }, request.heroId);
}

const brokerPeriod = (minBadge: number, now: number): Period => {
  const since = Math.floor(now / DAY_S - BROKER_DAYS) * DAY_S;
  return { minBadge, since, until: now, variant: `broker-${BROKER_DAYS}d` };
};

/** What the mod writes in the game. A lower rank is only asked for when the wanted one has too few picks. */
export async function loadMarks(
  api: Api,
  assets: Assets,
  { minBadge, now }: { minBadge: number; now: number },
): Promise<BrokerMarks | null> {
  if (!assets.offers?.length) return null;
  const ranks = [(await api.brokerStats(brokerPeriod(minBadge, now))).heroes];
  const lower = BADGE_FALLBACK.find((badge) => badge < minBadge);
  const isThin = assets.heroes.some(({ id }) => {
    const picks = [...(ranks[0]?.get(id)?.values() ?? [])].reduce((sum, { matches }) => sum + matches, 0);
    return picks < BROKER_MIN_HERO;
  });
  if (lower !== undefined && isThin) ranks.push((await api.brokerStats(brokerPeriod(lower, now))).heroes);
  const marks = brokerMarks(assets, ranks);
  return Object.keys(marks).length > 0 ? marks : null;
}

/** What players of this rank take from the Broker, with one hero or with any. Null without an event. */
export async function loadBroker(
  api: Api,
  assets: Assets,
  request: { heroId: number | null; minBadge: number; now: number },
): Promise<BrokerView | null> {
  if (!assets.offers?.length) return null;
  const { heroId, minBadge, now } = request;
  const { heroes, scope } = await api.brokerStats(brokerPeriod(minBadge, now));
  const all = sumStats(heroes.values());
  return heroId === null
    ? brokerView(assets, all, scope)
    : brokerView(assets, heroes.get(heroId) ?? new Map(), scope, all);
}

/** The published builds that most matches of the hero use at this rank, each with its result and its author. */
export async function loadCommunity(
  api: Api,
  request: { heroId: number; minBadge: number; now: number },
): Promise<CommunityBuild[]> {
  const period = await currentPeriod(api, request.minBadge, request.now);
  const [results, popular] = await Promise.all([
    api.buildStats(period),
    optional(api.popularBuilds(request.heroId, true)),
  ]);
  const rows = results
    .filter(({ heroId }) => heroId === request.heroId)
    .sort((a, b) => b.matches - a.matches || a.buildId - b.buildId)
    .slice(0, COMMUNITY_BUILDS);
  // Most of them come in one call. An author can also have deleted the build since.
  const known = new Map(popular?.map((build) => [build.buildId, build]));
  const found = await Promise.all(
    rows.map(async (row) => ({
      row,
      build: known.get(row.buildId) ?? (await optional(api.publishedBuild(row.buildId, true))),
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
