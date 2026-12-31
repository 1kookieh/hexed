import { expect, test } from "vitest";
import { brawlOrder, brawlMarks, brawlView, joinMarks, splitEnhanced } from "../src/core/broker.ts";
import type { Assets, Hero, Item, ItemStat } from "../src/core/types.ts";
import { createApi } from "../src/data/api.ts";
import type { Client } from "../src/data/client.ts";
import { loadBrawl, loadBrawlTiers } from "../src/data/meta.ts";
import { toAssets } from "../src/data/assets.ts";
import type { RawItem } from "../src/data/schemas.ts";

const item = (id: number, tier: number): Item => ({
  ...{ id, className: `upgrade_${id}`, name: `Item ${id}`, tier, cost: tier === 5 ? 0 : 800, slot: "spirit" },
  ...{ active: false, melee: false, counter: false, imbue: false, components: [], image: null },
});
const stat = (itemId: number, matches: number, rate: number): [number, ItemStat] => [
  itemId,
  { itemId, matches, wins: Math.round(matches * rate), buyTime: 0 },
];
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const assets: Assets = {
  ...{ ranks: [], abilities: [], heroes: [{ id: 13 } as Hero, { id: 14 } as Hero] },
  items: range(1, 40).map((id) => item(id, 1)),
  legendaries: range(100, 104).map((id) => item(id, 5)),
};
const scope = { minBadge: 0, since: 1_797_897_600, until: 1_798_070_400 };
/** Item 1 wins, item 2 loses and everybody takes it, item 3 wins and is almost never taken. */
const heroes = new Map([
  [
    13,
    new Map([
      ...[stat(1, 5000, 0.56), stat(2, 20_000, 0.46), stat(3, 400, 0.6)],
      ...range(4, 40).map((id) => stat(id, 4000, 0.5 + (id % 5) / 500)),
      ...range(100, 104).map((id) => stat(id, 900, 0.45 + (id - 100) / 40)),
    ]),
  ],
]);

const picks = { heroes, enhanced: new Map(), scope };

test("the tier list of Street Brawl grades by results, with the legendaries as a tier of their own", () => {
  const view = brawlView(assets, picks, 13);
  expect(view?.tiers.map(({ tier, offers }) => [tier, offers.length])).toEqual([
    [1, 40],
    [5, 5],
  ]);
  const grade = (id: number) =>
    view?.tiers.flatMap(({ offers }) => offers).find((offer) => offer.item.id === id)?.grade;
  // Popular and losing is not good, and an S needs half of the usual picks.
  expect([grade(1), grade(2), grade(3)]).toEqual(["S", "F", "A"]);
  expect(view?.scope).toMatch(/\d/);
  expect(brawlView(assets, picks, 14)).toBeNull();
});

test("the labels have every tier of a hero, and join the ones of the Broker", () => {
  const marks = brawlMarks(assets, picks);
  expect(Object.keys(marks)).toEqual(["13"]);
  expect(Object.keys(marks[13] ?? {})).toHaveLength(45);
  expect(marks[13]?.[1]).toEqual(["S", 3, 56]);
  expect(joinMarks(marks, null, { 13: { 900: ["A", 1, 50] }, 14: { 900: ["B", 1, 50] } })).toEqual({
    13: { ...marks[13], 900: ["A", 1, 50] },
    14: { 900: ["B", 1, 50] },
  });
  expect(joinMarks({}, null)).toBeNull();
});

test("an enhanced item is graded only against enhanced ones, and leaves the numbers of the normal one", () => {
  // Item 2 is the worst of the normal ones and the best of the enhanced ones.
  const enhanced = new Map([
    [
      13,
      new Map([
        stat(1, 1000, 0.45),
        stat(2, 8000, 0.6),
        ...range(3, 40).map((id) => stat(id, 300, 0.5 + (id % 5) / 50)),
      ]),
    ],
  ]);
  const split = splitEnhanced(heroes, enhanced);
  expect(split.heroes.get(13)?.get(2)).toMatchObject({ matches: 12_000, wins: 20_000 * 0.46 - 4800 });
  // The second answer can be newer than the first.
  const late = splitEnhanced(new Map([[13, new Map([stat(1, 10, 0.5)])]]), enhanced);
  expect(late.heroes.get(13)?.get(1)).toMatchObject({ matches: 0, wins: 0 });
  const view = brawlView(assets, { ...split, scope }, 13);
  const grade = (tiers = view?.tiers) => tiers?.[0]?.offers.find(({ item: { id } }) => id === 2)?.grade;
  expect([grade(), grade(view?.enhanced)]).toEqual(["F", "S"]);
  const marks = brawlMarks(assets, split);
  expect([marks[13]?.[2]?.[0], marks[13]?.["2+"]?.[0]]).toEqual(["F", "S"]);
});

