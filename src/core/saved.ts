/** Schemas of what the app saves on disk. A file from an older version that does not fit is ignored and made again. */
import { z } from "zod";
import type { BaseBuild, MatchBuild } from "./types.ts";

/** Raise it when BaseBuild or MatchBuild changes meaning. Older bases are calculated again, older matches leave the list. */
export const BUILD_SHAPE = 4;
/** Raise it when the same data gives other bases. The saved ones stay in use until the new run replaces them. */
export const BASE_RULES = 3;
/** Folder of the published files that this version reads. */
export const PUBLISHED_VERSION = `${BUILD_SHAPE}-${BASE_RULES}`;

const id = z.number().int();
const lift = z.object({ heroId: id, ratio: z.number(), matches: z.number(), everyone: z.literal(true).optional() });
const team = z.object({
  top: z.array(id).optional(),
  ratio: z.number(),
  matches: z.number(),
  everyone: z.literal(true).optional(),
});
const power = z.object({ value: z.number(), low: z.number(), high: z.number(), purchases: z.number() });
const facts = z.object({
  share: z.number(),
  matches: z.number(),
  group: z.enum(["build", "mains", "all"]),
  buyTime: z.number(),
  power: power.optional(),
});
const item = z.object({
  itemId: id,
  imbueAbilityId: id.optional(),
  against: z.array(lift).optional(),
  team: team.optional(),
  facts: facts.optional(),
});
const items = z.array(item);
const content = {
  path: z.object({ early: items, mid: items, late: items, hyper: items }),
  options: z.object({ early: items, mid: items, late: items }),
  situational: items,
  sell: z.array(id),
  trades: z.array(z.object({ out: id, in: id })).optional(),
};
const scope = { minBadge: z.number(), since: z.number(), until: z.number() };

export const baseBuildSchema: z.ZodType<BaseBuild> = z.object({
  ...content,
  heroId: id,
  style: z.object({ key: z.enum(["gun", "other"]), name: z.enum(["Gun", "Spirit", "Melee"]), gun: z.number() }),
  source: z.object({
    kind: z.enum(["published", "computed"]),
    buildId: id.optional(),
    name: z.string().optional(),
    isBlitz: z.boolean().optional(),
  }),
  abilityOrder: z.array(id),
  core: z.array(id),
  sample: z.object({ ...scope, wins: z.number(), matches: z.number() }),
  mains: z.object({ players: z.number(), matches: z.number(), buildMatches: z.number() }).optional(),
  cleanup: z.array(z.object({ outItemId: id, inItemId: id, reason: z.enum(["abandoned", "weaker"]) })),
  missing: z.array(z.enum(["mains", "income", "power", "imbue", "matchups"])),
});

const matchBuild = z.object({
  ...content,
  matchId: z.string().regex(/^\d+$/),
  heroId: id,
  enemies: z.array(id),
  laneEnemies: z.array(id),
  base: baseBuildSchema,
  swaps: z.array(
    z.object({
      phase: z.enum(["early", "mid", "late", "hyper"]),
      outItemId: id.optional(),
      later: z.boolean(),
      inItemId: id,
      score: z.number(),
      team,
    }),
  ),
  partial: z.boolean(),
  scope: z.object(scope),
});
export const matchBuildSchema: z.ZodType<MatchBuild> = matchBuild.extend({ alt: matchBuild.optional() });
