import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import type { HeroData, Matchup } from "../src/core/heroData.ts";
import { buildMatch } from "../src/core/match.ts";
import { allItems, paidFor, usualItems, walk } from "../src/core/path.ts";
import { matchHeroBuild } from "../src/core/present.ts";
import { matchBuildSchema } from "../src/core/saved.ts";
import { answerStrong, strongEnemies } from "../src/core/strong.ts";
import type { Assets, BaseBuild, Hero, Item, ItemStat, MatchBuild } from "../src/core/types.ts";

const hero = (id: number, name: string): Hero => ({
  ...{ id, name, className: name, image: null, art: NO_ART, abilities: [1, 2, 3, 4] },
});
const heroes = [hero(1, "Me"), hero(2, "Mirage"), hero(3, "Infernus"), hero(4, "Haze")];
const item = (id: number, tier: number, extra: Partial<Item> = {}): Item => ({
  ...{ id, tier, name: `Item ${id}`, className: `i${id}`, cost: 800 * tier, slot: "spirit", active: false },
  ...{ melee: false, counter: true, imbue: false, components: [], image: null },
  ...extra,
});
const stat = (itemId: number, matches: number, buyTime: number): ItemStat => ({
  ...{ itemId, matches, wins: matches / 2, buyTime },
});
const items = [
  ...[10, 11].map((id) => item(id, 1)),
  ...[20, 21, 22, 23, 24].map((id) => item(id, 3)),
  ...[30, 31, 32].map((id) => item(id, 4)),
];
const data: HeroData = {
  hero: heroes[0] as Hero,
  items: new Map(items.map((entry) => [entry.id, entry])),
  stats: new Map(
    [
      ...[10, 11].map((id) => stat(id, 5000, 300)),
      stat(20, 6000, 900),
      ...[21, 22, 23, 24].map((id, index) => stat(id, 2000 - 100 * index, 1000 + 60 * index)),
      ...[30, 31, 32].map((id) => stat(id, 2000, 2000)),
    ].map((entry) => [entry.itemId, entry]),
  ),
  heroTotal: { wins: 5000, matches: 10_000, minBadge: 81, since: 0, until: 1 },
};
const list = (...ids: number[]) => ids.map((itemId) => ({ itemId }));
const base: BaseBuild = {
  ...{ heroId: 1, style: { key: "spirit", name: "Spirit" }, source: { kind: "computed" } },
  path: { early: list(10, 11), mid: list(20, 21, 22), late: list(30), hyper: [] },
  options: { early: [], mid: list(24), late: [] },
  ...{ situational: list(31), sell: [], missing: [], abilityOrder: [1, 2, 3, 4], core: [20], cleanup: [] },
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
};
/** Every item keeps its usual share against an enemy, except the given ones. */
const matchup = (ratios: Record<number, number> = {}): Matchup => ({
  result: { wins: 2500, matches: 5000 },
  items: new Map(
    [...data.stats.values()].map((row) => [
      row.itemId,
      { ...row, matches: Math.round((row.matches / 2) * (ratios[row.itemId] ?? 1)) },
    ]),
  ),
});
const against = (ratios: Record<number, Record<number, number>>): HeroData => ({
  ...data,
  matchups: new Map([2, 3, 4].map((id) => [id, matchup(ratios[id])])),
});
const { path, options, situational, sell } = base;
const started: MatchBuild = {
  ...{ heroId: 1, path, options, situational, sell },
  ...{ matchId: "7", enemies: [2, 3, 4], laneEnemies: [], base, swaps: [], partial: false },
  scope: { minBadge: 81, since: 0, until: 1 },
};
const ids = (entries: readonly { itemId: number }[]): number[] => entries.map(({ itemId }) => itemId);

test("an enemy is strong from a quarter more souls or a clear lead in kills", () => {
  const souls = new Map([1, 2, 3, 4, 5, 6].map((id) => [id, 10_000]));
  expect(strongEnemies(souls, [2, 3, 4])).toEqual([]);
  expect(strongEnemies(new Map([...souls, [4, 14_000]]), [2, 3, 4])).toEqual([4]);
  // Even with equal souls, an enemy with >= 5 kills and >= 2x the match average is strong.
  const kills = new Map([1, 2, 3, 4, 5, 6].map((id) => [id, 1]));
  expect(strongEnemies(souls, [2, 3, 4], kills)).toEqual([]);
  expect(strongEnemies(souls, [2, 3, 4], new Map([...kills, [3, 4]]))).toEqual([]);
  expect(strongEnemies(souls, [2, 3, 4], new Map([...kills, [3, 5]]))).toEqual([3]);
  // In a bloody late game (high average kills), 8 kills is not enough on its own, while 13 is >= 2x the mean.
  const lateKills = new Map([1, 2, 3, 4, 5, 6].map((id) => [id, 5]));
  expect(strongEnemies(souls, [2, 3, 4], new Map([...lateKills, [3, 8]]))).toEqual([]);
  expect(strongEnemies(souls, [2, 3, 4], new Map([...lateKills, [3, 13]]))).toEqual([3]);
  // The own side does not count as an enemy, and nothing read is nobody strong.
  expect(strongEnemies(new Map([...souls, [1, 20_000]]), [2, 3, 4])).toEqual([]);
  expect(strongEnemies(new Map(), [2, 3, 4])).toEqual([]);
});

