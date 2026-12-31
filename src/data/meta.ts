/** What the hero pages show besides the builds: numbers, matchups and the builds of the community. */
import {
  BADGE_FALLBACK,
  BADGE_ORACLE,
  BRAWL_DAYS,
  BROKER_DAYS,
  BROKER_MIN_HERO,
  COMMUNITY_BUILDS,
  DAY_S,
  MAX_PERIOD_DAYS,
  MIN_RISING_MATCHES,
  RISING_DAYS,
} from "../core/config.ts";
import { type Bought, risingBuilds, type Span, type Spans } from "../core/rising.ts";
import {
  brawlMarks,
  brawlOrder,
  brawlView,
  type BrokerMarks,
  brokerMarks,
  type BrokerView,
  brokerView,
  sumStats,
} from "../core/broker.ts";
import { abilityView, type BrawlView } from "../core/view.ts";
import { type TierList, tierList } from "../core/tiers.ts";
import type { Assets, CommunityBuild, Meta, Rise } from "../core/types.ts";
import type { Api, BuildCandidate } from "./api.ts";
import { daysBefore, lastDays, type Period, periods } from "./periods.ts";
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
  request: { heroId: number | null; minBadge: number; now: number; patch?: number | null; shown?: number },
): Promise<TierList | null> {
  const { minBadge, now, patch } = request;
  const patches = patch ? await api.patches() : [];
  const next = patches[patches.findIndex(({ start }) => start === patch) - 1]?.start;
  const period: Period =
    patch && next
      ? { minBadge, since: patch, until: next, variant: `patch-${patch}-${next}`, isOver: true }
      : await currentPeriod(api, minBadge, now);
  const [, [heroes, items, power]] = await orShorter(period, (each) =>
    Promise.all([api.heroStats(each), api.itemStats(each), api.itemPower(each)]),
  );
  return tierList(assets, { heroes, items, power }, request.heroId, request.shown);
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

/** All ranks: the API has no other numbers for Street Brawl. */
const brawlPeriod = (now: number): Period => {
  const since = Math.floor(now / DAY_S - BRAWL_DAYS) * DAY_S;
  return { minBadge: 0, since, until: now, variant: `brawl-${BRAWL_DAYS}d` };
};

/** The tier list of a hero in Street Brawl. */
export async function loadBrawl(
  api: Api,
  assets: Assets,
  { heroId, now }: { heroId: number; now: number },
): Promise<BrawlView | null> {
  const [stats, order] = await Promise.all([
    api.brawlStats(brawlPeriod(now)),
    loadBrawlOrder(api, assets, { heroId, now }).catch(() => []), // The items do not need it.
  ]);
  const view = brawlView(assets, stats, heroId);
  return view && { ...view, abilities: order.map((id) => abilityView(assets, heroId, id)) };
}
/** The ability points of a hero in Street Brawl. Empty with too few matches. */
export async function loadBrawlOrder(
  api: Api,
  assets: Assets,
  { heroId, now }: { heroId: number; now: number },
): Promise<number[]> {
  const hero = assets.heroes.find(({ id }) => id === heroId);
  return hero ? brawlOrder(hero, await api.brawlTree(brawlPeriod(now), heroId)) : [];
}
/** The same for every hero, as the mod reads it: the place of each ability instead of its ID. A hero that fails is left out. */
export async function loadBrawlSkills(api: Api, assets: Assets, now: number): Promise<Record<string, string>> {
  const orders = await Promise.all(
    assets.heroes.map(async ({ id, abilities }) => {
      const order = await loadBrawlOrder(api, assets, { heroId: id, now }).catch(() => []);
      return [String(id), order.map((ability) => abilities.indexOf(ability) + 1).join("")] as const;
    }),
  );
  return Object.fromEntries(orders.filter(([, order]) => order !== ""));
}
/** The heroes of Street Brawl with their grades. The items have a list for each hero. */
export async function loadBrawlTiers(api: Api, assets: Assets, now: number): Promise<TierList | null> {
  const heroes = await api.heroStats(brawlPeriod(now), false, true);
  return tierList(assets, { heroes, items: new Map(), power: new Map() }, null);
}
/** The same for every hero, as the mod writes it in the game. */
export async function loadBrawlMarks(api: Api, assets: Assets, now: number): Promise<BrokerMarks> {
  return brawlMarks(assets, await api.brawlStats(brawlPeriod(now)));
}

/**
 * What all heroes play in the month and in its last days, to find what took off. Always from Oracle up: in two days,
 * the ranks above have too few matches to show anything. The month does not start at a patch, because the first days
 * of one are when players try new builds. "withItems" adds what the players bought, for the marks on the bases.
 */
export async function loadSpans(api: Api, now: number, withItems = true): Promise<Spans<BuildCandidate>> {
  const [month] = periods(BADGE_ORACLE, null, now, []);
  if (!month) throw new Error("No period to ask for");
  const load = async (days: number, period: Period): Promise<Span<BuildCandidate>> => {
    const [builds, heroes] = await Promise.all([
      api.buildStats(period, false, MIN_RISING_MATCHES),
      api.heroStats(period),
    ]);
    return { days, builds, heroes };
  };
  const buy = async (period: Period): Promise<Bought> => {
    const [heroes, items] = await Promise.all([api.heroStats(period), api.itemStats(period)]);
    return { heroes, items };
  };
  const [days] = RISING_DAYS;
  const [bought, all, ...recent] = await Promise.all([
    withItems ? optional(Promise.all([buy(lastDays(month, days)), buy(daysBefore(month))])) : null,
    load(MAX_PERIOD_DAYS, month),
    ...RISING_DAYS.map((days) => optional(load(days, lastDays(month, days)))),
  ]);
  return {
    month: all,
    recent: recent.filter((span) => span !== null),
    bought: bought && { days, now: bought[0], before: bought[1] },
  };
}

/**
 * The published builds of the hero, each with its result and its author: the ones that took off in the last days, and
 * then the ones that most matches use at this rank. "bases" are the builds that already have a base of their own.
 */
export async function loadCommunity(
  api: Api,
  request: { heroId: number; minBadge: number; now: number; bases?: readonly number[] },
): Promise<CommunityBuild[]> {
  const { heroId, minBadge, now, bases = [] } = request;
  const period = await currentPeriod(api, minBadge, now);
  const [results, spans, popular] = await Promise.all([
    api.buildStats(period),
    optional(loadSpans(api, now, false)),
    optional(api.popularBuilds(heroId, true)),
  ]);
  const rising = spans ? risingBuilds(heroId, spans, new Set(bases)) : [];
  const isRising = new Set(rising.map(({ buildId }) => buildId));
  const common = results
    .filter((row) => row.heroId === heroId && !isRising.has(row.buildId))
    .sort((a, b) => b.matches - a.matches || a.buildId - b.buildId)
    .slice(0, COMMUNITY_BUILDS);
  const rows: (BuildCandidate & { rise?: Rise })[] = [...rising, ...common];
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
    const { wins, matches, since, until, rise } = row;
    return [
      {
        ...build,
        author: person ? { name: person.name, image: person.image } : null,
        result: { wins, matches, minBadge: row.minBadge, since, until },
        ...(rise ? { rise } : {}),
      },
    ];
  });
}
