import { expect, test } from "vitest";
import { buildBase } from "../src/core/base.ts";
import { MAX_ANNOTATION_BYTES, MAX_NAME_CHARS } from "../src/core/config.ts";
import { type HeroData, momentOf } from "../src/core/heroData.ts";
import { imbueTargets } from "../src/core/imbue.ts";
import { hyperItems, waitingItems, allItems, arrange, sellOrder, walk, withItem } from "../src/core/path.ts";
import { baseHeroBuild, baseName, itemNote, matchName, seedHeroBuild } from "../src/core/present.ts";
import type { Assets, BaseBuild, Hero, Item, ItemStat, PublishedBuild } from "../src/core/types.ts";
import { NO_ART } from "./helpers.ts";

const hero: Hero = {
  id: 1,
  className: "hero_test",
  name: "Test",
  image: null,
  art: NO_ART,
  abilities: [11, 12, 13, 14],
};
const item = (id: number, tier: number, extra: Partial<Item> = {}): Item => ({
  id,
  tier,
  name: `Item ${id}`,
  className: `i${id}`,
  cost: [0, 800, 1600, 3200, 6400][tier] ?? 0,
  slot: "weapon",
  active: false,
  melee: false,
  counter: true,
  imbue: false,
  components: [],
  image: null,
  ...extra,
});
/** Items with their purchase minute and how many of 1,000 matches bought them. */
type Row = [Item, minute: number, matches?: number];
function world(rows: Row[], extra: Partial<HeroData> = {}): HeroData {
  const stats = rows.map(([{ id }, minute, matches = 500]): [number, ItemStat] => [
    id,
    { itemId: id, matches, wins: matches / 2, buyTime: minute * 60 },
  ]);
  return {
    hero,
    items: new Map(rows.map(([entry]) => [entry.id, entry])),
    stats: new Map(stats),
    heroTotal: { wins: 500, matches: 1000, minBadge: 81, since: 0, until: 1 },
    ...extra,
  };
}
const list = (...ids: number[]) => ids.map((itemId) => ({ itemId }));
const ids = (entries: { itemId: number }[]) => entries.map(({ itemId }) => itemId);
/** 1,000 souls per minute. */
const income = [
  { time: 0, souls: 0 },
  { time: 3600, souls: 60_000 },
];

test("the purchase time decides the order, even for an expensive item bought fourth", () => {
  const data = world([
    [item(1, 1), 2],
    [item(2, 1), 4],
    [item(3, 2), 6],
    [item(4, 4), 9],
    [item(5, 3), 15],
  ]);
  expect(ids(allItems(arrange(data, list(5, 4, 3, 2, 1))))).toEqual([1, 2, 3, 4, 5]);
  expect(ids(arrange(data, list(1, 4)).early)).toEqual([1, 4]);
});

test("a component comes before its upgrade even when the averages say otherwise", () => {
  const data = world([
    [item(1, 1), 20],
    [item(2, 2, { components: [1] }), 8],
    [item(3, 4, { components: [2] }), 7],
  ]);
  expect(ids(allItems(arrange(data, list(3, 2, 1))))).toEqual([1, 2, 3]);
});

test("a component that two upgrades share comes before the first of them, and a long match buys the upgrades whole", () => {
  const data = world([
    [item(1, 2), 30],
    [item(2, 4, { components: [1] }), 10],
    [item(3, 4), 15],
    [item(4, 4, { components: [1] }), 20],
  ]);
  const all = list(4, 3, 2, 1);
  expect(ids(allItems(arrange(data, all)))).toEqual([1, 2, 3, 4]);
  expect(ids(arrange(data, [], all).hyper)).toEqual([2, 3, 4]);
});

test("the players who main the hero decide the order over everybody else", () => {
  const rows: Row[] = [
    [item(1, 2), 5],
    [item(2, 2), 10],
  ];
  const stat = (itemId: number, minute: number): [number, ItemStat] => [
    itemId,
    { itemId, matches: 4000, wins: 2000, buyTime: minute * 60 },
  ];
  const everybody = world(rows);
  const mains = world(rows, { mains: { matches: 8000, stats: new Map([stat(1, 12), stat(2, 6)]) } });
  expect(ids(allItems(arrange(everybody, list(1, 2))))).toEqual([1, 2]);
  expect(ids(allItems(arrange(mains, list(1, 2))))).toEqual([2, 1]);
  // A handful of matches barely moves the time.
  const few = world(rows, { mains: { matches: 5, stats: new Map([[1, { ...stat(1, 60)[1], matches: 5 }]]) } });
  expect(momentOf(few, 1)).toBeLessThan(420);
});

