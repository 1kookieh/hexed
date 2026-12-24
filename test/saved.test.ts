import { expect, test } from "vitest";
import { matchBuildSchema } from "../src/core/saved.ts";
import type { BaseBuild, MatchBuild } from "../src/core/types.ts";

const baseOf = (style: "gun" | "other"): BaseBuild => ({
  heroId: 1,
  style: { key: style, name: style === "gun" ? "Gun" : "Spirit", gun: style === "gun" ? 1 : 0 },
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
const match = (style: "gun" | "other"): MatchBuild => ({
  matchId: "77",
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

test("a match build with its second style survives a save and a load", () => {
  const gun = { ...match("gun"), alt: match("other") };
  const loaded = matchBuildSchema.parse(JSON.parse(JSON.stringify(gun)));
  expect(loaded).toEqual(gun);
  expect(loaded.alt?.base.style.key).toBe("other");
});

test("a second style with a broken match ID is refused, so the file is made again", () => {
  const gun = { ...match("gun"), alt: { ...match("other"), matchId: "seventy-seven" } };
  expect(matchBuildSchema.safeParse(gun).success).toBe(false);
});
