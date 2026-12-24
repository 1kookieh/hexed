import type { BaseBuild } from "../src/core/types.ts";
import type { HeroArt } from "../src/core/types.ts";

export const NO_ART: HeroArt = { card: null, tall: null, background: null, logo: null, color: null };

export const baseOf = (heroId: number, itemId = 100): BaseBuild => ({
  heroId,
  style: { key: "gun", name: "Gun", gun: 1 },
  source: { kind: "computed" },
  path: { early: [{ itemId }], mid: [{ itemId: 101 }], late: [{ itemId: 102 }], hyper: [] },
  options: { early: [], mid: [], late: [] },
  situational: [],
  abilityOrder: [],
  core: [],
  sell: [],
  cleanup: [],
  missing: [],
  sample: { wins: 60, matches: 100, minBadge: 81, since: 0, until: 0 },
});
