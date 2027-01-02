import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import { companions, otherStyles, rankCandidates } from "../src/core/base.ts";
import { MIN_BUILD_PLAYERS } from "../src/core/config.ts";
import { type HeroData, joinPurchases, suitsStyle } from "../src/core/heroData.ts";
import { chosenBase, isClearBase, isTwin, readStyle, slotKey, styleOf } from "../src/core/style.ts";
import type { BaseBuild, Item, ItemStat, PublishedBuild, Style, StyleKey } from "../src/core/types.ts";
import { fillFromLowerRanks, mergeBases } from "../src/main/store.ts";

interface Fixture {
  items: Omit<Item, "className" | "active" | "image">[];
  heroes: {
    id: number;
    name: string;
    abilities: number[];
    builds: {
      buildId: number;
      wins: number;
      matches: number;
      players: number;
      categories: { name: string; optional: boolean; items: number[] }[];
    }[];
  }[];
}
const { items, heroes } = JSON.parse(
  await readFile(new URL("./fixtures/styles.json", import.meta.url), "utf8"),
) as Fixture;

const NAMES: Record<StyleKey, "Gun" | "Spirit" | "Melee" | "Tank" | "Support"> = {
  gun: "Gun",
  spirit: "Spirit",
  melee: "Melee",
  tank: "Tank",
  support: "Support",
};
const DAY_S = 86_400;

function dataOf(hero: Fixture["heroes"][number]): HeroData {
  return {
    hero: { id: hero.id, name: hero.name, className: hero.name, image: null, art: NO_ART, abilities: hero.abilities },
    items: new Map(items.map((item) => [item.id, { ...item, className: "", active: false, image: null }])),
    stats: new Map(),
    heroTotal: { wins: 0, matches: 0, minBadge: 81, since: 0, until: 0 },
  };
}

/** Styles of a hero in the fixture: the first one, and the first build of each other style, most played first. */
function styles(name: string): { first: Style; others: { key: StyleKey; buildId: number; style: Style }[] } {
  const hero = heroes.find((entry) => entry.name === name);
  if (!hero) throw new Error(name);
  const data = dataOf(hero);
  const candidates = hero.builds.map(({ categories, ...build }) => {
    const published: PublishedBuild = {
      heroId: hero.id,
      buildId: build.buildId,
      name: "",
      abilityOrder: [],
      categories: categories.map((entry) => ({ ...entry, mods: entry.items.map((itemId) => ({ itemId })) })),
    };
    return { ...build, published };
  });
  const style = ({ published }: (typeof candidates)[number]): Style =>
    styleOf(
      published.categories
        .filter(({ optional }) => !optional)
        .flatMap(({ mods }) => mods.flatMap(({ itemId }) => data.items.get(itemId) ?? [])),
    );
  const [best] = rankCandidates(candidates.filter(({ players }) => players >= MIN_BUILD_PLAYERS));
  if (!best) throw new Error("no candidate");
  const first = style(best);
  return {
    first,
    others: otherStyles(data, first.key, candidates).map(({ key, candidates: group }) => {
      const [top] = group;
      if (!top) throw new Error("an empty style");
      return { key, buildId: top.buildId, style: style(top) };
    }),
  };
}

test("heroes played with guns and without them have both styles, in real data", () => {
  const calico = styles("Calico");
  expect(calico.first.name).toBe("Melee");
  expect(calico.others.map(({ style }) => style.name)).toContain("Gun");
  const rem = styles("Rem");
  expect(rem.first.name).toBe("Spirit");
  // The best result among the gun builds, and not the most used one, which loses 60% of its matches.
  expect(rem.others[0]).toMatchObject({ buildId: 1069999, style: { name: "Gun" } });
});

test("a hero that everybody plays in one way has one style", () => {
  expect(styles("Seven").others).toEqual([]);
});