test("an upgrade brings the components it needs, once each", () => {
  const data = world([
    [item(1, 1), 2],
    [item(2, 2, { components: [1] }), 8],
    [item(3, 4, { components: [2] }), 20],
  ]);
  expect(ids(withItem(data, list(2), { itemId: 3 }))).toEqual([2, 1, 3]);
  expect(ids(withItem(data, list(1, 2, 3), { itemId: 3 }))).toEqual([1, 2, 3]);
});

test("full slots need something to sell, and nothing is sold in the lane", () => {
  const lane = Array.from({ length: 10 }, (_, n): Row => [item(n + 1, 1), 1 + n / 10]);
  expect(walk(world(lane), arrange(world(lane), list(...lane.map(([{ id }]) => id)))).works).toBe(false);

  const rows: Row[] = [
    ...Array.from({ length: 9 }, (_, n): Row => [item(n + 1, n === 0 ? 1 : 3), 1 + n / 10]),
    [item(20, 3), 15],
  ];
  const data = world(rows);
  const path = arrange(data, list(...rows.map(([{ id }]) => id)));
  expect(path.mid).toHaveLength(1);
  expect(walk(data, path)).toEqual({ works: true, trades: [{ out: 1, in: 20 }] });
  expect(sellOrder(data, path).sell[0]).toBe(1);
});

test("the mid game counts on no extra slot, and sells the older item before one from the same phase", () => {
  const rows: Row[] = [
    ...Array.from({ length: 8 }, (_, n): Row => [item(n + 1, n === 0 ? 2 : 3), 1 + n / 10]),
    [item(20, 1), 12],
    [item(21, 3), 15],
    [item(22, 3), 16],
  ];
  const data = world(rows);
  expect(walk(data, arrange(data, list(...rows.map(([{ id }]) => id))))).toEqual({
    works: true,
    trades: [
      { out: 1, in: 21 },
      { out: 20, in: 22 },
    ],
  });
});

test("a component of a later upgrade is never on the sell list", () => {
  const rows: Row[] = [
    [item(1, 1), 1],
    [item(2, 1), 2],
    ...Array.from({ length: 11 }, (_, n): Row => [item(n + 10, 3), 11 + n]),
    [item(40, 4, { components: [1] }), 30],
  ];
  const data = world(rows);
  const path = arrange(data, list(...rows.map(([{ id }]) => id)));
  expect(sellOrder(data, path).sell).toEqual([2]);
});

test("an order that spends more souls than the hero has does not work", () => {
  const data = world(
    [
      [item(1, 4), 3],
      [item(2, 1), 2],
    ],
    { income, matchLength: 1980 },
  );
  expect(walk(data, arrange(data, list(2))).works).toBe(true);
  expect(walk(data, arrange(data, list(1, 2))).works).toBe(false);
});

/** Six cheap items early, six in the middle, ten T4 late; the late game pays for about 44,500 souls. */
const rows: Row[] = [
  ...Array.from({ length: 5 }, (_, n): Row => [item(100 + n, 1), 3 + n, 500 - n]),
  ...Array.from({ length: 5 }, (_, n): Row => [item(200 + n, 2), 14 + n, 500 - n]),
  ...Array.from({ length: 10 }, (_, n): Row => [item(300 + n, 4), 28 + n / 10, 500 - n]),
  [item(400, 3, { imbue: "non-ultimate" }), 16, 100],
];
const assets: Assets = {
  heroes: [hero],
  items: rows.map(([entry]) => entry),
  abilities: hero.abilities.map((id) => ({ id, className: `a${id}`, name: `Ability ${id}`, image: null })),
  ranks: [{ tier: 8, name: "Oracle" }],
};
function longBase(): BaseBuild {
  const data = world(rows, { income, matchLength: 1980, imbues: new Map([[400, 12]]) });
  const base = buildBase(data, { sample: data.heroTotal });
  if (!base) throw new Error("no base");
  return base;
}

