/** Schemas of what the app saves on disk. A file from an older version that does not fit is ignored and made again. */
import { z } from "zod";
import { type BaseBuild, type MatchBuild, type Style, STYLE_KEYS } from "./types.ts";

/** Raise it when BaseBuild or MatchBuild changes meaning. Older bases are calculated again, older matches leave the list. */
export const BUILD_SHAPE = 4;
/** Raise it when the same data gives other bases. The saved ones stay in use until the new run replaces them. */
export const BASE_RULES = 5;
/** Folder of the published files that this version reads. */
export const PUBLISHED_VERSION = `${BUILD_SHAPE}-${BASE_RULES}`;

const id = z.number().int();
const lift = z.object({ heroId: id, ratio: z.number(), matches: z.number(), everyone: z.literal(true).optional() });
const team = z.object({
  top: z.array(id).optional(),
  ratio: z.number(),
  matches: z.number(),
  everyone: z.literal(true).optional(),
  lane: z.array(lift).optional(),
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
  waiting: items.optional(),
  counters: items.optional(),
  situational: items,
  sell: z.array(id),
  trades: z.array(z.object({ out: id, in: id })).optional(),
};
const scope = { minBadge: z.number(), since: z.number(), until: z.number() };

/** The name says the key, because versions up to 1.5 called every style without guns "other". */
const style = z
  .object({ name: z.enum(["Gun", "Spirit", "Melee", "Tank", "Support"]) })
  .transform(({ name }): Style => ({ key: STYLE_KEYS.find((key) => key === name.toLowerCase()) ?? "gun", name }));

/** Versions up to 1.5 knew one more style at most, in "alt". */
export function withOthers(value: unknown): unknown {
  if (typeof value !== "object" || value === null || !("alt" in value)) return value;
  const { alt, ...rest } = value;
  return { others: [alt], ...rest };
}

export const baseBuildSchema: z.ZodType<BaseBuild> = z.object({
  ...content,
  heroId: id,
  style,
  focus: id.optional(),
  source: z.object({
    kind: z.enum(["published", "computed"]),
    buildId: id.optional(),
    name: z.string().optional(),
    isBlitz: z.boolean().optional(),
    also: z.array(id).optional(),
    anchor: id.optional(),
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
      strong: z.array(id).optional(),
      sooner: z.literal(true).optional(),
    }),
  ),
  partial: z.boolean(),
  strong: z.array(id).optional(),
  scope: z.object(scope),
});
export const matchBuildSchema: z.ZodType<MatchBuild> = z.preprocess(
  withOthers,
  matchBuild.extend({ others: z.array(matchBuild).optional() }),
);