const statOf = (itemId: number, matches: number): ItemStat => ({
  itemId,
  wins: 0,
  matches,
  buyTime: 0,
});
const item = (id: number, slot: Item["slot"], cost: number, melee = false, support = false): Item => ({
  id,
  className: "",
  name: "",
  tier: 1,
  cost,
  slot,
  active: false,
  melee,
  ...(support ? { support: true } : {}),
  counter: true,
  imbue: false,
  components: [],
  image: null,
});

test("a build of another style takes an item of a foreign kind only when most of its players buy it", () => {
  const kinds = [
    item(1, "weapon", 800),
    item(2, "spirit", 800),
    item(3, "vitality", 800, true),
    item(4, "vitality", 800),
    item(5, "weapon", 1600, true),
  ];
  const data = (share: number, isOther: boolean): HeroData => {
    const bought = { matches: 100, stats: new Map(kinds.map(({ id }) => [id, statOf(id, share)])) };
    const base = dataOf({ id: 1, name: "Hero", abilities: [], builds: [] });
    // Without mains, the players of the build are both groups.
    return {
      ...base,
      items: new Map(kinds.map((kind) => [kind.id, kind])),
      mains: isOther ? bought : { ...bought },
      path: bought,
    };
  };
  const kept = (style: StyleKey, share: number, isOther = true): number[] =>
    kinds.filter((kind) => suitsStyle(data(share, isOther), style, kind)).map(({ id }) => id);
  expect(kept("gun", 29)).toEqual([1, 4]);
  expect(kept("spirit", 29)).toEqual([2, 4]);
  expect(kept("melee", 29)).toEqual([2, 3, 4, 5]);
  expect(kept("tank", 29)).toEqual([1, 2, 3, 4, 5]);
  expect(kept("gun", 50)).toEqual([1, 2, 3, 4, 5]);
  // The mains of a hero and the players of the build are two groups that agree.
  expect(kept("gun", 29, false)).toEqual([1, 2, 3, 4, 5]);
});

test("gun, spirit, melee and tank are read from where the souls go", () => {
  expect(styleOf([item(1, "weapon", 800), item(2, "spirit", 200)])).toEqual({ key: "gun", name: "Gun" });
  expect(styleOf([item(1, "weapon", 200), item(2, "spirit", 800)])).toEqual({ key: "spirit", name: "Spirit" });
  // A melee item is a melee build from a third of the damage souls, although the store sells it as a gun.
  expect(styleOf([item(1, "weapon", 300, true), item(2, "weapon", 700)]).key).toBe("melee");
  expect(styleOf([item(1, "weapon", 290, true), item(2, "weapon", 710)]).key).toBe("gun");
  // A tank buys vitality: 55% of the souls, and no kind of damage stands out.
  expect(readStyle([item(1, "weapon", 400), item(2, "spirit", 400), item(3, "vitality", 1000)])).toMatchObject({
    key: "tank",
    name: "Tank",
    isClear: true,
  });
  expect(readStyle([item(1, "weapon", 400), item(2, "spirit", 400), item(3, "vitality", 900)])).toMatchObject({
    key: "gun",
    isClear: false,
  });
  expect(styleOf([item(1, "weapon", 800), item(2, "spirit", 200), item(3, "vitality", 9000)])).toEqual({
    key: "gun",
    name: "Gun",
  });
  expect(styleOf([])).toEqual({ key: "gun", name: "Gun" });
});

test("a clear tank is offered as another style with enough matches, and a style with under 300 matches is not offered", () => {
  const hero = heroes[0];
  if (!hero) throw new Error("no hero");
  const data = dataOf(hero);
  const ofSlot = (slot: Item["slot"], count: number): number[] =>
    items
      .filter((entry) => entry.slot === slot && !entry.melee)
      .slice(0, count)
      .map(({ id }) => id);
  const built = (buildId: number, ids: number[], matches: number) => ({
    buildId,
    matches,
    wins: matches / 2,
    published: {
      heroId: hero.id,
      buildId,
      name: "",
      abilityOrder: [],
      categories: [{ name: "Early", optional: false, mods: ids.map((itemId) => ({ itemId })) }],
    } as PublishedBuild,
  });
  expect(otherStyles(data, "gun", [built(1, ofSlot("vitality", 8), 500)]).map(({ key }) => key)).toEqual(["tank"]);
  expect(otherStyles(data, "gun", [built(2, ofSlot("spirit", 8), 200)])).toEqual([]);
  const spirit = otherStyles(data, "gun", [built(2, ofSlot("spirit", 8), 200), built(3, ofSlot("spirit", 8), 200)]);
  expect(spirit.map(({ key }) => key)).toEqual(["spirit"]);
});

