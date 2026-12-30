import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import { type HeroData, liftAgainst, type Matchup } from "../src/core/heroData.ts";
import { LIFT_K } from "../src/core/config.ts";
import { decodeHeroBuild, encodeHeroBuild } from "../src/core/heroBuild.ts";
import { buildMatch } from "../src/core/match.ts";
import type { Pool } from "../src/core/pool.ts";
import { matchBuildSchema } from "../src/core/saved.ts";
import { liftText, matchHeroBuild, teamText } from "../src/core/present.ts";
import { walk } from "../src/core/path.ts";
import type { Assets, BaseBuild, Hero, Item, ItemStat, MatchBuild, Roster } from "../src/core/types.ts";

const hero = (id: number, name: string): Hero => ({
  id,
  name,
  className: name,
  image: null,
  art: NO_ART,
  abilities: [1, 2, 3, 4],
});
const heroes = [hero(1, "Me"), hero(2, "Mirage"), hero(3, "Infernus"), hero(4, "Haze")];
const item = (id: number, tier: number, extra: Partial<Item> = {}): Item => ({
  id,
  tier,
  name: `Item ${id}`,
  className: `i${id}`,
  cost: 1,
  slot: "spirit",
  active: false,
  melee: false,
  counter: true,
  imbue: false,
  components: [],
  image: null,
  ...extra,
});
const stat = (itemId: number, matches: number, buyTime: number, wins = matches / 2): ItemStat => ({
  itemId,
  matches,
  wins,
  buyTime,
});

/** 10,000 matches of the hero. Items 10 to 12 early, 20 to 23 mid, 30 to 31 late. */
const items = [
  ...[10, 11, 12].map((id) => item(id, 1)),
  ...[20, 21, 22, 23].map((id) => item(id, 3)),
  ...[30, 31].map((id) => item(id, 4)),
];
const stats = [
  ...[10, 11, 12].map((id) => stat(id, 2000, 300)),
  stat(20, 5000, 1000),
  stat(21, 1000, 1000),
  stat(22, 1000, 1000),
  stat(23, 900, 1000),
  ...[30, 31].map((id) => stat(id, 2000, 2000)),
];
const world = (changes: Item[] = [], extra: ItemStat[] = []): HeroData => ({
  hero: heroes[0] as Hero,
  items: new Map([...items, ...changes].map((entry) => [entry.id, entry])),
  stats: new Map([...stats, ...extra].map((entry) => [entry.itemId, entry])),
  heroTotal: { wins: 5000, matches: 10_000, minBadge: 81, since: 0, until: 1 },
});
const base: BaseBuild = {
  heroId: 1,
  style: { key: "spirit", name: "Spirit" },
  source: { kind: "computed" },
  path: {
    early: [{ itemId: 10 }, { itemId: 11 }],
    mid: [{ itemId: 20 }, { itemId: 21 }],
    late: [{ itemId: 30 }],
    hyper: [],
  },
  options: { early: [], mid: [{ itemId: 22 }], late: [] },
  situational: [],
  sell: [],
  missing: [],
  abilityOrder: [1, 2, 3, 4],
  core: [20],
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
  cleanup: [],
};
/** 5,000 matches against the enemy, in which every item keeps its usual share except the given ones. */
const matchup = (data: HeroData, ratios: Record<number, number> = {}): Matchup => ({
  result: { wins: 2500, matches: 5000 },
  items: new Map(
    [...data.stats.values()].map((row) => [
      row.itemId,
      { ...row, matches: Math.round((row.matches / 2) * (ratios[row.itemId] ?? 1)) },
    ]),
  ),
});
const run = (data: HeroData, matchups: Record<number, Matchup>, roster: Partial<Roster> = {}) =>
  buildMatch({
    matchId: "7",
    roster: { heroId: 1, enemies: [2, 3, 4], laneEnemies: [], ...roster },
    partial: false,
    base,
    data: { ...data, matchups: new Map(Object.entries(matchups).map(([id, value]) => [Number(id), value])) },
  });
const plain = world();
/** Souls for the five items of the base and nothing else: an answer needs somebody to make room. */
const tight = (data: HeroData, mid = 4): HeroData => ({
  ...data,
  matchLength: 2400,
  income: [
    { time: 0, souls: 0 },
    { time: 300, souls: 2 },
    { time: 1000, souls: mid },
    { time: 2400, souls: 5 },
    { time: 10_000, souls: 5 },
  ],
});
const ids = (list: { itemId: number }[]) => list.map(({ itemId }) => itemId);

