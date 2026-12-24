import { expect, test } from "vitest";
import sample from "../src/core/crowd.json";
import { type CrowdRow, crowdOf, crowdSchema } from "../src/core/crowd.ts";
import { rankText } from "../src/core/present.ts";
import { standingOf } from "../src/core/record.ts";
import { patchStarts } from "../src/data/api.ts";

/** Player n wins n of 200 matches, in two heroes. */
const rows = Array.from({ length: 201 }, (_, n): CrowdRow[] => {
  const half = { accountId: n, matches: 100, kills: n, deaths: 100, assists: 0, time: 60_000, souls: 1_000_000 };
  return [
    { ...half, wins: Math.floor(n / 2) },
    { ...half, wins: Math.ceil(n / 2) },
  ];
}).flat();

test("a player stands among the others, and few deaths are good", () => {
  const crowd = crowdOf(rows, 1);
  if (!crowd) throw new Error("no crowd");
  expect(crowd.players).toBe(201);
  expect(standingOf(crowd, "winRate", 0.9)).toEqual({ side: "top", percent: 10 });
  expect(standingOf(crowd, "winRate", 0.1)).toEqual({ side: "bottom", percent: 10 });
  expect(standingOf(crowd, "winRate", 2)).toEqual({ side: "top", percent: 1 });
  // Everybody dies once a match: the same as all of them is the middle.
  expect(standingOf(crowd, "deaths", 1).percent).toBe(50);
  expect(standingOf(crowd, "deaths", 0.5)).toEqual({ side: "top", percent: 1 });
});

test("the numbers of the group say nothing about who is in it, and a small group has none", () => {
  expect(crowdOf(rows.slice(0, 100), 1)).toBeNull();
  // Whoever played little is left out.
  expect(
    crowdOf(
      rows.map((row) => ({ ...row, matches: 5 })),
      1,
    ),
  ).toBeNull();
  expect(Object.keys(crowdOf(rows, 1) ?? {})).toEqual(["at", "players", "metrics"]);
  expect(crowdSchema.parse(sample).players).toBeGreaterThan(1000);
});

test("nothing is above the last rank", () => {
  const ranks = [
    { tier: 10, name: "Ascendant" },
    { tier: 11, name: "Eternus" },
  ];
  expect(rankText({ ranks }, 111)).toBe("Eternus");
  expect(rankText({ ranks }, 101)).toBe("Ascendant+");
});

test("the older patches come from the day in their title, and a hotfix belongs to its patch", () => {
  const at = (date: string): number => Date.parse(date) / 1000;
  const newest = at("2026-11-26T20:00:00Z");
  const feed = [
    { title: "Minor Update - 11-29-2026", pub_date: "2026-11-29T20:00:00Z" },
    { title: "Halloween Update", pub_date: "2026-10-30T20:00:00Z" },
    { title: "Minor Update - 11-04-2026", pub_date: "2026-11-04T20:00:00Z" },
    { title: "Street Brawl Update", pub_date: "2026-10-10T20:00:00Z" },
    { title: "09-16-2026 Update", pub_date: "2026-11-30T20:00:00Z" }, // Posted again later.
  ];
  expect(patchStarts(newest, feed)).toEqual([newest, at("2026-10-30T20:00:00Z"), at("2026-09-16T18:00:00Z")]);
});