test("the late game ends ten minutes after an average match, and the next items wait in Hyper Late", () => {
  const base = longBase();
  const cost = (entries: { itemId: number }[]) =>
    ids(entries).reduce((sum, id) => sum + (assets.items.find((entry) => entry.id === id)?.cost ?? 0), 0);
  const { early, mid, late, hyper } = base.path;
  expect(cost([...early, ...mid, ...late])).toBeLessThanOrEqual(44_500);
  expect(late.length).toBeGreaterThan(0);
  expect(hyper.length).toBeGreaterThan(0);
  // The most bought items are the ones that fit in every match.
  expect(Math.max(...ids(late))).toBeLessThan(Math.min(...ids(hyper)));
  const all = ids([...allItems(base.path), ...Object.values(base.options).flat(), ...base.situational]);
  expect(new Set(all).size).toBe(all.length);
});

test("the least bought item of the mid game waits for the late game when the souls run out", () => {
  // Souls for two of the three: item 2 is bought by fewer people, so it waits, and its upgrade waits with it.
  const data = world(
    [
      [item(1, 4), 15, 500],
      [item(2, 4), 14, 200],
      [item(3, 4), 16, 400],
      [item(4, 4, { components: [2] }), 17, 100],
    ],
    { income, matchLength: 1980 },
  );
  const path = arrange(data, list(1, 2, 3, 4));
  expect(ids(path.mid)).toEqual([1, 3]);
  expect(ids(path.late)).toEqual([2, 4]);
  // An answer to the enemy team keeps its place.
  expect(ids(arrange({ ...data, keep: new Set([2, 4]) }, list(1, 2, 3)).mid)).toContain(2);
});

test("an expensive item waits for the late game before a cheap one, unless everybody buys it", () => {
  const waits = (bought: number): number[] => {
    // Tier 2, but with a price that leaves the mid game short of souls.
    const cheap = item(1, 2, { cost: 6400 });
    const data = world(
      [
        [cheap, 14, 100],
        [item(2, 4), 15, bought],
        [item(3, 4), 16, 900],
      ],
      { income, matchLength: 1980 },
    );
    return ids(arrange(data, list(1, 2, 3)).late);
  };
  expect(waits(400)).toEqual([2]);
  expect(waits(800)).toEqual([1]);
});

test("the build has each phase with its options beside it, Hyper Late, and the rest at the bottom", () => {
  const base = longBase();
  const { categories } = baseHeroBuild(base, assets);
  const optional = categories.filter((category) => category.optional).map(({ name }) => name);
  expect(categories.filter((category) => !category.optional)).toHaveLength(4);
  expect(categories.map(({ name }) => name)).toContain("Hyper Late");
  for (const name of optional) expect(name).toMatch(/options/i);
  // A phase and its options share one line of the panel.
  for (const [index, category] of categories.entries()) {
    if (!category.optional || category.name.startsWith("Options")) continue;
    expect((categories[index - 1]?.width ?? 0) + (category.width ?? 0)).toBeLessThanOrEqual(1060);
    expect(categories[index - 1]?.height).toBe(category.height);
  }
});