test("an answer planned for a long match comes forward, and only the enemies present are named", () => {
  const later: BaseBuild = { ...base, options: { early: [], mid: [], late: [] } };
  later.path = { ...base.path, hyper: [{ itemId: 22 }] };
  const data = { ...plain, matchups: new Map([[2, matchup(plain, { 22: 4 })]]) };
  const roster = { heroId: 1, enemies: [2], laneEnemies: [] };
  const build = buildMatch({ matchId: "7", roster, partial: true, base: later, data });
  // Everybody buys item 20, so the answer comes right after it and ahead of item 21.
  expect(ids(build.path.mid)).toEqual([20, 22, 21]);
  expect(build.path.hyper).toEqual([]);
  // Only enemy 2 is present, so the team number counts its 5,000 matches and no others.
  expect(build.path.mid[1]?.team?.matches).toBe(5000);
});

test("an item that does nothing to the enemies is no answer, however much more it is bought against them", () => {
  const data = world([item(22, 3, { counter: false })]);
  const build = run(data, { 2: matchup(data, { 22: 4 }), 3: matchup(data), 4: matchup(data) });
  expect(build.swaps).toEqual([]);
  expect(ids(build.path.mid)).toEqual([20, 21]);
  expect([...build.options.mid, ...build.situational].filter(({ team }) => team)).toEqual([]);
});

test("an item that players buy more against an enemy replaces the weakest option, with the reason", () => {
  const teams = { 2: matchup(plain, { 22: 2.4 }), 3: matchup(plain, { 22: 1.8 }), 4: matchup(plain) };
  // With souls to spare it is one more item, and nothing leaves.
  const added = run(plain, teams);
  expect(added.swaps).toMatchObject([{ inItemId: 22, later: false }]);
  expect(added.swaps[0]?.outItemId).toBeUndefined();
  expect(ids(added.path.mid)).toEqual([20, 22, 21]);

  const build = run(tight(plain), teams);
  expect(build.swaps).toHaveLength(1);
  expect(build.swaps[0]).toMatchObject({ phase: "mid", outItemId: 21, inItemId: 22, later: false });
  // Each enemy's log is pulled towards zero by its 500 expected purchases. The team ratio multiplies the pulled
  // ratios (2.4 and 1.8 pulled, and 1 for the third enemy), not the raw ones.
  const pulled = 500 / (500 + LIFT_K);
  expect(build.swaps[0]?.team.ratio).toBeCloseTo(Math.exp((Math.log(2.4) + Math.log(1.8)) * pulled), 6);
  expect(build.swaps[0]?.team.matches).toBe(5000);
  expect(ids(build.path.mid)).toEqual([20, 22]);
  expect(build.swaps[0]?.team.top).toHaveLength(2);
  expect(teamText(build.path.mid[1]?.team ?? { ratio: 0, matches: 0 }, [])).toBe(
    "Mostly against hero 2 and hero 3. Bought 2.8x as often against this team (5,000 matches).",
  );
  // The base stays intact, and the item that left is still at hand.
  expect(base.path.mid).toEqual([{ itemId: 20 }, { itemId: 21 }]);
  expect(ids(build.options.mid)).toEqual([21]);
});

test("an item that the base left for the late game does not come back to the mid game and shut the answers out", () => {
  // Ten items are usually bought in the mid game, and the base could only pay for some of them there.
  const many = Array.from({ length: 10 }, (_, i) => item(40 + i, 3));
  const data = world(
    many,
    many.map(({ id }) => stat(id, 2000, 1000)),
  );
  const crowded: BaseBuild = {
    ...base,
    path: {
      early: base.path.early,
      mid: many.slice(0, 7).map(({ id }) => ({ itemId: id })),
      late: [...many.slice(7), item(30, 4)].map(({ id }) => ({ itemId: id })),
      hyper: [],
    },
  };
  const matchups = new Map([[2, matchup(data, { 23: 3 })]]);
  const roster: Roster = { heroId: 1, enemies: [2], laneEnemies: [] };
  const build = buildMatch({ matchId: "7", roster, partial: false, base: crowded, data: { ...data, matchups } });
  expect(build.swaps.map(({ inItemId }) => inItemId)).toEqual([23]);
  expect(ids(build.path.mid)).toContain(23);
  // Every item stays in the phase that the base gave to it.
  const delayed = many.slice(7).map(({ id }) => id);
  expect(ids(build.path.mid).filter((id) => delayed.includes(id))).toEqual([]);
});

