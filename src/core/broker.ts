/**
 * What players take from the Broker. During an event he offers three random items of a tier, four times in a match,
 * and the player takes one. The API only knows what was taken, so an item competes with the others of its tier.
 */
import {
  BRAWL_COMMON_SHARE,
  BRAWL_PICK_WORTH,
  BROKER_MIN_PICKS,
  BROKER_MIN_TIER,
  BROKER_PICK_WORTH,
  BROKER_STRENGTH,
  MIN_GRADED_GROUP,
  S_MIN_PICK,
} from "./config.ts";
import { type Grade, gradesOf, rateError } from "./tiers.ts";
import type { Assets, Item, ItemStat, Scope } from "./types.ts";
import { period } from "./present.ts";
import type { ItemView } from "./view.ts";

type Stats = ReadonlyMap<number, ItemStat>;

export interface OfferView {
  item: ItemView;
  matches: number;
  /** Part of all the picks of this tier. */
  share: number;
  /** The one of the tier plus "lift", so a few lucky picks of one hero do not read as a great item. */
  winRate: number;
  /** Win rate against the other picks of this tier, pulled towards zero when the sample is small. */
  lift: number;
  /** Null with too few picks. */
  grade: Grade | null;
}

export interface BrokerView {
  /** The days of the numbers. Their rank is the one that was asked for. */
  scope: string;
  /** All the items that somebody took, the most picked first. */
  tiers: { tier: number; matches: number; offers: OfferView[] }[];
}

/** What the grades make of the picks. */
interface Weights {
  /** See BROKER_PICK_WORTH. */
  pickWorth: number;
  /** Share of the picks that an S needs, in a tier with this many items. */
  commonShare(items: number): number;
}
const BROKER: Weights = { pickWorth: BROKER_PICK_WORTH, commonShare: () => S_MIN_PICK.offer };
const BRAWL: Weights = { pickWorth: BRAWL_PICK_WORTH, commonShare: (items) => BRAWL_COMMON_SHARE / items };

/** Everything taken by every hero together. */
export function sumStats(heroes: Iterable<Stats>): Map<number, ItemStat> {
  const total = new Map<number, ItemStat>();
  for (const stats of heroes)
    for (const [id, stat] of stats) {
      const sum = total.get(id);
      total.set(id, sum ? { ...sum, wins: sum.wins + stat.wins, matches: sum.matches + stat.matches } : { ...stat });
    }
  return total;
}

/** Win rate of each item minus the one of all the picks of its tier. */
function liftsOf(assets: Assets, stats: Stats): Map<number, number> {
  const totals = new Map<number, { wins: number; matches: number }>();
  const rows = (assets.offers ?? []).flatMap(({ id, tier }) => {
    const stat = stats.get(id);
    return stat && stat.matches > 0 ? [{ id, tier, stat }] : [];
  });
  for (const { tier, stat } of rows) {
    const { wins, matches } = totals.get(tier) ?? { wins: 0, matches: 0 };
    totals.set(tier, { wins: wins + stat.wins, matches: matches + stat.matches });
  }
  return new Map(
    rows.map(({ id, tier, stat }) => {
      const total = totals.get(tier) ?? stat;
      return [id, stat.wins / stat.matches - total.wins / total.matches];
    }),
  );
}

/**
 * Null when there is no event, or when nobody of this rank took anything yet. "all" are the picks of every hero: one
 * hero has few of each item, so its results start from what the item does for everybody.
 */
