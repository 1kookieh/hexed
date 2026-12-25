import { expect, test } from "vitest";
import { MIN_GRADED_PICKS } from "../src/core/config.ts";
import { gradesOf, tierList } from "../src/core/tiers.ts";
import type { Assets, HeroNumbers, Item } from "../src/core/types.ts";

const item = (id: number, cost: number): Item => ({
  ...{
    id,
    className: `item_${id}`,
    name: `Item ${id}`,
    tier: 1,
    cost,
    slot: "weapon",
    active: false,
    melee: false,
    counter: true,
  },
  ...{ imbue: false, components: [], image: null },
});
const numbers = (wins: number, matches: number): HeroNumbers => ({
  ...{ wins, matches, minBadge: 81, since: 0, until: 1, pick: 0.2 },
  perMatch: { kills: 0, deaths: 0, assists: 0, souls: 0, damage: 0, objectives: 0, lastHits: 0 },
});
const power = (value: number, purchases: number) => ({ value, low: value, high: value, purchases });
const stat = (itemId: number, matches: number) => ({ itemId, matches, wins: matches / 2, buyTime: 60 });

const sure = (effect: number) => ({ effect, error: 0, isCommon: true });

test("grades go from the best to the worst, and equal results are all in the middle", () => {
  expect(gradesOf([3, 1, 0, 0, -1, -2, -5].map(sure))).toEqual(["S", "A", "B", "B", "C", "D", "F"]);
  expect(gradesOf([0.5, 0.5].map(sure))).toEqual(["B", "B"]);
  expect(gradesOf([sure(3)])).toEqual(["B"]);
  expect(gradesOf([])).toEqual([]);
});

test("doubt pulls to the middle, a rare one does not reach S, and an extreme one does not move the others", () => {
  const rest = [6, 5, 4, 2].map(sure);
  expect(gradesOf([{ effect: 8, error: 9, isCommon: true }, ...rest])[0]).toBe("B");
  expect(gradesOf([{ effect: 8, error: 0, isCommon: false }, ...rest])[0]).toBe("A");
  expect(gradesOf([...[8, 6, 5, 4].map(sure), sure(-900)])).toEqual(["S", "A", "B", "C", "F"]);
});

test("a hero with few matches gets no grade, and items only compete with the same price", () => {
  const assets: Assets = {
    ranks: [],
    heroes: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] as Assets["heroes"],
    abilities: [],
    items: [
      ...[item(10, 800), item(11, 800), item(15, 800), item(12, 1600), item(13, 1600), item(14, 1600), item(16, 1600)],
      ...[item(17, 3200), item(18, 3200)],
    ],
  };
  const heroes = new Map([
    [1, numbers(5500, 10_000)],
    [2, numbers(9, 10)],
    [3, numbers(4500, 10_000)],
    [4, numbers(5000, 10_000)],
  ]);
  const items = new Map([
    [1, new Map([10, 11, 12, 13, 14, 15, 16, 17, 18].map((id) => [id, stat(id, 5000)]))],
    [3, new Map([[10, stat(10, 1000)]])],
  ]);
  const effects = new Map([
    [
      1,
      new Map([
        [10, power(0.05, 4000)],
        [11, power(-0.01, 4000)],
        [12, power(-0.1, 4000)],
        [13, power(-0.3, 4000)],
        [14, power(0.9, MIN_GRADED_PICKS - 1)],
        [15, power(0, 4000)],
        [16, power(-0.25, 4000)],
        [17, power(0.5, 4000)],
        [18, power(0.1, 4000)],
      ]),
    ],
  ]);
  const all = tierList(assets, { heroes, items, power: effects }, null);
  expect(all?.heroes.map(({ heroId }) => heroId)).toEqual([1, 4, 3]);
  expect(all?.items.map(({ price, rows }) => [price, rows.map((row) => row.item.id)])).toEqual([
    [800, [10, 15, 11]],
    [1600, [12, 16, 13]],
  ]);
  // The best of a bad price still costs matches, so it is not S. Two items of one price are no comparison.
  expect([all?.items[0]?.rows[0]?.grade, all?.items[1]?.rows[0]?.grade]).toEqual(["S", "A"]);
  expect(all?.items[0]?.rows[0]?.pick).toBeCloseTo(6000 / 30_010);
  expect(tierList(assets, { heroes, items, power: effects }, 1)?.items[0]?.rows[0]?.pick).toBeCloseTo(0.5);
  expect(tierList(assets, { heroes: new Map(), items, power: effects }, null)).toBeNull();
});