test("without a real preference the build is the same as the base", () => {
  const same = matchup(plain, { 22: 1.05 });
  const build = run(plain, { 2: same, 3: same, 4: same });
  expect(build.swaps).toEqual([]);
  expect(ids(build.path.mid)).toEqual(ids(base.path.mid));
});

test("the order in which the enemies are read does not change the build", () => {
  const matchups = { 2: matchup(plain, { 22: 2, 12: 2 }), 3: matchup(plain, { 23: 3 }), 4: matchup(plain, { 31: 2 }) };
  const first = run(plain, matchups);
  expect(first.swaps.length).toBeGreaterThan(1);
  expect(run(plain, matchups, { enemies: [4, 2, 3, 2] })).toEqual(first);
});

test("core items never leave, and a true swap keeps the phase and the tier", () => {
  const strong = matchup(plain, { 22: 3, 23: 3, 31: 3, 12: 3 });
  const build = run(tight(plain), { 2: strong, 3: strong, 4: strong });
  expect(build.path.mid[0]?.itemId).toBe(20);
  expect(build.swaps.some(({ later }) => later)).toBe(false);
  for (const swap of build.swaps.filter(({ outItemId }) => outItemId !== undefined)) {
    expect(plain.items.get(swap.inItemId)?.tier).toBe(plain.items.get(swap.outItemId ?? 0)?.tier);
  }
  expect(new Set(build.swaps.map(({ inItemId }) => inItemId)).size).toBe(build.swaps.length);
});

test("an answer without souls for it goes to Hyper Late, ahead of what was there", () => {
  // Few players buy item 24, and item 30 is too common to leave.
  const data = tight(world([item(24, 3)], [stat(24, 350, 1000), stat(30, 6000, 2000)]));
  const long: BaseBuild = { ...base, path: { ...base.path, hyper: [{ itemId: 31 }] } };
  const matchups = new Map([[2, matchup(data, { 24: 2 })]]);
  const roster = { heroId: 1, enemies: [2], laneEnemies: [] };
  const build = buildMatch({ matchId: "7", roster, partial: false, base: long, data: { ...data, matchups } });
  // Only enemy 2 has data here, so the team number is its 5,000 matches.
  expect(build.swaps).toMatchObject([{ inItemId: 24, phase: "hyper", team: { matches: 5000 } }]);
  expect(ids(build.path.hyper)).toEqual([24, 31]);
});

test("an item that clearly wins less does not enter, and neither does an imbue item without a target", () => {
  const weak = tight(world([], [stat(22, 1000, 1000, 350), stat(21, 1000, 1000, 550), stat(30, 6000, 2000)]));
  const loser = run(weak, { 2: matchup(weak, { 22: 3 }), 3: matchup(weak), 4: matchup(weak) });
  expect(ids(loser.path.mid)).toEqual([20, 21]);
  const imbue = world([item(23, 3, { imbue: "any" })]);
  const build = run(imbue, { 2: matchup(imbue, { 23: 3 }), 3: matchup(imbue), 4: matchup(imbue) });
  expect([...build.swaps]).toEqual([]);
});

test("an answer whose own phase has no room delays a late item, which stays first in Hyper Late", () => {
  // Item 21 is bought too often to leave, so only the late item can make room.
  const data = tight(world([], [stat(21, 6000, 1000), stat(22, 2400, 1000)]), 5);
  const build = run(data, { 2: matchup(data, { 22: 2 }), 3: matchup(data), 4: matchup(data) });
  expect(build.swaps).toMatchObject([{ inItemId: 22, outItemId: 30, later: true, phase: "mid" }]);
  expect(ids(build.path.mid).sort()).toEqual([20, 21, 22]);
  expect(ids(build.path.hyper)).toEqual([30]);
  expect(ids(build.path.late)).toEqual([]);
});