test("a category is as high as its whole text and all its items", () => {
  const base = longBase();
  const [first] = base.path.early;
  if (!first) throw new Error("The test build has no early game");
  // Sizes of a picture of the game: six items with two lines of text, and what the options beside them need.
  const early = Array.from({ length: 6 }, () => first);
  const build = baseHeroBuild(
    { ...base, path: { ...base.path, early }, options: { ...base.options, early: early.slice(0, 4) } },
    assets,
  );
  const [phase, options] = build.categories;
  expect([phase?.width, options?.width]).toEqual([564, 384]);
  // Real Deadlock 1-row boxes sit tightly under a 2-line description (~180 px exact, +4 px margin) without clipping.
  expect(options?.height).toBeGreaterThanOrEqual(180);
  expect(options?.height).toBeLessThan(205);
  expect(phase?.height).toBe(options?.height);
  // Two rows in Mid Game stay tight under both 2-line and 3-line sell-priority descriptions without clipping.
  const midTwoLines = baseHeroBuild(
    {
      ...base,
      path: { ...base.path, mid: Array.from({ length: 9 }, () => first) },
      options: { ...base.options, mid: early.slice(0, 4) },
    },
    assets,
  ).categories.find(({ name }) => name === "#Citadel_HeroBuilds_MidGame");
  expect(midTwoLines?.height).toBeGreaterThanOrEqual(302);
  expect(midTwoLines?.height).toBeLessThan(330);
  const midThreeLines = baseHeroBuild(
    {
      ...base,
      path: { ...base.path, mid: Array.from({ length: 9 }, () => first) },
      options: { ...base.options, mid: early.slice(0, 4) },
      trades: [100, 101, 102, 103].map((out) => ({ out, in: first.itemId })),
    },
    assets,
  ).categories.find(({ name }) => name === "#Citadel_HeroBuilds_MidGame");
  expect(midThreeLines?.height).toBeGreaterThanOrEqual(321);
  expect(midThreeLines?.height).toBeLessThan(350);
  // One option has room for its text too, and does not get a narrow column of ten lines.
  const one = baseHeroBuild({ ...base, options: { ...base.options, early: [first] } }, assets);
  expect(one.categories.find(({ name }) => name === "Early options")?.width).toBeGreaterThan(300);
});

test("every phase after the lane says what to sell, late game with what the mid game could not hold, and no item carries a sell priority", () => {
  const base = longBase();
  const [last] = base.path.hyper;
  if (!last) throw new Error("The test build has no hyper late");
  const trades = [
    { out: 100, in: 300 },
    { out: 102, in: last.itemId },
  ];
  const content = { ...base, path: { ...base.path, mid: [{ itemId: 300 }] }, sell: [100, 102, 101], trades };
  const build = baseHeroBuild(content, assets);
  const orders = build.categories.flatMap(({ description }) => /Sell priority: .*/.exec(description ?? "")?.[0] ?? []);
  expect(orders).toEqual([
    "Sell priority: Item 100. Help your team destroy Walkers: each one opens an item slot for all of you.",
    "Sell priority: Item 100 > Item 101. Dying costs more time now. Stay near your team, and spend your souls before a big fight.",
    "Sell priority: Item 102. With full slots, sell an item before you buy the next.",
  ]);
  for (const { mods } of build.categories) for (const mod of mods) expect(mod.sellPriority).toBeUndefined();
});

test("the match build exists before the first match, with the same items as the base", () => {
  const base = longBase();
  const [first, second] = [baseHeroBuild(base, assets), seedHeroBuild(base, assets)];
  expect(first.name).toBe("✦ Ability 11 Test ◎ GUN | Hexed");
  expect(second.name).toBe("✦ Ability 11 Test ◎ GUN · Match | Hexed");
  expect(second.categories).toEqual(first.categories);
});

test("the ending of a name survives the longest hero name", () => {
  const base = longBase();
  const name = matchName({ name: "Straße ".repeat(12) }, base);
  expect(name).toHaveLength(MAX_NAME_CHARS);
  expect(name).toMatch(/^✦ Straße .* ◎ GUN · Match \| Hexed$/);
  // The mod finds the base by the name of its match build.
  expect(baseName({ name: "Straße ".repeat(12) }, base).replace(" | Hexed", " · Match | Hexed")).toBe(name);
  // A word of another alphabet, as the game has them.
  expect(baseName({ name: "Седьмой" }, base)).toBe("✦ Седьмой ◎ GUN | Hexed");
});

test("a note only says why the item is there, and always fits the limit of the game", () => {
  const facts = {
    ...({ share: 0.5, matches: 9000, group: "build", buyTime: 120 } as const),
    power: { value: 0.036, low: 0.01, high: 0.05, purchases: 20_000 },
  };
  const known: Assets = { ...assets, items: [item(1, 2, { imbue: "any" })] };
  expect(itemNote({ itemId: 1, imbueAbilityId: 12, facts }, known)).toBe(
    "50% of matches with this build have it. Wins 3.6 points more than other tier 2 items (20,000 purchases).",
  );
  expect(itemNote({ itemId: 1 }, known)).toBe("");
  const named = { ...known, heroes: [{ ...hero, name: "A Hero With A Very Long Name Indeed" }] };
  const against = [1, 1, 1].map((heroId) => ({ heroId, ratio: 12.3, matches: 1_000_000 }));
  const note = itemNote({ itemId: 1, facts, against }, named);
  expect(Buffer.byteLength(note)).toBeLessThanOrEqual(MAX_ANNOTATION_BYTES);
  expect(note).toMatch(/\.$/);
  // The bases that are already online name enemies on farming items too.
  const farm = { ...named, items: named.items.map((entry) => ({ ...entry, counter: false })) };
  expect(itemNote({ itemId: 1, facts, against }, farm)).toBe(itemNote({ itemId: 1, facts }, farm));
});

