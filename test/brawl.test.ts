import { expect, test } from "vitest";
import { brawlMarks, brawlView, joinMarks } from "../src/core/broker.ts";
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

test("the tier list of Street Brawl grades by results, with the legendaries as a tier of their own", () => {
  const view = brawlView(assets, heroes, 13, scope);
  expect(view?.tiers.map(({ tier, offers }) => [tier, offers.length])).toEqual([
    [1, 40],
    [5, 5],
  ]);
  const grade = (id: number) =>
    view?.tiers.flatMap(({ offers }) => offers).find((offer) => offer.item.id === id)?.grade;
  // Popular and losing is not good, and an S needs half of the usual picks.
  expect([grade(1), grade(2), grade(3)]).toEqual(["S", "F", "A"]);
  expect(view?.scope).toMatch(/\d/);
  expect(brawlView(assets, heroes, 14, scope)).toBeNull();
});

test("the labels have every tier of a hero, and join the ones of the Broker", () => {
  const marks = brawlMarks(assets, heroes);
  expect(Object.keys(marks)).toEqual(["13"]);
  expect(Object.keys(marks[13] ?? {})).toHaveLength(45);
  expect(marks[13]?.[1]).toEqual(["S", 3, 56]);
  expect(joinMarks(marks, null, { 13: { 900: ["A", 1, 50] }, 14: { 900: ["B", 1, 50] } })).toEqual({
    13: { ...marks[13], 900: ["A", 1, 50] },
    14: { 900: ["B", 1, 50] },
  });
  expect(joinMarks({}, null)).toBeNull();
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
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ game_mode: "street_brawl", bucket: "hero" });
  expect(asked[0]?.min_average_badge).toBeUndefined();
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