test("the lane decides which answer is stronger, and never shows up in a number", () => {
  const data = world([item(13, 1)], [stat(13, 600, 300)]);
  // With this few purchases, 1.3 times is under the bar, and the lane counts it twice.
  const matchups = { 2: matchup(data, { 13: 1.3 }), 3: matchup(data), 4: matchup(data) };
  expect(run(data, matchups).swaps).toEqual([]);
  const build = run(data, matchups, { laneEnemies: [2] });
  expect(build.swaps).toMatchObject([{ inItemId: 13, phase: "early" }]);
  // The lane doubles the score that picks the item, but the shown team ratio is the plain one: 1.3 pulled by 300 of 500.
  expect(build.swaps[0]?.team.ratio).toBeCloseTo(1.3 ** (300 / (300 + LIFT_K)), 6);
});

test("a small sample is pulled towards zero, and no data is not a preference", () => {
  const rare: Matchup = { result: { wins: 10, matches: 20 }, items: new Map([[22, stat(22, 10, 1000)]]) };
  const small = { ...plain, matchups: new Map([[2, rare]]) };
  const lift = liftAgainst(small, 22, 2);
  expect(lift?.ratio).toBeCloseTo(5);
  expect(lift?.value).toBeLessThan(0.02);
  expect(liftAgainst(small, 22, 3)).toBeNull();
  expect(liftAgainst(small, 999, 2)).toBeNull();
  expect(run(plain, {}).swaps).toEqual([]);
});

/** Item 32 stops bullets and item 33 stops spirit. Few players of the hero buy each of them. */
const defended = (): HeroData =>
  world(
    [item(32, 4, { slot: "vitality" }), item(33, 4, { slot: "vitality" })],
    [stat(32, 150, 2000), stat(33, 900, 2000)],
  );
/** What all heroes do against each of the three enemies: many more purchases of one item, and fewer of the other. */
const everybody = (more: number, less: number): Pool =>
  new Map(
    [2, 3, 4].map((enemy) => [
      enemy,
      new Map([
        [more, { bought: 13_000, expected: 10_000, matches: 200_000 }],
        [less, { bought: 8500, expected: 10_000, matches: 200_000 }],
      ]),
    ]),
  );

test("the defense that this team calls for takes the place of the wrong one, even when the hero rarely buys it", () => {
  const data = { ...defended(), pool: everybody(32, 33) };
  const wrong: BaseBuild = { ...base, path: { ...base.path, late: [{ itemId: 30 }, { itemId: 33 }] }, core: [20, 30] };
  const same = matchup(data);
  const matchups = new Map([2, 3, 4].map((enemy) => [enemy, same]));
  const input = { matchId: "7", roster: { heroId: 1, enemies: [2, 3, 4], laneEnemies: [] }, partial: false };
  const build = buildMatch({ ...input, base: wrong, data: { ...data, matchups } });
  expect(build.swaps).toMatchObject([{ inItemId: 32, outItemId: 33, later: false }]);
  // Each enemy has 75 purchases, so the pooled 1.3x of all heroes pulls its own 1x: three enemies, 200,000 matches.
  expect(build.swaps[0]?.team).toMatchObject({ everyone: true, matches: 200_000 });
  expect(teamText(build.swaps[0]?.team ?? { ratio: 0, matches: 0 }, [])).toBe(
    "Mostly against hero 2 and hero 3. Bought 1.8x as often against this team (200,000 matches, some of other heroes).",
  );
  // Against the opposite team, the base was right.
  const other = buildMatch({ ...input, base: wrong, data: { ...data, matchups, pool: everybody(33, 32) } });
  expect(other.swaps).toEqual([]);
});

test("one strong defense makes room by delaying a late item, and the next one goes to Hyper Late", () => {
  const second = item(34, 4, { slot: "vitality" });
  const start = defended();
  const data: HeroData = {
    ...start,
    items: new Map([...start.items, [34, second]]),
    stats: new Map([...start.stats, [34, stat(34, 140, 2000)]]),
    pool: new Map(
      [2, 3, 4].map((enemy) => [
        enemy,
        new Map(
          [32, 34].map((id) => [id, { bought: id === 32 ? 13_000 : 12_500, expected: 10_000, matches: 200_000 }]),
        ),
      ]),
    ),
  };
  const same = matchup(data);
  const build = run(tight(data), { 2: same, 3: same, 4: same });
  expect(build.swaps).toMatchObject([
    { inItemId: 32, outItemId: 30, later: true },
    { inItemId: 34, phase: "hyper" },
  ]);
  expect(ids(build.path.late)).toEqual([32]);
  expect(ids(build.path.hyper)).toEqual([34, 30]);
});

