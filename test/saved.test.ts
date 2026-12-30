import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { matchBuildSchema } from "../src/core/saved.ts";
import type { StyleKey } from "../src/core/types.ts";
import { readBases } from "../src/main/store.ts";

const NAMES: Record<StyleKey, "Gun" | "Spirit" | "Melee" | "Tank" | "Support"> = {
  gun: "Gun",
  spirit: "Spirit",
  melee: "Melee",
  tank: "Tank",
  support: "Support",
};
const baseOf = (style: StyleKey) => ({
  heroId: 1,
  style: { key: style, name: NAMES[style] },
  source: { kind: "published", buildId: 42, name: "Sample", isBlitz: false },
  path: { early: [{ itemId: 10 }], mid: [], late: [{ itemId: 30 }], hyper: [] },
  options: { early: [], mid: [], late: [] },
  situational: [],
  sell: [],
  missing: ["mains"],
  abilityOrder: [1, 2, 3, 4],
  core: [10],
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
  mains: { players: 3, matches: 9, buildMatches: 4 },
  cleanup: [{ outItemId: 30, inItemId: 31, reason: "weaker" }],
});
const matchOf = (style: StyleKey, matchId = "77") => ({
  matchId,
  heroId: 1,
  enemies: [2, 3],
  laneEnemies: [2],
  base: baseOf(style),
  path: { early: [{ itemId: 10 }], mid: [{ itemId: 22, team: { ratio: 1.5, matches: 900 } }], late: [], hyper: [] },
  options: { early: [], mid: [], late: [] },
  situational: [],
  sell: [30],
  swaps: [{ phase: "mid", outItemId: 21, inItemId: 22, later: false, score: 0.4, team: { ratio: 1.5, matches: 900 } }],
  partial: false,
  scope: { minBadge: 81, since: 0, until: 1 },
});
/** Versions up to 1.5 wrote the style of every base without guns as key "other", and the name tells which one it was. */
const legacyStyle = (name: "Spirit" | "Melee") => ({ key: "other", name, gun: 0 });

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed-saved-"));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test("a 1.5 match record with its second style opens with both builds and nothing lost", () => {
  const legacy = { ...matchOf("spirit"), base: { ...baseOf("spirit"), style: legacyStyle("Spirit") } };
  const record = { ...matchOf("gun"), alt: legacy };
  const loaded = matchBuildSchema.parse(JSON.parse(JSON.stringify(record)));
  expect(loaded).toEqual({ ...matchOf("gun"), others: [matchOf("spirit")] });
  expect(loaded).not.toHaveProperty("alt");
});

test("a 1.5 match build with a melee second style reads its key from the name", () => {
  const legacy = { ...matchOf("melee"), base: { ...baseOf("melee"), style: legacyStyle("Melee") } };
  const loaded = matchBuildSchema.parse(JSON.parse(JSON.stringify({ ...matchOf("gun"), alt: legacy })));
  expect(loaded.others?.[0]?.base.style).toEqual({ key: "melee", name: "Melee" });
});

test("a second style with a broken match ID is refused, so the file is made again", () => {
  const record = { ...matchOf("gun"), alt: { ...matchOf("spirit"), matchId: "seventy-seven" } };
  expect(matchBuildSchema.safeParse(record).success).toBe(false);
});

test("a 1.5 bases.json with its second style opens with both bases, and nothing lost", async () => {
  const file = {
    schema: 4,
    rules: 3,
    day: "2026-12-23",
    updatedAt: 1_700_000_000_000,
    minBadge: 81,
    todo: [],
    results: [{ heroId: 1, build: baseOf("gun"), alt: { ...baseOf("spirit"), style: legacyStyle("Spirit") } }],
  };
  await writeFile(join(folder, "bases.json"), JSON.stringify(file));
  const bases = await readBases(folder);
  const [entry] = bases?.results ?? [];
  expect(entry).not.toHaveProperty("alt");
  expect(entry).toMatchObject({
    heroId: 1,
    build: { style: { key: "gun", name: "Gun" }, path: { early: [{ itemId: 10 }] } },
    others: [{ style: { key: "spirit", name: "Spirit" }, sample: { matches: 2 }, path: { early: [{ itemId: 10 }] } }],
  });
});

test("a 1.5 bases.json without a second style still opens, and so does a hero with a reason", async () => {
  const file = {
    schema: 4,
    day: "2026-12-23",
    updatedAt: 1,
    minBadge: 81,
    todo: [],
    results: [
      { heroId: 1, build: baseOf("gun") },
      { heroId: 2, reason: "Not enough matches" },
    ],
  };
  await writeFile(join(folder, "bases.json"), JSON.stringify(file));
  const bases = await readBases(folder);
  expect(bases?.results).toHaveLength(2);
  expect(bases?.results[0]).not.toHaveProperty("others");
});
