import { expect, test } from "vitest";
import { MAX_RISING, MIN_META_MATCHES, TOP_META } from "../src/core/config.ts";
import { markOf, risingBuilds, type Span } from "../src/core/rising.ts";
import type { BaseBuild, BaseResult } from "../src/core/types.ts";

type Row = {
  heroId: number;
  buildId: number;
  wins: number;
  matches: number;
  minBadge: number;
  since: number;
  until: number;
};
const span = (total: number, builds: Record<number, number>, days = 7, heroId = 1): Span<Row> => ({
  days,
  heroes: new Map([[heroId, { matches: total }]]),
  builds: Object.entries(builds).map(([id, matches]) => ({
    ...{ heroId, buildId: Number(id), matches, wins: 0 },
    ...{ minBadge: 81, since: 0, until: 0 },
  })),
});
const none: ReadonlySet<number> = new Set();
const ids = (month: Span<Row>, recent: Span<Row>[], known = none): number[] =>
  risingBuilds(1, { month, recent }, known).map(({ buildId }) => buildId);

test("a build is on the rise when its share grew against the days before, even when it loses", () => {
  // Build 1 went from 1% to 10%. Build 2 has the same 10% as always, and build 3 fell.
  const month = span(10_000, { 1: 280, 2: 1000, 3: 2000 });
  const week = span(2000, { 1: 200, 2: 200, 3: 100 });
  const [first, ...others] = risingBuilds(1, { month, recent: [week] }, none);
  expect(others).toEqual([]);
  expect(first).toMatchObject({ buildId: 1, wins: 0, rise: { now: 0.1, before: 0.01 } });
});

test("a build that came out in the last days counts, also when the month does not list it", () => {
  expect(ids(span(10_000, { 1: 100 }), [span(2000, { 1: 100 })])).toEqual([1]);
  const [found] = risingBuilds(1, { month: span(10_000, {}), recent: [span(2000, { 1: 100 })] }, none);
  expect(found?.rise.before).toBe(0);
});

test("the span with the larger growth is the one that shows", () => {
  const month = span(10_000, { 1: 400, 2: 400 });
  const week = span(2000, { 1: 100, 2: 200 });
  const days = span(500, { 1: 90, 2: 20 }, 2);
  const found = risingBuilds(1, { month, recent: [week, days] }, none);
  expect(found.map(({ buildId, matches, rise }) => [buildId, matches, rise.days])).toEqual([
    [1, 90, 2],
    [2, 200, 7],
  ]);
});

test("a small share, a build with a base and another hero stay out", () => {
  const month = span(10_000, { 1: 20, 2: 200 });
  const week = span(2000, { 1: 20, 2: 200 });
  expect(ids(month, [week])).toEqual([2]);
  expect(ids(month, [week], new Set([2]))).toEqual([]);
  expect(risingBuilds(9, { month, recent: [week] }, none)).toEqual([]);
  // The whole month in one span has nothing before it.
  expect(ids(week, [week])).toEqual([]);
});

test("a hero shows a few of them, the largest growth first", () => {
  const builds = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, id * 40]));
  expect(ids(span(10_000, builds), [span(2000, builds)])).toEqual([5, 4, 3, 2, 1].slice(0, MAX_RISING));
});

const base = (source: BaseBuild["source"], matches: number, winRate: number): BaseBuild =>
  ({ source, sample: { matches, wins: matches * winRate } }) as BaseBuild;
const result = (heroId: number, build: BaseBuild): BaseResult => ({ heroId, build });

test("a base is new when next to nobody played its builds before, and on fire when it only grew", () => {
  const spans = { month: span(10_000, { 1: 45, 2: 45, 3: 500 }), recent: [span(2000, { 1: 40, 2: 40, 3: 200 })] };
  const both = base({ kind: "published", buildId: 1, also: [2] } as BaseBuild["source"], 90, 0.4);
  // Each has 2% now. Together they have 4%, and 0.1% before.
  expect(markOf(1, both, [], spans)).toMatchObject({ kind: "new", rise: { now: 0.04, before: 10 / 8000 } });
  const grown = base({ kind: "published", buildId: 3 } as BaseBuild["source"], 500, 0.4);
  expect(markOf(1, grown, [], spans)).toMatchObject({ kind: "fire", rise: { days: 7 } });
});

test("the bases that win most are the top of the meta, and a small sample is not", () => {
  const published = { kind: "published", buildId: 9 } as BaseBuild["source"];
  const all = Array.from({ length: TOP_META + 1 }, (_, at) => base(published, MIN_META_MATCHES, 0.6 - at / 100));
  const results = all.map((build, at) => result(at, build));
  const marks = all.map((build) => markOf(1, build, results, null));
  expect(marks[0]).toEqual({ kind: "meta", place: 1 });
  expect(marks[TOP_META - 1]).toEqual({ kind: "meta", place: TOP_META });
  expect(marks[TOP_META]).toBeNull();
  const lucky = base(published, MIN_META_MATCHES - 1, 0.9);
  expect(markOf(1, lucky, [result(1, lucky), ...results], null)).toBeNull();
});