test("a second answer for a long match never pushes out the first one", () => {
  // Twelve slots, and only item 10 may be sold: Hyper Late has room for one answer.
  const staples = Array.from({ length: 11 }, (_, n) => 50 + n);
  const answers = [40, 41];
  const data: HeroData = {
    ...world(
      [...staples.map((id) => item(id, 3)), ...answers.map((id) => item(id, 4))],
      [...staples.map((id, n) => stat(id, 8000, n < 8 ? 400 : 1900)), ...answers.map((id) => stat(id, 1000, 2000))],
    ),
    matchLength: 2400,
    income: [0, 300, 2400, 10_000].map((time, n) => ({ time, souls: [0, 9, 12, 12][n] ?? 0 })),
  };
  const [early, late] = [staples.slice(0, 8), staples.slice(8)].map((list) => list.map((itemId) => ({ itemId })));
  const full: BaseBuild = {
    ...base,
    path: { early: [{ itemId: 10 }, ...(early ?? [])], mid: [], late: late ?? [], hyper: [] },
  };
  const strong = matchup(data, { 40: 3, 41: 2.5 });
  const matchups = new Map([2, 3, 4].map((id) => [id, strong]));
  const roster = { heroId: 1, enemies: [2, 3, 4], laneEnemies: [] };
  const build = buildMatch({ matchId: "7", roster, partial: false, base: full, data: { ...data, matchups } });
  expect(build.swaps).toMatchObject([{ inItemId: 40, phase: "hyper" }]);
  expect(ids(build.path.hyper)).toEqual([40]);
  // The other one has no slot. The player finds it beside Hyper Late, once, and auto-buy skips it.
  expect(ids(build.counters ?? [])).toEqual([41]);
  expect(build.counters?.[0]?.team?.ratio).toBeGreaterThan(1);
  const rest = [...Object.values(build.options).flat(), ...build.situational, ...Object.values(build.path).flat()];
  expect(ids(rest)).not.toContain(41);
  expect(matchBuildSchema.parse(JSON.parse(JSON.stringify(build)))).toEqual(build);
  const assets: Assets = { heroes, items: [...data.items.values()], abilities: [], ranks: [] };
  const inGame = (from: MatchBuild) =>
    decodeHeroBuild(encodeHeroBuild(matchHeroBuild(from, assets))).categories.map(({ name, optional, mods }) => ({
      name,
      optional,
      ids: ids(mods),
    }));
  expect(inGame(build).slice(-2)).toEqual([
    { name: "Hyper Late", optional: false, ids: [40] },
    { name: "Counters", optional: true, ids: [41] },
  ]);
  // They show up without anything else in Hyper Late too, and a match saved before them has none.
  expect(inGame({ ...build, path: { ...build.path, hyper: [] } }).at(-1)?.name).toBe("Counters");
  // A top tier item of the base for which nothing is sold still ends Hyper Late, before the counters beside it.
  const waiting = { ...full, waiting: [{ itemId: 30 }] };
  const long = buildMatch({ matchId: "7", roster, partial: false, base: waiting, data: { ...data, matchups } });
  expect([long.path, long.swaps, long.sell]).toEqual([build.path, build.swaps, build.sell]);
  expect(ids(long.waiting ?? [])).toEqual([30]);
  expect(matchBuildSchema.parse(JSON.parse(JSON.stringify(long)))).toEqual(long);
  expect(inGame(long).slice(-2)).toEqual([
    { name: "Hyper Late", optional: false, ids: [40, 30] },
    { name: "Counters", optional: true, ids: [41] },
  ]);
  const { counters: _, ...older } = build;
  expect(inGame(matchBuildSchema.parse(older)).at(-1)?.name).toBe("Hyper Late");
});