test("imbue targets come from the chosen build, then from one vote per author, never an invalid ability", () => {
  const items = new Map([1, 2, 3].map((id) => [id, item(id, 3, { imbue: id === 2 ? "non-ultimate" : "any" })]));
  const build = (buildId: number, authorId: number, mods: [number, number][]): PublishedBuild => ({
    heroId: 1,
    buildId,
    authorId,
    name: "",
    categories: [
      { name: "", optional: false, mods: mods.map(([itemId, imbueAbilityId]) => ({ itemId, imbueAbilityId })) },
    ],
    abilityOrder: [],
  });
  const voters = [
    build(1, 1, [
      [1, 12],
      [2, 13],
    ]),
    build(2, 1, [
      [1, 12],
      [2, 13],
    ]),
    build(3, 2, [
      [1, 13],
      [2, 14],
    ]),
    build(4, 3, [
      [1, 13],
      [2, 99],
    ]),
  ];
  const targets = imbueTargets(hero, items, voters);
  expect(targets.get(1)).toBe(13); // Two authors against one that published twice.
  expect(targets.get(2)).toBe(13); // The ultimate and an ability of another hero do not count.
  expect(targets.get(3)).toBe(13); // Nobody imbues it: the usual target of the hero.
  expect(imbueTargets(hero, items, voters, build(9, 9, [[1, 11]])).get(1)).toBe(11);
});

test("in the late game the answers alternate with the base items, also when a component is shared", () => {
  // 50 is a base item, 51 is a component that 52 (base) and 53 (answer) both need, and 54 is a second answer.
  const rows: Row[] = [
    [item(50, 4), 30, 900],
    [item(51, 3), 31, 900],
    [item(52, 4, { components: [51] }), 32, 900],
    [item(53, 4, { components: [51] }), 33, 100],
    [item(54, 4), 34, 100],
  ];
  const data = world(rows, { keep: new Set([53, 54]) });
  const path = arrange(data, list(50, 51, 52, 53, 54));
  // Base, answer, base, answer: the second answer waits for the base item 52 that is still left.
  expect(ids(path.late)).toEqual([50, 51, 53, 52, 54]);
});

/** Sales out of the 1,000 matches of the hero, on top of what "world" knows. */
function withSales(data: HeroData, sold: Record<number, number>): HeroData {
  return { ...data, stats: new Map([...data.stats].map(([id, row]) => [id, { ...row, sold: sold[id] ?? 0 }])) };
}

test("players say what to sell: a cheap item that nearly everybody keeps stays, and the most sold one goes first", () => {
  const rows: Row[] = [
    [item(1, 2), 1, 900], // Bought by almost all, never sold.
    [item(2, 2), 2, 600],
    [item(3, 1), 3, 600],
    ...Array.from({ length: 11 }, (_, n): Row => [item(n + 10, 3), 26 + n, 700]),
  ];
  const plain = world(rows);
  const path = arrange(plain, list(...rows.map(([{ id }]) => id)));
  // Without sales in the answer, the cheapest goes first.
  expect(walk(plain, path).trades.map(({ out }) => out)).toEqual([3, 1]);
  const data = withSales(plain, { 1: 9, 2: 240, 3: 120 });
  expect(sellOrder(data, path).sell).toEqual([2, 3]);
});

