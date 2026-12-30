import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import {
  buildBase,
  completeAbilityOrder,
  firstMaxedAbility,
  focusVariants,
  likeness,
  pickedVariant,
  rankCandidates,
  rankMainsBuilds,
  styleWinFloor,
} from "../src/core/base.ts";
import { FINAL_SLOTS, MAX_ACTIVE } from "../src/core/config.ts";
import { adoption, type HeroData, popularity, wantedShare } from "../src/core/heroData.ts";
import { allItems, finalItems, walk } from "../src/core/path.ts";
import { rate, wilson } from "../src/core/stats.ts";
import type { BaseBuild, Hero, Item, ItemStat, PublishedBuild, Sample } from "../src/core/types.ts";
import { toAssets } from "../src/data/assets.ts";
import { countChanges } from "../src/data/patches.ts";
import { periods } from "../src/data/periods.ts";

const hero: Hero = {
  id: 1,
  className: "hero_test",
  name: "Test",
  image: null,
  art: NO_ART,
  abilities: [11, 12, 13, 14],
};
const sample: Sample = { wins: 550, matches: 1000, minBadge: 81, since: 0, until: 1 };

function item(id: number, tier: number, extra: Partial<Item> = {}): Item {
  const names = { className: `i${id}`, name: `Item ${id}`, image: null };
  return {
    id,
    tier,
    slot: "weapon",
    cost: 800,
    active: false,
    melee: false,
    counter: true,
    imbue: false,
    components: [],
    ...names,
    ...extra,
  };
}
function stat(itemId: number, matches: number, wins: number, buyTime: number): ItemStat {
  return { itemId, matches, wins, buyTime };
}
/** Item IDs say the phase: 1xx early, 2xx mid, 3xx late. */
function world(extraItems: Item[] = [], extraStats: ItemStat[] = []): HeroData {
  const items: Item[] = [];
  const stats: ItemStat[] = [];
  for (let n = 0; n < 6; n++) {
    items.push(item(100 + n, 1), item(200 + n, 3), item(300 + n, 4));
    stats.push(stat(100 + n, 500, 250, 300), stat(200 + n, 500, 260, 1000), stat(300 + n, 400, 220, 2000));
  }
  for (const entry of extraItems) items.push(entry);
  for (const entry of extraStats) stats.push(entry);
  return {
    hero,
    items: new Map(items.map((entry) => [entry.id, entry])),
    stats: new Map(stats.map((entry) => [entry.itemId, entry])),
    heroTotal: { ...sample, wins: 500, matches: 1000 },
  };
}
const mods = (...ids: number[]) => ids.map((itemId) => ({ itemId }));
function published(categories: [string, number[], boolean?][]): PublishedBuild {
  return {
    heroId: 1,
    buildId: 9,
    name: "Test - BLITZ.GG",
    categories: categories.map(([name, ids, optional]) => ({ name, optional: optional ?? false, mods: mods(...ids) })),
    abilityOrder: [11, 12, 13, 14],
  };
}
const ids = (list: { itemId: number }[]) => list.map(({ itemId }) => itemId);

test("without matches there is no rate", () => {
  expect(rate({ wins: 0, matches: 0 })).toBeNull();
  expect(rate(undefined)).toBeNull();
  expect(wilson({ wins: 0, matches: 0 })).toBeNull();
});

test("a build with 10 matches does not beat one with 5,000", () => {
  const ranked = rankCandidates([
    { buildId: 1, wins: 8, matches: 10 },
    { buildId: 2, wins: 3000, matches: 5000 },
  ]);
  expect(ranked.map((entry) => entry.buildId)).toEqual([2, 1]);
});

test("equal candidates are ordered by popularity and then by ID", () => {
  const tie = { wins: 60, matches: 100 };
  expect(
    rankCandidates([
      { buildId: 5, ...tie },
      { buildId: 3, ...tie },
    ]).map((entry) => entry.buildId),
  ).toEqual([3, 5]);
});