test("support is read from ally-healing/barrier share, tolerates higher spirit overlap, and slotKey distinguishes ability focuses", () => {
  const heal = item(1, "vitality", 1600, false, true);
  const spiritItem = item(2, "spirit", 8400);
  expect(readStyle([heal, spiritItem])).toEqual({ key: "support", name: "Support", isClear: true });
  expect(readStyle([item(1, "vitality", 1000, false, true), item(2, "spirit", 9000)]).key).toBe("spirit");

  const costs = new Map(range(1, 40).map((id) => [id, { cost: 100 }]));
  const sup = base("support", 10, range(1, 20));
  const spClose = base("spirit", 10, range(8, 27)); // 13 of 20 = 65% shared (< 72% for support/spirit).
  const spTooClose = base("spirit", 10, range(6, 25)); // 15 of 20 = 75% shared (> 72%).
  expect(isTwin(sup, spClose, costs)).toBe(false);
  expect(isTwin(sup, spTooClose, costs)).toBe(true);

  const shot: BaseBuild = { ...base("spirit", 10), focus: 101 };
  const owl: BaseBuild = { ...base("spirit", 10), focus: 104 };
  expect(slotKey(shot)).toBe("spirit:101");
  expect(slotKey(owl)).toBe("spirit:104");
  expect(chosenBase([shot, owl], "spirit:104")).toBe(owl);
  expect(chosenBase([shot, owl], "spirit")).toBe(shot);
});

const pathOf = (ids: number[]): BaseBuild["path"] => ({
  early: ids.map((itemId) => ({ itemId })),
  mid: [],
  late: [],
  hyper: [],
});
/** A base of one style, with a sample that ends on the given day. */
const base = (key: StyleKey, day: number, ids: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]): BaseBuild => ({
  heroId: 1,
  style: { key, name: NAMES[key] },
  source: { kind: "computed" },
  path: pathOf(ids),
  options: { early: [], mid: [], late: [] },
  situational: [],
  sell: [],
  missing: [],
  abilityOrder: [],
  core: [],
  cleanup: [],
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: day * DAY_S },
});
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test("two bases are twins when more than 55% of the souls of the smaller one are shared", () => {
  const items = new Map(range(1, 40).map((id) => [id, { cost: 100 }]));
  const first = base("gun", 10, range(1, 20));
  const atLimit = base("spirit", 10, range(10, 29)); // 11 of 20.
  const above = base("spirit", 10, range(9, 28)); // 12 of 20.
  expect(isTwin(first, atLimit, items)).toBe(false);
  expect(isTwin(first, above, items)).toBe(true);
  expect(isTwin(above, first, items)).toBe(true);
});

test("an item of another kind enters when the players of the style buy it, and one author alone is not enough", () => {
  const [melee, gun] = [item(1, "weapon", 1600, true), item(3, "weapon", 800)];
  const kept = (own: number, mains: number, builds?: number): number[] => {
    const group = (share: number) => ({ matches: 100, stats: new Map([1, 3].map((id) => [id, statOf(id, share)])) });
    const data: HeroData = {
      ...dataOf({ id: 1, name: "Hero", abilities: [], builds: [] }),
      items: new Map([melee, gun].map((kind) => [kind.id, kind])),
      mains: group(mains),
      path: { ...group(own), ...(builds ? { builds } : {}) },
    };
    return [melee, gun].filter((kind) => suitsStyle(data, "gun", kind)).map(({ id }) => id);
  };
  // Most mains play melee, and the players of the gun builds do not buy the item.
  expect(kept(20, 90)).toEqual([3]);
  expect(kept(20, 90, 3)).toEqual([3]);
  // A mixed build: several authors agree, or the mains buy it too.
  expect(kept(40, 10, 3)).toEqual([1, 3]);
  expect(kept(40, 30)).toEqual([1, 3]);
  expect(kept(40, 10)).toEqual([3]);
});