test("the players of the build say what to sell, and not everybody with the hero", () => {
  const rows: Row[] = [
    [item(1, 2), 1, 500], // Everybody sells it, and the players of this build keep it.
    [item(2, 2), 2, 500], // The other way round.
    ...Array.from({ length: 11 }, (_, n): Row => [item(n + 10, 3), 26 + n, 700]),
  ];
  const data = withSales(world(rows), { 1: 300, 2: 5 });
  const path = arrange(data, list(...rows.map(([{ id }]) => id)));
  expect(sellOrder(data, path).sell).toEqual([1]);
  const own = withSales(data, { 1: 10, 2: 300 }).stats;
  const build = { ...data, path: { matches: 1000, stats: new Map([...own].filter(([id]) => id < 3)) } };
  expect(sellOrder(build, path).sell).toEqual([2]);
  // A handful of matches does not change what everybody does.
  const few = new Map(
    [1, 2].map((itemId) => [itemId, { itemId, matches: 5, wins: 2, buyTime: 60, sold: itemId === 2 ? 5 : 0 }]),
  );
  expect(sellOrder({ ...data, path: { matches: 10, stats: few } }, path).sell[0]).toBe(1);
});

test("a cheap item that players keep only leaves for one that more of them buy", () => {
  const rows = (incoming: number): Row[] => [
    [item(1, 2), 1, 500],
    ...Array.from({ length: 11 }, (_, n): Row => [item(n + 10, 3), 26 + n, 700]),
    [item(40, 4), 50, incoming],
  ];
  const run = (incoming: number) => {
    const data = withSales(world(rows(incoming)), {});
    return walk(data, arrange(data, list(...rows(incoming).map(([{ id }]) => id))));
  };
  expect(run(600)).toEqual({ works: true, trades: [{ out: 1, in: 40 }] });
  expect(run(400).works).toBe(false);
});

test("an item that became an upgrade was not sold", () => {
  const rows: Row[] = [
    [item(1, 2), 1, 500], // 300 of the 310 sales are the upgrade.
    [item(2, 2), 2, 500],
    ...Array.from({ length: 11 }, (_, n): Row => [item(n + 10, 3), 26 + n, 700]),
  ];
  const data = withSales(world([...rows, [item(40, 4, { components: [1] }), 30, 300]]), { 1: 310, 2: 100 });
  const path = arrange(data, list(...rows.map(([{ id }]) => id)));
  expect(sellOrder(data, path).sell[0]).toBe(2);
});

/** Twelve items that fill the slots: four tier 3 of the mid game and eight of the late game, all bought by most players. */
const fullSlots = (older: number[]): Row[] => [
  ...older.map((matches, n): Row => [item(n + 10, 3), 12 + n, matches]),
  ...Array.from({ length: 12 - older.length }, (_, n): Row => [item(n + 20, 3), 28 + n, 300]),
];

test("a long match replaces the older tier 3 items that players sell, and never one that nobody sells, however few buy it", () => {
  const rows = fullSlots([300, 300, 800, 30]);
  const plain = world([...rows, [item(40, 4), 40, 200], [item(41, 4), 41, 200], [item(42, 4), 42, 200]]);
  const usual = list(...rows.map(([{ id }]) => id));
  // One of the late game was just bought, so its sales do not matter.
  const data = withSales(plain, { 10: 60, 12: 80, 20: 200 });
  const two = [
    { out: 10, in: 40 },
    { out: 12, in: 41 },
  ];
  expect(walk(data, arrange(data, usual, list(40, 41)))).toEqual({ works: true, trades: two });
  expect(walk(data, arrange(data, usual, list(40, 41, 42))).works).toBe(false);
  // Nobody sells these, and few buy the last one: without sales in the answer, or with none in it, all of them stay.
  for (const kept of [plain, withSales(plain, {})]) {
    expect(walk(kept, arrange(kept, usual, list(40))).works).toBe(false);
  }
});

test("a long match replaces two tier 3 items at most, only for a tier 4, and the one that players sell most goes first", () => {
  const rows = fullSlots([300, 300, 300, 300]);
  const plain = world([...rows, ...[40, 41, 42].map((id): Row => [item(id, 4), id, 200]), [item(50, 3), 50, 200]]);
  const data = withSales(plain, { 10: 30, 11: 30, 12: 60, 13: 30 });
  const usual = list(...rows.map(([{ id }]) => id));
  const { works, trades } = walk(data, arrange(data, usual, list(40, 41)));
  expect(works).toBe(true);
  expect(trades.map(({ out }) => out)).toEqual([12, 10]);
  expect(walk(data, arrange(data, usual, list(40, 41, 42))).works).toBe(false);
  expect(walk(data, arrange(data, usual, list(50))).works).toBe(false);
});

