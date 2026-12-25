import { expect, test } from "vitest";
import { brokerMarks, brokerView, sumStats } from "../src/core/broker.ts";
import { BROKER_MIN_PICKS, BROKER_MIN_TIER } from "../src/core/config.ts";
import type { Assets, Item, ItemStat } from "../src/core/types.ts";

const offer = (id: number, tier: number): Item => ({
  ...{ id, className: `offer_${id}`, name: `Offer ${id}`, tier, cost: 800 * 2 ** (tier - 1), slot: "spirit" },
  ...{ active: false, melee: false, counter: true, imbue: false, components: [], image: null },
});
const stat = (itemId: number, matches: number, wins: number): [number, ItemStat] => [
  itemId,
  { itemId, matches, wins, buyTime: 600 },
];
const assets: Assets = {
  ...{ ranks: [], heroes: [], abilities: [], items: [offer(99, 1)] },
  offers: [...Array.from({ length: 7 }, (_, index) => offer(index + 1, 1)), offer(20, 2), offer(21, 2)],
};
const scope = { minBadge: 0, since: 1_797_897_600, until: 1_798_070_400 };

test("each tier has its own share, and a few lucky wins do not lead the results", () => {
  const stats = new Map([
    ...[stat(1, 1000, 500), stat(2, 600, 360), stat(3, 400, 180), stat(4, BROKER_MIN_PICKS - 1, 19)],
    ...[stat(5, 50, 35), stat(6, 40, 20), stat(7, 30, 15), stat(20, 10, 5), stat(99, 5000, 2500)],
  ]);
  const view = brokerView(assets, stats, scope);
  expect(view?.tiers.map(({ tier }) => tier)).toEqual([1, 2]);
  const [first, second] = view?.tiers ?? [];
  expect(first?.offers.map(({ item }) => item.id)).toEqual([1, 2, 3, 5, 4, 6, 7]);
  expect(first?.matches).toBe(1000 + 600 + 400 + (BROKER_MIN_PICKS - 1) + 50 + 40 + 30);
  expect(first?.offers[0]?.share).toBeCloseTo(1000 / (first?.matches ?? 0));
  // Item 5 won 70% of 50, and item 2 won 60% of 600: the larger sample leads. Item 4 is too rare to compare.
  const best = first?.offers.filter(({ grade }) => grade).toSorted((x, y) => y.lift - x.lift);
  expect(best?.map(({ item }) => item.id).slice(0, 2)).toEqual([2, 5]);
  expect(best?.[0]?.grade).toBe("S");
  expect(first?.offers.find(({ item }) => item.id === 4)?.grade).toBeNull();
  expect(second?.offers.map(({ grade }) => grade)).toEqual([null]);
});

test("with few picks of one hero, an item starts from what it does for every hero", () => {
  const own = new Map([stat(1, 60, 30), stat(2, 60, 30), stat(3, 60, 30)]);
  const all = new Map([stat(1, 9000, 5400), stat(2, 9000, 4500), stat(3, 9000, 3600)]);
  const lifts = (view: ReturnType<typeof brokerView>) => view?.tiers[0]?.offers.map(({ lift }) => Math.sign(lift));
  expect(lifts(brokerView(assets, own, scope))).toEqual([0, 0, 0]);
  expect(lifts(brokerView(assets, own, scope, all))).toEqual([1, 0, -1]);
});

test("an item that one hero took a few times has a grade and a believable win rate, and popular items gain", () => {
  // The same results for all, and other shares.
  const own = new Map([stat(1, 900, 450), stat(2, 500, 250), stat(3, 400, 200), stat(4, 300, 150), stat(5, 4, 4)]);
  const all = new Map([1, 2, 3, 4, 5].map((id) => stat(id, 9000, 4500)));
  const offers = brokerView(assets, own, scope, all)?.tiers[0]?.offers;
  expect(offers?.at(-1)?.winRate).toBeCloseTo(0.51, 2);
  expect(offers?.map(({ grade }) => grade)).toEqual(["S", "B", "B", "B", "B"]);
});

test("there is no view without an event or without picks", () => {
  const { offers: _, ...quiet } = assets;
  expect(brokerView(quiet, new Map([stat(1, 10, 5)]), scope)).toBeNull();
  expect(brokerView(assets, new Map(), scope)).toBeNull();
});

test("the labels in the game take each tier from the first rank with enough picks, and two items are no comparison", () => {
  const heroes = { ...assets, heroes: [{ id: 13 }, { id: 14 }] as Assets["heroes"] };
  const high = new Map([[13, new Map([stat(1, BROKER_MIN_TIER, 200), stat(20, 5, 5)])]]);
  const low = new Map([[13, new Map([stat(1, 9000, 1), stat(20, 40, 30), stat(21, 760, 380)])]]);
  expect(brokerMarks(heroes, [high, low])).toEqual({ 13: { 1: ["", 100, 50], 20: ["", 5, null], 21: ["", 95, 50] } });
});

test("all heroes together are the sum of each one", () => {
  const sum = sumStats([new Map([stat(1, 10, 5)]), new Map([stat(1, 30, 10), stat(2, 4, 1)])]);
  expect([sum.get(1)?.matches, sum.get(1)?.wins, sum.get(2)?.matches]).toEqual([40, 15, 4]);
});