test("a tank with one or two melee items is not a melee build, and a finished build needs a quarter of its kind", () => {
  expect(styleOf([item(1, "vitality", 700, true), item(2, "weapon", 800), item(3, "vitality", 8500)]).key).toBe("tank");
  const kinds = [item(1, "spirit", 2400), item(2, "spirit", 100), item(3, "weapon", 500), item(4, "vitality", 7000)];
  const items = new Map(kinds.map((kind) => [kind.id, kind]));
  expect(isClearBase(base("spirit", 10, [1, 2, 3, 4]), items)).toBe(true);
  expect(isClearBase(base("spirit", 10, [1, 3, 4]), items)).toBe(false);
  expect(isClearBase(base("gun", 10, [1, 2, 3, 4]), items)).toBe(false);
});

test("the base for a style the player asked for, or the main one when nothing is asked", () => {
  const [gun, spirit, melee] = [base("gun", 10), base("spirit", 10), base("melee", 10)];
  const all = [gun, spirit, melee];
  expect(chosenBase(all, undefined)).toBe(gun);
  expect(chosenBase(all, "gun")).toBe(gun);
  expect(chosenBase(all, "melee")).toBe(melee);
  // Versions up to 1.5 asked for "other": the first style without guns.
  expect(chosenBase(all, "other")).toBe(spirit);
  // A style that is gone gives the first style without guns, and a gun build when there is none.
  expect(chosenBase([gun, spirit], "tank")).toBe(spirit);
  expect(chosenBase([gun], "spirit")).toBe(gun);
  expect(chosenBase([gun], "other")).toBe(gun);
  expect(chosenBase([], "gun")).toBeUndefined();
});

test("a hero keeps at most three styles, without a repeated style, a twin, or a base older than seven days", () => {
  const gun = base("gun", 10, range(1, 10));
  const spirit = base("spirit", 10, range(11, 20));
  const melee = base("melee", 10, range(21, 30));
  const tank = base("tank", 10, range(31, 40));
  const items = new Map(range(1, 40).map((id) => [id, { cost: 100 }]));

  // At most three: the tank of the old result does not fit next to the gun, the spirit and the melee.
  const full = mergeBases(
    [{ heroId: 1, build: gun, others: [tank] }],
    [{ heroId: 1, build: gun, others: [spirit, melee] }],
    items,
  );
  expect(full[0]).toMatchObject({ others: [spirit, melee] });

  // No repeated style: the spirit of the new run replaces the old one.
  const fresh = base("spirit", 12, range(11, 20));
  const repeated = mergeBases(
    [{ heroId: 1, build: gun, others: [spirit] }],
    [{ heroId: 1, build: gun, others: [fresh] }],
    items,
  );
  expect(repeated[0]).toMatchObject({ others: [fresh] });

  // No twin: a melee that shares every item with the gun is the same build with another name.
  const twin = mergeBases(
    [{ heroId: 1, build: gun, others: [base("melee", 10, range(1, 10))] }],
    [{ heroId: 1, build: gun }],
    items,
  );
  expect(twin[0]).not.toHaveProperty("others");

  // Seven days: the spirit from four days ago stays, and the melee from two days ago leaves.
  const aged = mergeBases(
    [{ heroId: 1, build: gun, others: [base("spirit", 4, range(11, 20)), base("melee", 2, range(21, 30))] }],
    [{ heroId: 1, build: base("gun", 10, range(1, 10)) }],
    items,
  );
  expect(aged[0]).toMatchObject({ others: [{ style: { key: "spirit" } }] });
});

