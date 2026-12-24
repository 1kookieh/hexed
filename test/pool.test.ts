import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import { type HeroData, liftAgainst, strongestAgainst } from "../src/core/heroData.ts";
import { poolOf } from "../src/core/pool.ts";
import { readPool, writePool } from "../src/data/pool.ts";

/** 10,000 matches of a hero, 2,000 of them against enemy 9. "usual" and "against" are purchases of item 1. */
const heroOf = (id: number, usual: number, against: number | null): HeroData => ({
  hero: { id, name: `Hero ${id}`, className: "", image: null, art: NO_ART, abilities: [] },
  items: new Map(),
  stats: new Map([[1, { itemId: 1, wins: 0, matches: usual, buyTime: 2000 }]]),
  heroTotal: { wins: 5000, matches: 10_000, minBadge: 81, since: 0, until: 1 },
  matchups: new Map([
    [
      9,
      {
        result: { wins: 1000, matches: 2000 },
        items: new Map(against === null ? [] : [[1, { itemId: 1, wins: 0, matches: against, buyTime: 2000 }]]),
      },
    ],
  ]),
});

test("the purchases of all heroes add up, and one with too few to expect does not count", () => {
  const cell = poolOf([heroOf(1, 1000, 300), heroOf(2, 500, 130), heroOf(3, 100, 90)])
    .get(9)
    ?.get(1);
  // 200 and 100 were expected from the first two. The third one should have only 20.
  expect(cell).toEqual({ bought: 430, expected: 300, matches: 4000 });
});

test("a hero whose purchases the API left out counts as a low, and is not dropped", () => {
  expect(
    poolOf([heroOf(1, 1000, 300), heroOf(2, 500, null)])
      .get(9)
      ?.get(1),
  ).toMatchObject({
    bought: 300,
    expected: 300,
  });
});

test("a hero that rarely buys the item follows all heroes, and one that buys it a lot follows itself", () => {
  const pool = new Map([[9, new Map([[1, { bought: 15_000, expected: 10_000, matches: 90_000 }]])]]);
  const rare = { ...heroOf(1, 100, 19), pool };
  // 20 expected purchases of its own, and 10,000 of all heroes that count as 200.
  const everyone = (Math.log(1.5) * 10_000) / 10_200;
  expect(liftAgainst(rare, 1, 9)?.value).toBeCloseTo((Math.log(19 / 20) * 20 + everyone * 200) / 220, 6);
  // Its own 19 purchases of 20 say "less often", so the number shown is the one that supports the result.
  expect(strongestAgainst(rare, 1, [9], 0)).toEqual([{ heroId: 9, ratio: 1.5, matches: 90_000, everyone: true }]);
  const often = { ...heroOf(1, 9000, 1800), pool };
  expect(liftAgainst(often, 1, 9)?.value).toBeLessThan(0.05);
  // Without any purchase against this enemy, all heroes speak. An item that the hero never buys has no answer.
  expect(liftAgainst({ ...heroOf(1, 100, null), pool }, 1, 9)?.everyone).toBe(true);
  expect(liftAgainst(rare, 2, 9)).toBeNull();
  // With 1,800 purchases expected, a missing number is a very low one.
  expect(liftAgainst({ ...often, ...{ matchups: heroOf(1, 9000, null).matchups } }, 1, 9)?.value).toBeLessThan(-3);
});

test("the file gives back the same numbers, and a damaged one gives nothing", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hexed-pool-"));
  try {
    const file = join(folder, "deep", "pool.json");
    expect(await readPool(file)).toBeUndefined();
    const pool = poolOf([heroOf(1, 1000, 300)]);
    await writePool(file, pool);
    expect(await readPool(file)).toEqual(pool);
    await writeFile(file, '{"schema":1,"enemies":[[9,[[1,2,0,3]]]]}');
    expect(await readPool(file)).toBeUndefined();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