describe("a strong enemy", () => {
  test("makes a planned answer the next purchase, and nothing leaves", () => {
    const next = answerStrong(started, against({ 4: { 22: 1.6 } }), [4], 1500);
    expect(ids(next.path.mid)).toEqual([22, 20, 21]);
    expect(next.swaps).toMatchObject([{ inItemId: 22, strong: [4], sooner: true, later: false }]);
    expect(next.swaps[0]?.team.lane?.map(({ heroId }) => heroId)).toEqual([4]);
    expect(next.strong).toEqual([4]);
  });

  test("brings a new answer in the place of an item that few buy, never of a core one", () => {
    const next = answerStrong(started, against({ 4: { 23: 1.8 } }), [4], 1500);
    expect(ids(next.path.mid)).toEqual([23, 20, 21]);
    expect(ids(next.path.hyper)).toEqual([22]);
    expect(next.swaps).toMatchObject([{ inItemId: 23, outItemId: 22, later: true, strong: [4] }]);
    expect(next.swaps[0]?.sooner).toBeUndefined();
    expect(matchBuildSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });

  test("changes nothing that is already paid for", () => {
    const next = answerStrong(started, against({ 4: { 22: 1.6 } }), [4], 1600 + 2 * 2400);
    expect(ids(next.path.mid)).toEqual([20, 21, 22]);
    expect(next.path).toBe(started.path);
    // With the whole mid game paid, the answer is the next purchase of the late game.
    const late = answerStrong(started, against({ 4: { 23: 1.8 } }), [4], 1600 + 3 * 2400);
    expect([ids(late.path.mid), ids(late.path.late), ids(late.path.hyper)]).toEqual([[20, 21, 22], [23], [30]]);
  });

  test("counts once, and one that no item answers leaves the build alone", () => {
    const world = against({ 3: { 24: 1.05 }, 4: { 22: 1.6 } });
    const next = answerStrong(started, world, [4], 1500);
    expect(answerStrong(next, world, [4], 4000).path).toBe(next.path);
    const other = answerStrong(next, world, [3], 1500);
    expect([other.path === next.path, other.strong]).toEqual([true, [3, 4]]);
  });

  test("is no reason for an item that the rest of the team makes worse", () => {
    const world = against({ 2: { 23: 0.4 }, 3: { 23: 0.4 }, 4: { 23: 1.3 } });
    expect(answerStrong(started, world, [4], 1500).path).toBe(started.path);
  });

  test("is told in the notes and in the first text of the build", () => {
    const next = answerStrong(started, against({ 4: { 23: 1.8 } }), [4], 1500);
    const assets: Assets = { heroes, items, abilities: [], ranks: [] };
    const { categories, description } = matchHeroBuild(next, assets);
    const changes = "Haze is strong in this match. Changed for this match: Item 23 (before Item 22).";
    expect(categories[0]?.description).toContain(`${changes} First 10 min. In your lane,`);
    expect(description).toContain(changes);
    const note = (id: number) => categories.flatMap(({ mods }) => mods).find(({ itemId }) => itemId === id)?.note;
    expect(note(23)).toMatch(
      /^Added for this match, before Item 22\. Haze is strong in this match\. Bought more often/,
    );
    expect(note(22)).toMatch(/^Later in this match, because Item 23 comes first\./);
    expect(note(20)).toMatch(/^Core item of this build: do not sell it\./);
    // A cheap one can give its place to a better item, so its note promises nothing.
    const sold = matchHeroBuild({ ...next, sell: [20] }, assets).categories.flatMap(({ mods }) => mods);
    expect(sold.find(({ itemId }) => itemId === 20)?.note).not.toContain("do not sell");
  });

  test("never breaks a build, whoever is strong and whatever is paid", () => {
    const ratio = fc.double({ min: 0.3, max: 3, noNaN: true });
    const row = fc.dictionary(fc.constantFrom("10", "20", "21", "22", "23", "24", "30", "31", "32"), ratio);
    fc.assert(
      fc.property(fc.tuple(row, row, row), fc.subarray([2, 3, 4]), fc.nat(30_000), ([a, b, c], strong, souls) => {
        const world = against({ 2: a, 3: b, 4: c });
        const roster = { heroId: 1, enemies: [2, 3, 4], laneEnemies: [] };
        const from = buildMatch({ matchId: "7", roster, partial: false, base, data: world });
        const next = answerStrong(from, world, strong, souls);
        const all = ids(allItems(next.path));
        expect(new Set(all).size).toBe(all.length);
        expect(all).toContain(20);
        const paid = paidFor(world, usualItems(from.path), souls);
        for (const step of ["early", "mid", "late"] as const) {
          const kept = ids(from.path[step]).filter((id) => paid.has(id));
          expect(ids(next.path[step]).slice(0, kept.length)).toEqual(kept);
        }
        const added = next.swaps.filter((swap) => !from.swaps.includes(swap));
        expect(added.length).toBeLessThanOrEqual(2);
        for (const swap of added) expect(all).toContain(swap.inItemId);
        const keep = new Set(next.swaps.map(({ inItemId }) => inItemId));
        if (walk({ ...world, keep }, from.path).works) expect(walk({ ...world, keep }, next.path).works).toBe(true);
        const extra = [...Object.values(next.options).flat(), ...next.situational, ...(next.waiting ?? [])];
        expect(ids(extra).filter((id) => all.includes(id))).toEqual([]);
        expect(matchBuildSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
      }),
      { numRuns: 300 },
    );
  });
});