test("the ability order takes the common step with the best results, and ends where the matches end", () => {
  const node = (abilities: number[], matches: number, rate: number) => ({ abilities, matches, wins: matches * rate });
  const tree = [
    node([4], 75_000, 0.504),
    node([3], 73_800, 0.554),
    // Few take it, so the result is of who takes it.
    node([2], 1100, 0.7),
    node([3, 3], 900, 0.5),
    node([3, 1], 400, 0.52),
    // An ability of nobody, a step of another path, and too few matches.
    node([3, 3, 99], 800, 0.9),
    node([4, 3, 1], 800, 0.9),
    node([3, 3, 1], 150, 0.9),
  ];
  expect(brawlOrder({ abilities: [1, 2, 3, 4] }, tree)).toEqual([3, 3]);
  expect(brawlOrder({ abilities: [1, 2, 3, 4] }, [])).toEqual([]);
});

test("the question about Street Brawl has no rank, which the API refuses", async () => {
  const asked: Record<string, unknown>[] = [];
  const client = {
    get(request: { params: Record<string, unknown> }) {
      asked.push(request.params);
      const { min_unix_timestamp } = request.params;
      return Promise.resolve({ data: [], at: 1_798_070_400_000, stale: false, sent: { min_unix_timestamp } });
    },
  } as unknown as Client;
  expect(await loadBrawl(createApi(client), assets, { heroId: 13, now: 1_798_070_400 })).toBeNull();
  // The items of every hero, the enhanced ones, and the ability points of this hero.
  expect(asked).toHaveLength(3);
  expect(asked[0]).toMatchObject({ game_mode: "street_brawl", bucket: "hero" });
  expect(asked.filter((params) => params.enhanced_items === "only")).toHaveLength(1);
  expect(asked.filter((params) => params.hero_id === 13)).toHaveLength(1);
  expect(asked.map((params) => params.min_average_badge)).toEqual([undefined, undefined, undefined]);
});

test("the heroes of Street Brawl have their own numbers, with 8 players in a match and no rank", async () => {
  const asked: Record<string, unknown>[] = [];
  const rows = [
    [13, 600, 1000],
    [14, 500, 1000],
    [15, 400, 6000],
  ].map(([hero_id, wins, matches]) => ({ hero_id, wins, matches, losses: 0 }));
  const client = {
    get(request: { params: Record<string, unknown> }) {
      asked.push(request.params);
      const { min_unix_timestamp } = request.params;
      return Promise.resolve({ data: rows, at: 1_798_070_400_000, stale: false, sent: { min_unix_timestamp } });
    },
  } as unknown as Client;
  const three: Assets = { ...assets, heroes: [13, 14, 15].map((id) => ({ id }) as Hero) };
  const view = await loadBrawlTiers(createApi(client), three, 1_798_070_400);
  // 8,000 places are 1,000 matches.
  expect(view?.heroes.map(({ heroId, winRate, pick }) => [heroId, winRate, pick])).toEqual([
    [13, 0.6, 1],
    [14, 0.5, 1],
    [15, 400 / 6000, 6],
  ]);
  expect(view?.items).toEqual([]);
  expect(view?.scope).toMatch(/^All ranks, /);
  expect(asked[0]).toMatchObject({ game_mode: "street_brawl" });
  expect(asked[0]?.min_average_badge).toBeUndefined();
});

test("a legendary is never an item to buy", () => {
  const raw = (id: number, folder: string): RawItem =>
    ({
      ...{
        id,
        class_name: `upgrade_${id}`,
        name: `Item ${id}`,
        type: "upgrade",
        shopable: true,
        item_slot_type: "spirit",
      },
      ...{ item_tier: folder ? 5 : 4, cost: folder ? 9999 : 6400, shop_image: `https://x/items/${folder}a.png` },
    }) as RawItem;
  const { items, legendaries, offers } = toAssets([], [raw(1, ""), raw(2, "brawl/")], []);
  expect(items.map(({ id }) => id)).toEqual([1]);
  expect(legendaries?.map(({ id, cost }) => [id, cost])).toEqual([[2, 0]]);
  expect(offers).toBeUndefined();
});
