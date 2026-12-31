/**
 * What players take from the Broker. During an event he offers three random items of a tier, four times in a match,
 * and the player takes one. The API only knows what was taken, so an item competes with the others of its tier.
 */
import {
  BRAWL_COMMON_SHARE,
  BRAWL_PICK_WORTH,
  BRAWL_STEP_MATCHES,
  BRAWL_STEP_SHARE,
  BROKER_MIN_PICKS,
  BROKER_MIN_TIER,
  BROKER_PICK_WORTH,
  BROKER_STRENGTH,
  MIN_GRADED_GROUP,
  S_MIN_PICK,
} from "./config.ts";
import { type Grade, gradesOf, rateError } from "./tiers.ts";
import type { AbilityNode, Assets, Hero, Item, ItemStat, Scope } from "./types.ts";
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

type Heroes = ReadonlyMap<number, Stats>;
/** What was taken in Street Brawl. An enhanced item is stronger, so it only competes with other enhanced ones. */
export interface BrawlPicks {
  heroes: Heroes;
  enhanced: Heroes;
}
export interface BrawlStats extends BrawlPicks {
  scope: Scope;
}

/** "all" has the enhanced picks too. The two answers can be some minutes apart, so a difference is never below zero. */
export function splitEnhanced(all: Heroes, enhanced: Heroes): BrawlPicks {
  const without = (own: Stats, hero: number): Stats =>
    new Map(
      [...own].map(([id, stat]) => {
        const { wins = 0, matches = 0 } = enhanced.get(hero)?.get(id) ?? {};
        const left = Math.max(0, stat.matches - matches);
        return [id, { ...stat, matches: left, wins: Math.min(left, Math.max(0, stat.wins - wins)) }];
      }),
    );
  return { heroes: new Map([...all].map(([hero, own]) => [hero, without(own, hero)])), enhanced };
}

/** The items of Street Brawl for a hero. The draft works like the Broker: a few random items, and the player keeps one. */
export function brawlView(assets: Assets, { heroes, enhanced, scope }: BrawlStats, heroId: number): BrawlTiers | null {
  const of = (picks: Heroes): BrokerView | null =>
    brokerView(inBrawl(assets), picks.get(heroId) ?? new Map(), scope, sumStats(picks.values()), BRAWL);
  const normal = of(heroes);
  return normal && { ...normal, enhanced: of(enhanced)?.tiers ?? [] };
}
export interface BrawlTiers extends BrokerView {
  enhanced: BrokerView["tiers"];
}

/** An enhanced item has its mark under the ID of the item with this at the end. The mod reads it. */
export const ENHANCED = "+";
export function brawlMarks(assets: Assets, { heroes, enhanced }: BrawlPicks): BrokerMarks {
  const strong = Object.entries(brokerMarks(inBrawl(assets), [enhanced], BRAWL)).map(([hero, own]) => [
    hero,
    Object.fromEntries(Object.entries(own).map(([id, mark]) => [`${id}${ENHANCED}`, mark])),
  ]);
  return joinMarks(brokerMarks(inBrawl(assets), [heroes], BRAWL), Object.fromEntries(strong) as BrokerMarks) ?? {};
}

/** The Broker and Street Brawl never offer the same item. */
export function joinMarks(...all: readonly (BrokerMarks | null)[]): BrokerMarks | null {
  const joined: BrokerMarks = {};
  for (const [hero, own] of all.flatMap((marks) => Object.entries(marks ?? {})))
    joined[hero] = { ...joined[hero], ...own };
  return Object.keys(joined).length > 0 ? joined : null;
}

/**
 * The ability order of Street Brawl: after the steps taken so far, the common next one with the best results. All the
 * abilities are open from the start there, so it only has upgrades: 12 of them, three for each ability. It ends where
 * the matches end, so nothing in it is a guess.
 */
export function brawlOrder(hero: Pick<Hero, "abilities">, tree: readonly AbilityNode[]): number[] {
  const order: number[] = [];
  for (;;) {
    const next = tree.filter(
      ({ abilities, matches }) =>
        matches >= BRAWL_STEP_MATCHES &&
        abilities.length === order.length + 1 &&
        hero.abilities.includes(abilities[order.length] as number) &&
        order.every((id, step) => abilities[step] === id),
    );
    const most = Math.max(...next.map(({ matches }) => matches));
    const worth = ({ wins, matches }: AbilityNode): number => wins / matches - rateError(wins / matches, matches);
    const best = next
      .filter(({ matches }) => matches >= most * BRAWL_STEP_SHARE)
      .sort((a, b) => worth(b) - worth(a))[0];
    if (!best) return order;
    order.push(best.abilities[order.length] as number);
  }
}