test("Hyper Late has three items of the build, also when nothing frees a slot for them", () => {
  const data = world([
    [item(1, 4), 2000, 300],
    ...[2, 3, 4, 5].map((id): Row => [item(id, 4), 2100, 200]),
    [item(6, 3), 2100, 200],
  ]);
  const path = arrange(data, list(1));
  // Only the top tier waits, in the order given, and never an item that the path has.
  expect(waitingItems(data, path, list(1, 6, 3, 2, 4, 5)).map(({ itemId }) => itemId)).toEqual([3, 2, 4]);
  const some = { ...path, hyper: list(2, 3) };
  expect(waitingItems(data, some, list(2, 3, 4, 5)).map(({ itemId }) => itemId)).toEqual([4]);
  expect(hyperItems({ path: some, waiting: list(4) }).map(({ itemId }) => itemId)).toEqual([2, 3, 4]);
  expect(waitingItems(data, { ...path, hyper: list(2, 3, 4) }, list(5))).toEqual([]);
  // An answer to the enemies does not count as one of them.
  const answered = { ...data, keep: new Set([2]) };
  expect(waitingItems(answered, some, list(4, 5)).map(({ itemId }) => itemId)).toEqual([4, 5]);
});

test("a tier 3 that players sell more often than a cheap item leaves before it, but only for a tier 4", () => {
  const [first, ...others] = fullSlots([300, 300, 300, 300]);
  const rows: Row[] = [[item(1, 2), 11, 300], ...(first ? [first] : []), ...others.slice(1)];
  const plain = world([...rows, [item(40, 4), 40, 200], [item(50, 3), 50, 200]]);
  const data = withSales(plain, { 1: 30, 10: 150 });
  const usual = list(...rows.map(([{ id }]) => id));
  const outs = (id: number): number[] => walk(data, arrange(data, usual, list(id))).trades.map(({ out }) => out);
  expect(outs(40)).toEqual([10]);
  expect(outs(50)).toEqual([1]);
});

test("in the late game, a cheap item that was just bought is sold after the older ones", () => {
  const rows: Row[] = [
    ...Array.from({ length: 8 }, (_, n): Row => [item(n + 10, n === 0 ? 2 : 3), 1 + n / 10]),
    ...Array.from({ length: 3 }, (_, n): Row => [item(n + 20, 3), 28 + n]),
    [item(30, 1), 31],
    [item(31, 4), 32],
  ];
  const data = world(rows);
  const { trades } = walk(data, arrange(data, list(...rows.map(([{ id }]) => id))));
  expect(trades).toEqual([{ out: 10, in: 31 }]);
});

test("in the late game, an item that most players buy comes before a rare one that is bought a little sooner", () => {
  const data = world([
    [item(1, 3), 28, 80],
    [item(2, 4), 32, 700],
    [item(3, 4), 50, 500],
  ]);
  expect(ids(arrange(data, list(1, 2, 3)).late)).toEqual([2, 1, 3]);
});

test("selling an item refunds half its cost toward later purchases", () => {
  // 8 cheap lane items (8 * 800 = 6,400) + 1 mid item (1,600) = 8,000; 10th item (3,200) sells one T1 (+400 refund) -> net 10,800.
  const rows: Row[] = [
    ...Array.from({ length: 8 }, (_, n): Row => [item(n + 1, 1), 1 + n / 10]),
    [item(20, 2), 11],
    [item(21, 3), 12],
  ];
  const exactIncome = [
    { time: 0, souls: 0 },
    { time: 60, souls: 8_000 },
    { time: 720, souls: 10_800 },
    { time: 3600, souls: 10_800 },
  ];
  const data = world(rows, { income: exactIncome, matchLength: 1980 });
  const path = { early: list(1, 2, 3, 4, 5, 6, 7, 8), mid: list(20, 21), late: [], hyper: [] };
  expect(walk(data, path)).toEqual({ works: true, trades: [{ out: 1, in: 21 }] });
});