test("the purchase time splits the phases, and the extras fill the late game before they become options", () => {
  const build = published([
    ["#Citadel_HeroBuilds_EarlyGame", [100, 101, 102, 103]],
    ["m i d", [200, 201, 202, 203]],
    ["Late Game", [300, 301, 302, 303]],
    ["4 random words", [304]],
    ["Optional", [204], true],
  ]);
  const base = buildBase(world(), { published: build, sample });
  expect(ids(base?.path.early ?? [])).toEqual([100, 101, 102, 103]);
  expect(ids(base?.path.mid ?? [])).toEqual([200, 201, 202, 203]);
  expect(ids(base?.path.late ?? [])).toEqual([300, 301, 302, 303, 304, 305]);
  expect(ids(base?.options.mid ?? [])).toEqual([204, 205]);
  expect(base?.source).toMatchObject({ kind: "published", buildId: 9, isBlitz: true });
  expect(base?.path.early[0]?.facts).toMatchObject({ share: 0.5, matches: 1000, group: "all", buyTime: 300 });
});

test("categories without a phase name fall back to the purchase time of each item", () => {
  const base = buildBase(world(), {
    published: published([["", [300, 100, 200, 101, 201, 301, 102, 202, 302]]]),
    sample,
  });
  expect(ids(base?.path.early ?? []).slice(0, 3)).toEqual([100, 101, 102]);
  expect(ids(base?.path.late ?? []).slice(0, 3)).toEqual([300, 301, 302]);
});

test("removed items disappear and a build that is too small is refused", () => {
  const build = published([
    ["Early", [100, 999]],
    ["Mid", [200]],
  ]);
  expect(buildBase(world(), { published: build, sample })).toBeNull();
});

test("an abandoned item gives way to the common item of the same tier, slot and phase", () => {
  const data = world([item(250, 3)], [stat(250, 5, 3, 1000)]);
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [250, 201, 202, 203]],
    ["Late", [300, 301, 302, 303]],
  ]);
  const base = buildBase(data, { published: build, sample });
  expect(base?.cleanup).toEqual([{ outItemId: 250, inItemId: 200, reason: "abandoned" }]);
  expect(ids(base?.path.mid ?? [])[0]).toBe(200);
});

test("a clearly weaker item is replaced only when the purchase times are close", () => {
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [200, 201, 202, 203]],
    ["Late", [300, 301, 302, 303]],
  ]);
  const run = (buyTime: number) => {
    const data = world([item(250, 3)], [stat(250, 9000, 6000, buyTime)]);
    return buildBase({ ...data, heroTotal: { ...sample, matches: 10_000 } }, { published: build, sample })?.cleanup;
  };
  // Every item of the world has 5% adoption here, so none counts as abandoned.
  expect(run(1100)?.[0]).toMatchObject({ inItemId: 250, reason: "weaker" });
  expect(run(1450)).toEqual([]);
});

test("a key item stays when a rare one of the same price wins more", () => {
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [200, 201, 202, 203]],
    ["Late", [300, 301, 302, 303]],
  ]);
  const run = (matches: number) =>
    buildBase(world([item(350, 4)], [stat(350, matches, matches * 0.9, 2000)]), { published: build, sample })?.cleanup;
  // The items of the build have 40%.
  expect(run(100)).toEqual([]);
  expect(run(390)).toEqual([]);
});

test("a component and its upgrade never count as two final items", () => {
  const data = world(
    [item(210, 3), item(310, 4, { components: [210] })],
    [stat(210, 500, 260, 1000), stat(310, 500, 260, 2000)],
  );
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [210, 200, 201, 202]],
    ["Late", [310, 300, 301, 302]],
  ]);
  const base = buildBase(data, { published: build, sample });
  if (!base) throw new Error("no base");
  expect(ids(allItems(base.path))).toContain(210);
  expect(ids(finalItems(data, base.path))).not.toContain(210);
});