test("an answer to the enemies is sold after everything else, and never in the phase that buys it", () => {
  // Ten slots of the mid game for nine: item 13 answers the team, and players sell it more often than item 10.
  const rest = Array.from({ length: 7 }, (_, n) => 50 + n);
  const sold = (row: ItemStat, times: number): ItemStat => ({ ...row, sold: times });
  const data = world(
    [item(13, 1), ...rest.map((id) => item(id, 3))],
    [
      sold(stat(10, 2000, 300), 400),
      sold(stat(13, 1500, 900), 900),
      ...rest.map((id) => sold(stat(id, 8000, 1100), 0)),
      sold(stat(20, 5000, 1000), 0),
    ],
  );
  const path = {
    early: [{ itemId: 10 }],
    mid: [{ itemId: 20 }, { itemId: 13 }, ...rest.map((itemId) => ({ itemId }))],
    late: [],
    hyper: [],
  };
  const outs = (from: HeroData): number[] => walk(from, path).trades.map(({ out }) => out);
  expect(walk({ ...data, keep: new Set([13]) }, path)).toMatchObject({ works: true });
  expect(outs({ ...data, keep: new Set([13]) })).toEqual([10]);
  const later = {
    ...path,
    early: [{ itemId: 13 }, { itemId: 10 }],
    mid: path.mid.filter(({ itemId }) => itemId !== 13),
  };
  expect(walk(data, later).trades.map(({ out }) => out)).toEqual([13]);
  expect(walk({ ...data, keep: new Set([13]) }, later).trades.map(({ out }) => out)).toEqual([10]);
});

test("a weapon item that the mains of an ability build do not buy is never an answer", () => {
  const data = world([item(24, 3, { slot: "weapon" })], [stat(24, 2000, 1000)]);
  const strong = matchup(data, { 24: 3 });
  const build = run(data, { 2: strong, 3: strong, 4: strong });
  expect([...build.swaps]).toEqual([]);
});

test("the note always fits the limit of the game", () => {
  const long = heroes.map((entry) => ({ ...entry, name: "A Very Long Hero Name" }));
  const against = [2, 3, 4].map((heroId) => ({ heroId, ratio: 12.34, matches: 1_000_000 }));
  expect(Buffer.byteLength(liftText(against, long))).toBeLessThanOrEqual(240);
});

/** The build of the hero against enemies 2 to 4 with the given base, and the matchups of the enemies. */
const late = (data: HeroData, from: BaseBuild, ratios: Record<number, number>): MatchBuild =>
  buildMatch({
    matchId: "7",
    roster: { heroId: 1, enemies: [2, 3, 4], laneEnemies: [] },
    partial: false,
    base: from,
    data: {
      ...data,
      matchups: new Map([
        [2, matchup(data, ratios)],
        [3, matchup(data)],
        [4, matchup(data)],
      ]),
    },
  });

test("in the late game an answer waits for a staple, and comes before a late item that few people buy", () => {
  const data = world([item(35, 4), item(40, 4)], [stat(35, 6000, 1800), stat(40, 1500, 2100)]);
  const from: BaseBuild = { ...base, path: { ...base.path, late: [{ itemId: 35 }, { itemId: 30 }] } };
  const build = late(data, from, { 40: 3 });
  expect(build.swaps).toMatchObject([{ inItemId: 40, later: false }]);
  expect(ids(build.path.late)).toEqual([35, 40, 30]);
});

test("the component of an item that enters is never the one that is delayed to Hyper Late", () => {
  // Item 31 is the least bought, and item 40 is made of it: only item 30 may wait.
  const data: HeroData = {
    ...world([item(31, 4), item(40, 4, { components: [31], cost: 3 })], [stat(31, 500, 2000), stat(40, 320, 2200)]),
    matchLength: 2400,
    income: [
      { time: 300, souls: 10 },
      { time: 2400, souls: 7 },
      { time: 10_000, souls: 7 },
    ],
  };
  const from: BaseBuild = { ...base, path: { ...base.path, late: [{ itemId: 30 }, { itemId: 31 }] } };
  const build = late(data, from, { 40: 3 });
  expect(build.swaps).toMatchObject([{ inItemId: 40, outItemId: 30, later: true, phase: "late" }]);
  expect(ids(build.path.late)).toEqual([31, 40]);
  expect(ids(build.path.hyper)).toEqual([30]);
});

test("an answer that is a component of a staple stays before it", () => {
  const data = world([item(35, 4, { components: [40] }), item(40, 3)], [stat(35, 6000, 1800), stat(40, 1500, 2100)]);
  const from: BaseBuild = { ...base, path: { ...base.path, hyper: [{ itemId: 35 }] } };
  const build = late(data, from, { 40: 3 });
  expect(build.swaps).toMatchObject([{ inItemId: 40, phase: "hyper" }]);
  expect(ids(build.path.hyper)).toEqual([40, 35]);
  expect(walk(data, build.path).works).toBe(true);
});