test("a base for another ability stays some days too, but never next to itself, nor after the rules change", () => {
  const items = new Map(range(1, 40).map((id) => [id, { cost: 100 }]));
  const about = (ability: number, focus?: number): BaseBuild => ({
    ...base("spirit", 10, range(1, 10)),
    abilityOrder: Array.from({ length: 4 }, () => ability),
    ...(focus === undefined ? {} : { focus }),
  });
  const old = [{ heroId: 1, build: about(101, 101), others: [about(104, 104)] }];
  const [kept] = mergeBases(old, [{ heroId: 1, build: about(101) }], items);
  expect(kept).toMatchObject({ build: { abilityOrder: [101, 101, 101, 101] }, others: [{ focus: 104 }] });
  expect(kept && "others" in kept && kept.others).toHaveLength(1);
  // The only build of yesterday is one of the two of today.
  const [split] = mergeBases([{ heroId: 1, build: about(101) }], old, items);
  expect(split).toEqual(old[0]);
  const [changed] = mergeBases(old, [{ heroId: 1, build: about(101) }], items, false);
  expect(changed).not.toHaveProperty("others");
});

test("missing builds at a high rank come from the closest lower rank without merging builds already present", () => {
  const items = new Map(range(1, 40).map((id) => [id, { cost: 100 }]));
  const atRank = (key: StyleKey, minBadge: number, ids: number[], extra: Partial<BaseBuild> = {}): BaseBuild => ({
    ...base(key, 10, ids),
    sample: { wins: 50, matches: 100, minBadge, since: 0, until: 10 * DAY_S },
    ...extra,
  });

  // Hero 1 has Gun at 111; Spirit is missing at 111 but exists at 101 and 81; Melee only exists at 81.
  const gun111 = atRank("gun", 111, range(1, 10));
  const gun101 = atRank("gun", 101, range(1, 10));
  const spirit101 = atRank("spirit", 101, range(11, 20));
  const spirit81 = atRank("spirit", 81, range(11, 20));
  const melee81 = atRank("melee", 81, range(21, 30));
  const tank61 = atRank("tank", 61, range(31, 40));

  const filled = fillFromLowerRanks(
    [{ heroId: 1, build: gun111 }],
    [
      [{ heroId: 1, build: gun101, others: [spirit101] }],
      [{ heroId: 1, build: spirit81, others: [melee81] }],
      [{ heroId: 1, build: tank61 }],
    ],
    items,
  );
  // Keeps Gun strictly from 111, takes Spirit from 101 (not 81), Melee from 81, and Tank from 61 (no 3-build cap).
  expect(filled[0]).toEqual({ heroId: 1, build: gun111, others: [spirit101, melee81, tank61] });

  // Hero with 3 builds at Phantom+ (two Gun focuses + Spirit) still gets Melee from Oracle+ (Drifter case).
  const drifterG1 = atRank("gun", 91, range(1, 10), { focus: 201, abilityOrder: [201, 201, 201, 201] });
  const drifterSp = atRank("spirit", 91, range(11, 20));
  const drifterG2 = atRank("gun", 91, range(21, 30), { focus: 202, abilityOrder: [202, 202, 202, 202] });
  const drifterMe = atRank("melee", 81, range(31, 40));
  const [drifter] = fillFromLowerRanks(
    [
      {
        heroId: 64,
        build: { ...drifterG1, heroId: 64 },
        others: [
          { ...drifterSp, heroId: 64 },
          { ...drifterG2, heroId: 64 },
        ],
      },
    ],
    [[{ heroId: 64, build: { ...drifterMe, heroId: 64 } }]],
    items,
  );
  expect(drifter).toEqual({
    heroId: 64,
    build: { ...drifterG1, heroId: 64 },
    others: [
      { ...drifterSp, heroId: 64 },
      { ...drifterG2, heroId: 64 },
      { ...drifterMe, heroId: 64 },
    ],
  });

  // Same-style focus variant: 111 has single Spirit (maxing 101), 91 has Spirit:101 and Spirit:104.
  const spiritMain111 = atRank("spirit", 111, range(1, 10), { abilityOrder: [101, 101, 101, 101] });
  const spiritA91 = atRank("spirit", 91, range(1, 10), { focus: 101, abilityOrder: [101, 101, 101, 101] });
  const spiritB91 = atRank("spirit", 91, range(11, 20), { focus: 104, abilityOrder: [104, 104, 104, 104] });
  const [withFocus] = fillFromLowerRanks(
    [{ heroId: 2, build: { ...spiritMain111, heroId: 2 } }],
    [[{ heroId: 2, build: { ...spiritA91, heroId: 2 }, others: [{ ...spiritB91, heroId: 2 }] }]],
    items,
  );
  expect(withFocus).toMatchObject({
    heroId: 2,
    build: { focus: 101, sample: { minBadge: 111 } },
    others: [{ focus: 104, sample: { minBadge: 91 } }],
  });

  // Single-focus same style at a lower rank never duplicates the high rank's build even if ability orders differ.
  const single81 = atRank("spirit", 81, range(11, 20), { abilityOrder: [104, 104, 104, 104] });
  const [noDup] = fillFromLowerRanks(
    [{ heroId: 3, build: { ...spiritMain111, heroId: 3 } }],
    [[{ heroId: 3, build: { ...single81, heroId: 3 } }]],
    items,
  );
  expect(noDup).toEqual({ heroId: 3, build: { ...spiritMain111, heroId: 3 } });

  // Hero missing completely at 111 (reason only) is filled from the closest lower rank without duplicating IDs.
  const missingHero = fillFromLowerRanks(
    [{ heroId: 4, reason: "Too few matches" }],
    [[{ heroId: 4, build: { ...gun101, heroId: 4 } }], [{ heroId: 4, build: { ...spirit81, heroId: 4 } }]],
    items,
  );
  expect(missingHero).toHaveLength(1);
  expect(missingHero[0]).toEqual({
    heroId: 4,
    build: { ...gun101, heroId: 4 },
    others: [{ ...spirit81, heroId: 4 }],
  });
});