test("inventory and active limits hold, and the least bought items become options", () => {
  const many = Array.from({ length: 16 }, (_, n) => item(400 + n, 4, { active: n < 8 }));
  const data = world(
    many,
    many.map((entry, n) => stat(entry.id, 300 + n, 160, 2000)),
  );
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [200, 201, 202, 203]],
    ["Late", many.map((entry) => entry.id)],
  ]);
  const base = buildBase(data, { published: build, sample });
  if (!base) throw new Error("no base");
  const final = finalItems(data, base.path);
  expect(walk(data, base.path).works).toBe(true);
  expect(final.length).toBeLessThanOrEqual(FINAL_SLOTS);
  expect(final.filter(({ itemId }) => data.items.get(itemId)?.active).length).toBeLessThanOrEqual(MAX_ACTIVE);
  expect(ids(allItems(base.path))).not.toContain(400);
  // Four active items at most: the four that fewer people buy stay out.
  expect(ids([...base.options.late, ...base.situational])).toEqual(expect.arrayContaining([400, 401, 402, 403]));
});

test("without a published build, the base comes from item results in purchase order", () => {
  const base = buildBase(world(), { sample });
  expect(base?.source.kind).toBe("computed");
  expect(base?.path.early.length).toBeGreaterThanOrEqual(4);
  expect(base?.abilityOrder).toHaveLength(16);
});

test("the same input gives the same base", () => {
  expect(buildBase(world(), { sample })).toEqual(buildBase(world(), { sample }));
});

test("adoption without matches is zero", () => {
  expect(adoption({ ...world(), heroTotal: { ...sample, matches: 0 } }, 100)).toBe(0);
});

test("the ability order follows most players, then the author, and ends with 16 steps", () => {
  const tree = [
    { abilities: [13], wins: 60, matches: 100 },
    { abilities: [11], wins: 30, matches: 40 },
    { abilities: [13, 13], wins: 50, matches: 90 },
    { abilities: [13, 13, 12], wins: 20, matches: 45 },
    { abilities: [13, 13, 11], wins: 20, matches: 45 },
  ];
  // The author unlocks everything first. A tie goes to the smaller ID, and points already spent do not repeat.
  const order = completeAbilityOrder(hero, [11, 12, 13, 14, 13, 13, 99], tree);
  expect(order.slice(0, 6)).toEqual([13, 13, 11, 12, 14, 13]);
  expect(order).toHaveLength(16);
  for (const ability of hero.abilities) expect(order.filter((id) => id === ability)).toHaveLength(4);
  expect(completeAbilityOrder(hero, [], [])).toHaveLength(16);
});

test("the best of the mains' common builds comes first, and a rare one never does", () => {
  const rare = { buildId: 1, wins: 340, matches: 566 };
  const common = { buildId: 2, wins: 2780, matches: 5328 };
  const losing = { buildId: 3, wins: 2700, matches: 6000 };
  expect(rankMainsBuilds([rare, losing, common]).map(({ buildId }) => buildId)).toEqual([2, 3, 1]);
  const twin = { ...common, buildId: 4 };
  expect(rankMainsBuilds([twin, common]).map(({ buildId }) => buildId)).toEqual([2, 4]);
  expect(rankMainsBuilds([])).toEqual([]);
});

test("of the builds with a similar result, the closest to what the mains buy comes first", () => {
  const niche = { buildId: 1, wins: 2010, matches: 3623 };
  const usual = { buildId: 2, wins: 1424, matches: 2662 };
  const worse = { buildId: 3, wins: 1200, matches: 2600 };
  const closeness = new Map([
    [1, 0.4],
    [2, 0.8],
    [3, 0.9],
  ]);
  const ids = (list: { buildId: number }[]): number[] => list.map(({ buildId }) => buildId);
  expect(ids(rankMainsBuilds([niche, usual, worse], closeness))).toEqual([2, 1, 3]);
  expect(ids(rankMainsBuilds([niche, usual, worse]))).toEqual([1, 2, 3]);
});