test("when every item of a tier is bought more against the enemies, none of them is an answer for that", () => {
  const many = Array.from({ length: 10 }, (_, index) => 40 + index);
  const extra = many.map((id) => stat(id, 1000, 2000));
  const all = world(
    many.map((id) => item(id, 4)),
    extra,
  );
  const against = (ratioOf: (id: number) => number): HeroData => ({
    ...all,
    matchups: new Map(
      [2, 3, 4].map((enemy): [number, Matchup] => [
        enemy,
        {
          result: { ...all.heroTotal, matches: 10_000 },
          items: new Map(
            [...stats, ...extra].map((own) => [
              own.itemId,
              { ...own, matches: own.matches * (many.includes(own.itemId) ? ratioOf(own.itemId) : 1) },
            ]),
          ),
        },
      ]),
    ),
  });
  const input = {
    matchId: "1",
    partial: false,
    base,
    roster: { heroId: 1, enemies: [2, 3, 4], laneEnemies: [] },
  };
  expect(buildMatch({ ...input, data: against(() => 1.3) }).swaps).toEqual([]);
  const [first] = buildMatch({ ...input, data: against((id) => (id === 45 ? 2.2 : 1.3)) }).swaps;
  expect(first?.inItemId).toBe(45);
});

test("enemies outside the player's lane do not cancel a needed early lane counter", () => {
  const data = world([item(12, 1)], [stat(12, 1500, 300)]);
  // Enemy 2 is in the player's lane and strongly calls for item 12; enemies 3 and 4 are in other lanes and avoid it.
  const matchups = {
    2: matchup(data, { 12: 2.2 }),
    3: matchup(data, { 12: 0.4 }),
    4: matchup(data, { 12: 0.4 }),
  };
  const withoutLane = run(data, matchups, { laneEnemies: [] });
  expect(withoutLane.swaps).toEqual([]);
  const withLane = run(data, matchups, { laneEnemies: [2] });
  expect(withLane.swaps.map(({ inItemId }) => inItemId)).toContain(12);
  expect(ids(withLane.path.early)).toContain(12);
  // The team buys it less, so the reason names the enemy of the lane and not that number.
  const [swap] = withLane.swaps;
  expect(swap?.team.ratio).toBeLessThan(1);
  expect(swap && teamText(swap.team, heroes)).toMatch(
    /^Bought more often against Mirage \(\d\.\dx, [\d,]+ matches\)\.$/,
  );
  expect(matchBuildSchema.parse(JSON.parse(JSON.stringify(withLane)))).toEqual(withLane);
});

test("an item that gave its place does not come back as a part of another answer", () => {
  // Item 21 leaves for item 22, and then item 25, which is made of 21, comes in whole.
  const data = world([item(24, 3), item(25, 4, { components: [21] })], [stat(24, 1000, 1000), stat(25, 1500, 2000)]);
  const matchups = { 2: matchup(data, { 24: 3, 25: 2, 21: 0.4 }), 3: matchup(data), 4: matchup(data) };
  const build = run(data, matchups);
  const all = ids([...build.path.early, ...build.path.mid, ...build.path.late, ...build.path.hyper]);
  for (const { outItemId, later } of build.swaps) if (!later && outItemId) expect(all).not.toContain(outItemId);
  expect(new Set(all).size).toBe(all.length);
});

test("an upgrade counter brings its missing component into the path when slots allow", () => {
  const data = world([item(15, 1), item(25, 3, { components: [15] })], [stat(15, 1200, 400), stat(25, 1200, 1000)]);
  const build = run(data, { 2: matchup(data, { 25: 3 }), 3: matchup(data), 4: matchup(data) });
  expect(build.swaps.map(({ inItemId }) => inItemId)).toContain(25);
  expect(ids([...build.path.early, ...build.path.mid])).toEqual(expect.arrayContaining([15, 25]));
});

test("the lane says nothing about an item of the mid game, however early it is bought", () => {
  const data = world([item(24, 2)], [stat(24, 600, 700)]);
  const matchups = { 2: matchup(data, { 24: 1.3 }), 3: matchup(data), 4: matchup(data) };
  expect(run(data, matchups, { laneEnemies: [2] }).swaps).toEqual([]);
  expect(run(data, matchups, { laneEnemies: [2] }).path).toEqual(run(data, matchups).path);
});