export function brokerView(
  assets: Assets,
  stats: Stats,
  scope: Scope,
  all?: Stats,
  { pickWorth, commonShare } = BROKER,
): BrokerView | null {
  const [lifts, usual] = [liftsOf(assets, stats), liftsOf(assets, all ?? new Map())];
  const taken = (assets.offers ?? []).flatMap((item) => {
    const stat = stats.get(item.id);
    return stat && stat.matches > 0 ? [{ item, stat }] : [];
  });
  const tiers = [...new Set(taken.map(({ item }) => item.tier))]
    .sort((a, b) => a - b)
    .map((tier) => {
      const rows = taken.filter(({ item }) => item.tier === tier);
      const matches = rows.reduce((sum, { stat }) => sum + stat.matches, 0);
      const usualRate = rows.reduce((sum, { stat }) => sum + stat.wins, 0) / matches;
      const offers = rows.map(({ item, stat }): OfferView => {
        const { id, name, slot, image, cost } = item;
        const lift =
          (stat.matches * (lifts.get(id) ?? 0) + BROKER_STRENGTH * (usual.get(id) ?? 0)) /
          (stat.matches + BROKER_STRENGTH);
        return {
          item: { id, name, tier, slot, image, price: cost, note: "" },
          matches: stat.matches,
          share: stat.matches / matches,
          winRate: Math.min(1, Math.max(0, usualRate + lift)),
          lift,
          grade: null,
        };
      });
      const known = offers.filter(({ item, matches: picks }) => {
        return (all?.get(item.id)?.matches ?? picks) >= BROKER_MIN_PICKS;
      });
      const grades = gradesOf(
        known.map(({ lift, winRate, share, matches: picks }) => ({
          // What players take over the usual share counts too: they know the item better than its results tell.
          effect: lift + pickWorth * (share * offers.length - 1),
          error: rateError(winRate, picks + BROKER_STRENGTH),
          isCommon: share >= commonShare(offers.length),
        })),
      );
      if (known.length >= MIN_GRADED_GROUP) known.forEach((offer, index) => (offer.grade = grades[index] ?? null));
      return { tier, matches, offers: offers.sort((a, b) => b.matches - a.matches || a.item.id - b.item.id) };
    });
  return tiers.length > 0 ? { scope: period(scope), tiers } : null;
}

/** What the mod writes on one card: the grade, and the percent of picks and of wins. Wins need enough picks. */
export type BrokerMark = [grade: Grade | "", share: number, won: number | null];
/** Hero, then item. */
export type BrokerMarks = Record<string, Record<string, BrokerMark>>;

/** "ranks" goes from the wanted rank down. A hero takes each tier from the first rank with enough picks. */
export function brokerMarks(
  assets: Assets,
  ranks: readonly ReadonlyMap<number, Stats>[],
  weights = BROKER,
): BrokerMarks {
  const marks: BrokerMarks = {};
  const scope: Scope = { minBadge: 0, since: 0, until: 0 };
  const totals = ranks.map((rank) => sumStats(rank.values()));
  for (const { id } of assets.heroes) {
    const own: BrokerMarks[string] = {};
    const done = new Set<number>();
    for (const [index, rank] of ranks.entries())
      for (const { tier, matches, offers } of brokerView(
        assets,
        rank.get(id) ?? new Map(),
        scope,
        totals[index],
        weights,
      )?.tiers ?? []) {
        if (done.has(tier) || matches < BROKER_MIN_TIER) continue;
        done.add(tier);
        for (const { item, grade, share, winRate } of offers) {
          const isKnown = (totals[index]?.get(item.id)?.matches ?? 0) >= BROKER_MIN_PICKS;
          own[item.id] = [grade ?? "", Math.round(share * 100), isKnown ? Math.round(winRate * 100) : null];
        }
      }
    if (done.size > 0) marks[id] = own;
  }
  return marks;
}

/** Everything that a draft of Street Brawl can offer: the items of the shop and the legendaries, as tier 5. */
export const brawlItems = ({ items, legendaries = [] }: Assets): Item[] => [...items, ...legendaries];
const inBrawl = (assets: Assets): Assets => ({ ...assets, offers: brawlItems(assets) });

/** The items of Street Brawl for a hero. The draft works like the Broker: a few random items, and the player keeps one. */
export const brawlView = (
  assets: Assets,
  heroes: ReadonlyMap<number, Stats>,
  heroId: number,
  scope: Scope,
): BrokerView | null =>
  brokerView(inBrawl(assets), heroes.get(heroId) ?? new Map(), scope, sumStats(heroes.values()), BRAWL);

export const brawlMarks = (assets: Assets, heroes: ReadonlyMap<number, Stats>): BrokerMarks =>
  brokerMarks(inBrawl(assets), [heroes], BRAWL);

/** The Broker and Street Brawl never offer the same item. */
export function joinMarks(...all: readonly (BrokerMarks | null)[]): BrokerMarks | null {
  const joined: BrokerMarks = {};
  for (const [hero, own] of all.flatMap((marks) => Object.entries(marks ?? {})))
    joined[hero] = { ...joined[hero], ...own };
  return Object.keys(joined).length > 0 ? joined : null;
}