test("a list is close to the mains when it has what they buy, and little else", () => {
  const items = new Map([100, 101, 102].map((id) => [id, item(id, 2)]));
  const mains = {
    matches: 100,
    stats: new Map([
      [100, { wins: 50, matches: 100 }],
      [101, { wins: 40, matches: 80 }],
    ]),
  };
  const list = (...ids: number[]) => ({
    ...{ heroId: 1, buildId: 1, name: "x", abilityOrder: [] },
    categories: [{ name: "Mid Game", optional: false, mods: ids.map((itemId) => ({ itemId })) }],
  });
  const close = likeness(list(100, 101), mains, items);
  expect(close).toBeGreaterThan(0.98);
  expect(likeness(list(100, 101, 102), mains, items)).toBeLessThan(close);
  expect(likeness(list(100), mains, items)).toBeLessThan(close);
  expect(likeness(list(102), mains, items)).toBe(0);
  expect(likeness(list(), mains, items)).toBe(0);
});

test("an item is common when the players of the build and all the mains buy it", () => {
  const group = (matches: number, own: number) => ({ matches, stats: new Map([[100, stat(100, own, 0, 300)]]) });
  const data = world();
  expect(popularity({ ...data, mains: group(1000, 640), path: group(100, 25) }, 100)).toBeCloseTo(0.4);
  expect(popularity({ ...data, mains: group(1000, 640), path: group(100, 0) }, 100)).toBe(0);
  expect(popularity({ ...data, mains: group(1000, 640) }, 100)).toBeCloseTo(0.64);
  // A second style has no mains of its own: its players are both groups.
  expect(popularity({ ...data, mains: group(100, 10), path: group(100, 10) }, 100)).toBeCloseTo(0.1);
});

test("an item of the style that most mains buy counts even when the author of the build forgot it", () => {
  const group = (own: number) => ({ matches: 1000, stats: new Map([[100, stat(100, own, 0, 300)]]) });
  const gun = item(100, 2, { slot: "weapon" });
  const share = (mains: number, build: number, style: "gun" | "melee" = "gun") =>
    wantedShare({ ...world(), mains: group(mains), path: group(build) }, style, gun);
  expect(share(700, 100)).toBeCloseTo(0.4);
  // Not most of them, or not an item of this style: both groups have to buy it.
  expect(share(400, 0)).toBe(0);
  expect(share(700, 0, "melee")).toBe(0);
});

test("periods go from the patch to a rank below, and only then to 30 days", () => {
  const now = 1_800_000_000;
  const names = (patchStart: number | null): unknown =>
    periods(91, patchStart, now, [91, 81, 71]).map(({ minBadge, variant }) => `${minBadge} ${variant}`);
  const months = ["91 30d", "81 30d", "71 30d"];
  const start = now - 25 * 86_400;
  expect(names(start)).toEqual([`91 patch-${start}`, `81 patch-${start}`, ...months]);
  expect(names(now - 90 * 86_400)).toEqual(months);
  expect(names(null)).toEqual(months);
});

test("patch notes count lines with changed numbers", () => {
  expect(countChanges("Damage increased <a title='from 1 to 2")).toBe(1);
  expect(countChanges("Haze <a title='from 1 to 2")).toBe(0);
  expect(countChanges("<p>Haze</p><p>Damage increased from 10 to 12</p><br>Thanks for playing<br>Range reduced")).toBe(
    2,
  );
});

