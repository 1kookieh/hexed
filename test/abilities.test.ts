import { expect, test } from "vitest";
import { type Level, levelsOf, withoutWaiting } from "../src/core/abilities.ts";

/** The table of the game on 2026-12-24: unlocks at levels 1, 3, 5 and 8, and a point at each other level up to 36. */
const table: Level[] = Array.from({ length: 36 }, (_, index) => {
  const level = index + 1;
  const unlocks = [1, 3, 5, 8].filter((at) => at <= level).length;
  return { level, souls: 0, unlocks, points: level - unlocks };
});

test("each step has the level that pays for it", () => {
  expect(levelsOf([1, 1, 2, 1, 1], table)).toEqual([1, 2, 3, 6, 12]);
  expect(levelsOf([1, 1], [])).toEqual([null, null]);
});

test("an order that unlocks everything first no longer keeps points until level 8", () => {
  const author = [1, 2, 3, 4, 1, 2, 2, 3, 2, 3, 3, 1, 1, 4, 4, 4];
  expect(levelsOf(author, table).slice(0, 6)).toEqual([1, 3, 5, 8, 8, 8]);
  const order = withoutWaiting(author, table);
  expect(order.slice(0, 7)).toEqual([1, 1, 2, 2, 3, 2, 4]);
  expect(levelsOf(order, table).slice(0, 7)).toEqual([1, 2, 3, 4, 5, 7, 8]);
  expect(order.toSorted()).toEqual(author.toSorted());
  expect(levelsOf(order, table).at(-1)).toBe(36);
});

test("an upgrade of a closed ability lets the others pass, and an order that fits does not change", () => {
  expect(withoutWaiting([1, 2, 3, 4, 4, 1, 2], table)).toEqual([1, 1, 2, 2, 3, 4, 4]);
  const good = [1, 1, 2, 3, 1, 4, 1];
  expect(withoutWaiting(good, table)).toEqual(good);
  expect(withoutWaiting([1, 2, 1], [])).toEqual([1, 2, 1]);
});