test("a base joins the builds that play in the same way, and each one weighs the root of its matches", () => {
  const hero = { id: 1, name: "Hero", abilities: [], builds: [] };
  const data = dataOf(hero);
  const guns = items.filter(({ slot, melee }) => slot === "weapon" && !melee).map(({ id }) => id);
  const spirit = items.filter(({ slot, melee }) => slot === "spirit" && !melee).map(({ id }) => id);
  const built = (buildId: number, ids: readonly number[], matches: number, wins = matches / 2) => ({
    buildId,
    matches,
    wins,
    published: {
      heroId: hero.id,
      buildId,
      name: "",
      abilityOrder: [],
      categories: [{ name: "Early", optional: false, mods: ids.map((itemId) => ({ itemId })) }],
    } as PublishedBuild,
  });
  const lead = built(1, guns.slice(0, 10), 1000);
  const stats = new Map(guns.slice(0, 10).map((id) => [id, statOf(id, 900)]));
  const others = [
    built(2, guns.slice(0, 11), 500),
    built(3, guns.slice(1, 10), 2000),
    built(4, guns.slice(10, 20), 3000), // Another way to play with guns.
    built(5, spirit.slice(0, 10), 3000),
    built(6, guns.slice(0, 10), 2000, 700), // Clearly loses.
    built(7, guns.slice(0, 10), 50),
  ];
  expect(companions(data, "gun", { ...lead, stats }, [lead, ...others]).map(({ buildId }) => buildId)).toEqual([3, 2]);

  const group = (matches: number, id: number) => ({ matches, stats: new Map([[id, statOf(id, matches)]]) });
  const both = joinPurchases([group(900, 1), group(100, 2)]);
  expect(both).toMatchObject({ matches: 1000, builds: 2 });
  // 30 to 10, and not 900 to 100.
  expect(both.stats.get(1)?.matches).toBeCloseTo(750);
  expect(both.stats.get(2)?.matches).toBeCloseTo(250);
});