test("seasonal, Street Brawl and disabled items are not purchasable; a new hero needs no code", () => {
  const raw = (id: number, folder: string, extra = {}) => ({
    id,
    class_name: `upgrade_${id}`,
    name: `Item ${id}`,
    type: "upgrade",
    item_slot_type: "weapon",
    item_tier: 1,
    cost: 800,
    shopable: true,
    shop_image_webp: `https://x/items/${folder}/a.webp`,
    ...extra,
  });
  const ability = { id: 50, class_name: "ability_new", name: "New", type: "ability" };
  const heroes = [{ id: 999, class_name: "hero_new", name: "New Hero", items: { signature1: "ability_new" } }];
  const list = [
    raw(1, "weapon"),
    raw(2, "seasonal/christmas"),
    raw(3, "brawl"),
    raw(4, "weapon", { disabled: true }),
    raw(5, "weapon", { component_items: ["upgrade_1"] }),
    ability,
  ];
  const assets = toAssets(heroes, list, []);
  expect(assets.items.map((entry) => entry.id)).toEqual([1, 5]);
  expect(assets.items[1]?.components).toEqual([1]);
  expect(assets.heroes).toMatchObject([{ id: 999, abilities: [50] }]);
  // The Broker gives the seasonal ones. New items come without a name for some days.
  expect(assets.offers?.map(({ id }) => id)).toEqual([2]);
  const unnamed = raw(6, "seasonal/christmas", { class_name: "upgrade_snow_day", name: "upgrade_snow_day" });
  expect(toAssets([], [unnamed], []).offers?.[0]?.name).toBe("Snow Day");
  expect(toAssets([], [raw(1, "weapon")], [])).not.toHaveProperty("offers");
});

test("a counter does something to enemies or against them, and an item for farming or for the own hero does not", () => {
  const raw = JSON.parse(readFileSync(new URL("fixtures/api-items-2026-12-25.json", import.meta.url), "utf8"));
  const { items } = toAssets([], raw, []);
  const names = (counter: boolean) => items.filter((entry) => entry.counter === counter).map(({ name }) => name);
  expect(names(false)).toEqual([
    ...["Trophy Collector", "Golden Goose Egg", "Monster Rounds", "Extra Spirit", "Refresher", "Glass Cannon"],
    ...["Infuser", "Superior Duration", "Leech"],
  ]);
  expect(names(true)).toEqual([
    ...["Counterspell", "Metal Skin", "Healbane", "Plated Armor", "Spellbreaker", "Silence Wave", "Knockdown"],
    ...["Toxic Bullets", "Silencer", "Rebuttal", "Witchmail", "Spirit Shielding"],
  ]);
});

test("an item of the other style needs the mains, however many players of the build buy it", () => {
  // An ability build: item 210 is a weapon that the author likes and the mains do not.
  const spirit = [...world().items.values()].map((entry): Item => ({ ...entry, slot: "spirit" }));
  const data = world([...spirit, item(210, 3)], [stat(210, 170, 90, 1000)]);
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [200, 201, 202, 203, 210]],
    ["Late", [300, 301, 302, 303]],
  ]);
  const withShare = (share: number): HeroData => ({
    ...data,
    path: {
      matches: 1000,
      stats: new Map([...data.stats].map(([id, row]) => [id, { ...row, matches: id === 210 ? share * 1000 : 600 }])),
    },
  });
  const everywhere = (share: number): number[] => {
    const base = buildBase(withShare(share), { published: build, sample });
    if (!base) throw new Error("No base");
    return ids([...allItems(base.path), ...Object.values(base.options).flat(), ...base.situational]);
  };
  expect(everywhere(0.44)).not.toContain(210);
  expect(everywhere(0.6)).not.toContain(210);
  const liked = { ...data, stats: new Map(data.stats).set(210, stat(210, 600, 300, 1000)) };
  expect(ids(buildBase(liked, { published: build, sample })?.path.mid ?? [])).toContain(210);
});

test("Hyper Late asks all the mains when the players of the build buy no other late item", () => {
  const data = world();
  const rare = new Set([304, 305]);
  const path = { matches: 1000, stats: new Map([...data.stats].filter(([id]) => !rare.has(id))) };
  const build = published([
    ["Early", [100, 101, 102, 103]],
    ["Mid", [200, 201, 202, 203]],
    ["Late", [300, 301, 302, 303]],
  ]);
  const made = (mains?: HeroData["mains"]): BaseBuild | null =>
    buildBase({ ...data, path, ...(mains ? { mains } : {}) }, { published: build, sample });
  const hyper = (mains?: HeroData["mains"]): number[] => ids(made(mains)?.path.hyper ?? []);
  expect(hyper()).toEqual(expect.arrayContaining([304, 305]));
  const none = new Map([...data.stats].filter(([id]) => !rare.has(id)));
  expect(hyper({ matches: 1000, stats: none })).toEqual([]);
  // Then what everybody buys with the hero waits there, once, and is not an option too.
  const alone = made({ matches: 1000, stats: none });
  expect(ids(alone?.waiting ?? [])).toEqual(expect.arrayContaining([304, 305]));
  const rest = [...Object.values(alone?.options ?? {}).flat(), ...(alone?.situational ?? [])];
  expect(ids(rest).filter((id) => rare.has(id))).toEqual([]);
});

