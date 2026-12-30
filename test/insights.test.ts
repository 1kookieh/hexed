import { expect, test } from "vitest";
import { HERO_MEASURES, type HeroNumbers, type Item, type Assets } from "../src/core/types.ts";
import { type PooledItem, type Pool } from "../src/core/pool.ts";
import { insightsOf } from "../src/core/insights.ts";
import { rankHeroes, rankItems } from "../src/core/rank.ts";
import type { BaseBuild, Meta } from "../src/core/types.ts";

const item = (id: number, name: string): Item => ({
  id,
  className: name,
  name,
  tier: 2,
  cost: 500,
  slot: "weapon",
  active: false,
  melee: false,
  counter: true,
  imbue: false,
  components: [],
  image: null,
});
const assets: Assets = {
  ranks: [{ tier: 8, name: "Oracle" }],
  heroes: [],
  items: [item(1, "Alpha"), item(2, "Beta"), item(3, "Gamma")],
  abilities: [],
};
const pooled = (bought: number, expected: number): PooledItem => ({ bought, expected, matches: 200_000 });
const pool = (entries: [number, [number, PooledItem][]][]): Pool =>
  new Map(entries.map(([enemy, items]) => [enemy, new Map(items)]));
const numbers = (wins: number, matches: number): HeroNumbers => ({
  wins,
  matches,
  minBadge: 81,
  since: 0,
  until: 1,
  pick: 0.1,
  perMatch: Object.fromEntries(HERO_MEASURES.map((measure) => [measure, 0])) as HeroNumbers["perMatch"],
});
const ids = (rows: { row: { item: { id: number } } }[]): number[] => rows.map(({ row }) => row.item.id);

test("an item that everybody buys more against an enemy ranks first against that enemy", () => {
  const data = pool([
    [
      2,
      [
        [1, pooled(18_000, 10_000)],
        [2, pooled(13_000, 10_000)],
        [3, pooled(8500, 10_000)],
      ],
    ],
    [3, [[3, pooled(30_000, 10_000)]]],
  ]);
  const insights = insightsOf(assets, { meta: null, bases: [], pool: data });
  expect(ids(rankItems(insights, [2]))).toEqual([1, 2]);
  expect(ids(rankItems(insights, [3]))).toEqual([3]);
  // The numbers of an item that answers nobody stay for its own page, and it is no advice against a team.
  const farm = { ...insights, items: insights.items.map((row) => ({ ...row, counter: row.item.id !== 1 })) };
  expect(ids(rankItems(farm, [2]))).toEqual([2]);
  expect(rankItems(insights, [2])[0]?.row.against.map(({ heroId }) => heroId)).toEqual([2]);
});

test("without data no number is shown, and an item that nobody buys more is not ranked", () => {
  const none = insightsOf(assets, { meta: null, bases: [], pool: undefined });
  expect(none.items.every(({ against }) => against.length === 0)).toBe(true);
  expect(rankItems(none, [2])).toEqual([]);
  const empty = insightsOf(assets, { meta: null, bases: [], pool: pool([[2, [[1, pooled(0, 10_000)]]]]) });
  expect(empty.items.find(({ item }) => item.id === 1)?.against).toEqual([]);
  expect(rankItems(empty, [2])).toEqual([]);
  const even = insightsOf(assets, { meta: null, bases: [], pool: pool([[2, [[1, pooled(10_000, 10_000)]]]]) });
  expect(rankItems(even, [2])).toEqual([]);
});

test("a hero wins more than usual against the team, and a small sample counts less", () => {
  const meta: Meta = {
    heroes: new Map([
      [2, numbers(5000, 10_000)],
      [5, numbers(5000, 10_000)],
      [6, numbers(5000, 10_000)],
    ]),
    against: new Map([
      [2, new Map([[5, { wins: 5000, matches: 10_000 }]])],
      [
        5,
        new Map([
          [2, { wins: 1400, matches: 2000 }],
          [9, { wins: 900, matches: 1000 }],
        ]),
      ],
      [6, new Map([[2, { wins: 140, matches: 200 }]])],
    ]),
  };
  const insights = insightsOf(assets, { meta, bases: [], pool: undefined });
  const ranked = rankHeroes(insights, [2]);
  expect(ranked.map(({ heroId, matches }) => [heroId, matches])).toEqual([
    [5, 2000],
    [6, 200],
  ]);
  expect(ranked[0]?.change).toBeCloseTo(0.16);
  expect(ranked[1]?.change).toBeCloseTo(0.2 * (200 / 700));
  expect(rankHeroes(insights, [7])).toEqual([]);
  expect(rankHeroes(insights, [])).toEqual([]);
});

test("the order of the enemies and of the data does not change the ranking", () => {
  const entries: [number, [number, PooledItem][]][] = [
    [
      2,
      [
        [1, pooled(18_000, 10_000)],
        [2, pooled(13_000, 10_000)],
      ],
    ],
    [
      3,
      [
        [2, pooled(20_000, 10_000)],
        [3, pooled(12_000, 10_000)],
      ],
    ],
  ];
  const meta: Meta = {
    heroes: new Map([
      [5, numbers(5000, 10_000)],
      [6, numbers(4000, 10_000)],
    ]),
    against: new Map([
      [
        5,
        new Map([
          [2, { wins: 1400, matches: 2000 }],
          [3, { wins: 900, matches: 1000 }],
        ]),
      ],
      [
        6,
        new Map([
          [2, { wins: 1100, matches: 1000 }],
          [3, { wins: 300, matches: 500 }],
        ]),
      ],
    ]),
  };
  const forward = insightsOf(assets, { meta, bases: [], pool: pool(entries) });
  const backward = insightsOf(assets, { meta, bases: [], pool: pool([...entries].reverse()) });
  const ranking = (rows: ReturnType<typeof rankItems>) =>
    rows.map(({ row, score }) => [row.item.id, score, [...row.against].sort((x, y) => x.heroId - y.heroId)]);
  expect(ranking(rankItems(backward, [3, 2]))).toEqual(ranking(rankItems(forward, [2, 3])));
  expect(ranking(rankItems(forward, [3, 2]))).toEqual(ranking(rankItems(forward, [2, 3])));
  expect(rankHeroes(backward, [3, 2])).toEqual(rankHeroes(forward, [2, 3]));
});

test("two bases of one style show once under an item, with the place in the main one", () => {
  const base = (focus: number, step: "early" | "late"): BaseBuild => ({
    ...{ heroId: 7, style: { key: "gun", name: "Gun" }, focus, source: { kind: "computed" } },
    path: { early: [], mid: [], late: [], hyper: [], [step]: [{ itemId: 1 }] },
    options: { early: [], mid: [], late: [] },
    ...{ situational: [], sell: [], abilityOrder: [], core: [], cleanup: [], missing: [] },
    sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
  });
  const bases = [{ heroId: 7, build: base(101, "late"), others: [base(102, "early")] }];
  const { items } = insightsOf(assets, { meta: null, bases, pool: undefined });
  expect(items.find((row) => row.item.id === 1)?.usedBy).toEqual([{ heroId: 7, style: "Gun", step: "late" }]);
});