test("styleWinFloor drops with weak-meta heroes and focusVariants splits distinct ability focuses", () => {
  expect(styleWinFloor({ heroTotal: { ...sample, wins: 520, matches: 1000 } })).toBe(0.45);
  expect(styleWinFloor({ heroTotal: { ...sample, wins: 440, matches: 1000 } })).toBeCloseTo(0.4);
  expect(firstMaxedAbility(hero, [11, 12, 11, 13, 11, 11, 14, 14, 14, 14])).toBe(11);
  expect(firstMaxedAbility(hero, [11, 12, 13, 14])).toBeUndefined();

  const spiritItems = [...world().items.values()].map((entry): Item => ({ ...entry, slot: "spirit" }));
  const data = world(spiritItems);
  const candidate = (buildId: number, focus: number, matches: number, wins: number) => ({
    buildId,
    matches,
    wins,
    published: {
      ...published([
        ["Early", [100, 101, 102, 103]],
        ["Mid", [200, 201, 202, 203]],
      ]),
      buildId,
      abilityOrder: [focus, focus, focus, focus],
    },
  });
  const variants = focusVariants(data, "spirit", 11, [
    candidate(1, 11, 4000, 2000),
    candidate(2, 14, 1400, 700),
    candidate(3, 12, 400, 220),
  ]);
  expect(variants.map(({ focus }) => focus)).toEqual([14]);

  // A picked build needs no share of the style, but enough matches, its ability and its style.
  const rare = [candidate(1, 11, 4000, 2000), candidate(3, 12, 400, 220), candidate(4, 14, 200, 120)];
  expect(pickedVariant(data, "spirit", 12, rare).map(({ buildId }) => buildId)).toEqual([3]);
  expect(pickedVariant(data, "spirit", 14, rare)).toEqual([]);
  expect(pickedVariant(data, "gun", 12, rare)).toEqual([]);
});

test("an authored build keeps the items and the order of its author, whatever the others buy", () => {
  const income = [
    { time: 0, souls: 0 },
    { time: 1200, souls: 12_000 },
    { time: 3600, souls: 48_000 },
  ];
  // Nobody else buys 400 to 403, and everybody would buy them late.
  const rare = [400, 401, 402, 403].map((id) => item(id, 1));
  const late = rare.map(({ id }): ItemStat => ({ itemId: id, matches: 3, wins: 1, buyTime: 2400 }));
  const data = { ...world(rare, late), income, matchLength: 2100 };
  const list = published([
    ["Lane", [402, 400, 403, 401]],
    ["Mid", [203, 201]],
    ["Late", [300, 301]],
  ]);
  const authored = buildBase(data, { published: list, sample, style: "gun", authored: true });
  expect(authored?.path.early.slice(0, 4).map(({ itemId }) => itemId)).toEqual([402, 400, 403, 401]);
  const all = allItems(authored?.path ?? { early: [], mid: [], late: [], hyper: [] }).map(({ itemId }) => itemId);
  expect(all).toEqual(expect.arrayContaining([203, 201, 300, 301]));
  expect(authored?.cleanup).toEqual([]);
  // Without it, the items that nobody buys leave.
  const usual = buildBase(data, { published: list, sample, style: "gun" });
  expect(usual?.path.early.map(({ itemId }) => itemId)).not.toEqual(expect.arrayContaining([400, 401, 402, 403]));
});
