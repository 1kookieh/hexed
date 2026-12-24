/** Turns a base or a match build into the message that the game stores. */
import {
  CATEGORY_ITEM_WIDTH,
  CATEGORY_PADDING,
  CATEGORY_ROW,
  CATEGORY_ROW_HEIGHT,
  EARLY_END_S,
  MAX_ANNOTATION_BYTES,
  MAX_DESCRIPTION_BYTES,
  MAX_NAME_CHARS,
  MID_END_S,
} from "./config.ts";
import { abilitySteps, type BuildCategory, type HeroBuild } from "./heroBuild.ts";
import { rate } from "./stats.ts";
import type {
  Assets,
  BaseBuild,
  BuildContent,
  BuildItem,
  EnemyLift,
  TeamLift,
  Hero,
  MatchBuild,
  Phase,
  Sample,
  Step,
  StyleKey,
} from "./types.ts";

/** Changes when the layout changes, so installed bases are written again. */
const FORMAT_VERSION = 7;
/** Names that the game translates, the same ones that published builds use. */
const STEP_TITLES: Record<Step, string> = {
  early: "#Citadel_HeroBuilds_EarlyGame",
  mid: "#Citadel_HeroBuilds_MidGame",
  late: "#Citadel_HeroBuilds_LateGame",
  hyper: "Hyper Late",
};

const minute = (seconds: number): number => Math.round(seconds / 60);
/** When each phase happens. The game and the app show the same words. */
export const STEP_TEXTS: Record<Step, string> = {
  early: `The first ${minute(EARLY_END_S)} minutes, in lane.`,
  mid: `Minutes ${minute(EARLY_END_S)} to ${minute(MID_END_S)}, after the lane.`,
  late: `From minute ${minute(MID_END_S)}, until your slots are full.`,
  hyper: "Long matches, after the late game items.",
};

/** Ends the name of every build made by Hexed. */
export const NAME_SUFFIX = " | Hexed";

export const baseMarker = (heroId: number, style: StyleKey): string => `[mf:base:${heroId}:${style}:${FORMAT_VERSION}]`;
/** Match of a match build that no match has filled yet. */
export const EMPTY_MATCH = "none";
export const matchMarker = (style: StyleKey, matchId: string): string => `[mf:match:${style}:${matchId}]`;

export interface Marker {
  kind: "base" | "match";
  style: StyleKey;
  /** Match that filled a match build. */
  matchId?: string;
}
export function readMarker(description: string | undefined): Marker | null {
  const text = description?.trimEnd() ?? "";
  const match = /(?:^|\n)\[mf:(?:base:\d+:(gun|other):\d+|match:(gun|other):(\w+))\]$/.exec(text);
  if (!match) return null;
  const [, base, style, matchId] = match;
  return base ? { kind: "base", style: base as StyleKey } : { kind: "match", style: style as StyleKey, matchId };
}

/** Cuts text to a byte limit without breaking a character. */
export function cut(text: string, maxBytes: number): string {
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    bytes += new TextEncoder().encode(char).length;
    if (bytes > maxBytes) break;
    end += char.length;
  }
  return text.slice(0, end);
}

const day = (seconds: number): string =>
  new Date(seconds * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const period = ({ since, until }: { since: number; until: number }): string => `${day(since)} to ${day(until)}`;
const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;

/** The rank of a badge and every one above it, with the names of the API: "Oracle+". */
export function rankText(assets: Pick<Assets, "ranks">, badge: number): string {
  const tier = Math.floor(badge / 10);
  if (tier === 0) return "All ranks";
  return `${assets.ranks.find((rank) => rank.tier === tier)?.name ?? `Badge ${badge}`}+`;
}

/** "56.0% win rate in 12,223 matches, Oracle+, Nov 26 to Dec 23" */
export function sampleText(assets: Pick<Assets, "ranks">, sample: Sample): string {
  const wins = rate(sample);
  const result =
    wins === null ? "No data" : `${percent(wins)} win rate in ${sample.matches.toLocaleString("en-US")} matches`;
  return `${result}, ${rankText(assets, sample.minBadge)}, ${period(sample)}`;
}

const nameOf = (list: readonly { id: number; name: string }[], id: number, kind: string): string =>
  list.find((entry) => entry.id === id)?.name ?? `${kind} ${id}`;
export const count = (value: number): string => value.toLocaleString("en-US");
const joinNames = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * "Buy it against Mirage (2.3x as often, 5,157 matches) and Infernus (1.8x, 16,814 matches)."
 * "(150,000 matches, all heroes)" marks a number that is not only from this hero.
 */
export function liftText(against: readonly EnemyLift[], heroes: Assets["heroes"]): string {
  const parts = against.map(
    ({ heroId, ratio, matches, everyone }, index) =>
      `${nameOf(heroes, heroId, "hero")} (${ratio.toFixed(1)}x${index === 0 ? " as often" : ""}, ${count(matches)} matches${everyone ? ", all heroes" : ""})`,
  );
  return `Buy it against ${joinNames(parts)}.`;
}

/** "Mostly for Haze and Mirage. Bought 2.1x as often against this team (98,120 matches)." The whole team counts. */
export function teamText({ ratio, matches, everyone, top = [] }: TeamLift, heroes: Assets["heroes"]): string {
  const why = top.length > 0 ? `Mostly for ${joinNames(top.map((id) => nameOf(heroes, id, "hero")))}. ` : "";
  return `${why}Bought ${ratio.toFixed(1)}x as often against this team (${count(matches)} matches${everyone ? ", some of other heroes" : ""}).`;
}

/** Names of the optional categories. The game does not queue what is in them. */
const OPTION_TITLES: Record<Phase, string> = { early: "Early options", mid: "Mid options", late: "Late options" };

type Content = BuildContent & Pick<BaseBuild, "abilityOrder">;

/** Why an item is in the build: the enemies that call for it, how many matches have it, and how much it wins. */
export function itemNote({ itemId, against, team, facts }: BuildItem, assets: Assets): string {
  const parts: string[] = [];
  if (team) parts.push(teamText(team, assets.heroes));
  else if (against?.length) parts.push(liftText(against, assets.heroes));
  // An answer to an enemy is rare in the other matches, so its usual share would say the opposite.
  else if (facts) {
    const share = facts.share < 0.01 ? "Under 1%" : `${Math.round(facts.share * 100)}%`;
    // The description of the build already has the number of its matches.
    if (facts.group === "build") parts.push(`${share} of matches with this build have it.`);
    else
      parts.push(`${share} of ${count(facts.matches)} matches${facts.group === "mains" ? " of mains" : ""} have it.`);
    const tier = assets.items.find(({ id }) => id === itemId)?.tier;
    const { power } = facts;
    if (tier && power && power.low > 0) {
      const points = (power.value * 100).toFixed(1);
      parts.push(`Wins ${points} points more than other tier ${tier} items (${count(power.purchases)} purchases).`);
    }
  }
  // Whole sentences only: one that does not fit is left out.
  let note = "";
  for (const part of parts) {
    const longer = note ? `${note} ${part}` : part;
    if (new TextEncoder().encode(longer).length <= MAX_ANNOTATION_BYTES) note = longer;
  }
  return note;
}

/** What to sell in a phase, first to last. Late Game has the sales that finish it, and Hyper Late the ones after. */
export function sellIn(step: Step, { path, sell, trades = [] }: BuildContent): number[] {
  const isIn = (part: Step, id: number): boolean => path[part].some(({ itemId }) => itemId === id);
  const forHyper = trades.filter((trade) => isIn("hyper", trade.in)).map(({ out }) => out);
  if (step === "hyper") return forHyper;
  if (step !== "late") return [];
  const sold = trades.map(({ out }) => out).filter((id) => !forHyper.includes(id));
  return [...sold, ...sell.filter((id) => !sold.includes(id) && !forHyper.includes(id) && !isIn("late", id))];
}

/** Text of a category. The game's own sell priority stays empty: players choose what to sell. */
export function stepText(step: Step, content: BuildContent, assets: Pick<Assets, "items">): string {
  const names = sellIn(step, content).map((id) => nameOf(assets.items, id, "item"));
  if (names.length === 0) return STEP_TEXTS[step];
  const goal = step === "late" ? "finish Late Game" : "finish the build";
  return `${STEP_TEXTS[step]} Sell priority to ${goal}: ${names.join(" > ")}.`;
}

/** Category with room for that many items per row. Without a size, the game hides the items. */
function category(
  name: string,
  mods: BuildCategory["mods"],
  columns: number,
  rest: { optional: boolean; rows?: number; description?: string | undefined },
): BuildCategory {
  const { optional, description, rows = Math.max(1, Math.ceil(mods.length / columns)) } = rest;
  return {
    name,
    ...(description ? { description } : {}),
    width: CATEGORY_PADDING + CATEGORY_ITEM_WIDTH * columns,
    height: CATEGORY_ROW_HEIGHT * rows,
    optional,
    mods,
  };
}

/** One part of the path and its options side by side, in one line of the build panel. */
function line(
  step: Step,
  mods: BuildCategory["mods"],
  options: BuildCategory["mods"],
  description: string,
): BuildCategory[] {
  if (mods.length === 0) return [];
  // The options keep their width, and a long phase breaks into more rows.
  const columns = Math.min(mods.length, CATEGORY_ROW - options.length);
  const rows = Math.ceil(mods.length / columns);
  const main = category(STEP_TITLES[step], mods, columns, { optional: false, rows, description });
  if (options.length === 0 || step === "hyper") return [main];
  const text = "Buy one if this match needs it. Auto-buy skips these.";
  return [main, category(OPTION_TITLES[step], options, options.length, { optional: true, rows, description: text })];
}

function toHeroBuild(heroId: number, name: string, description: string, content: Content, assets: Assets): HeroBuild {
  const { path, options, situational, abilityOrder } = content;
  const mods = (entries: readonly BuildItem[]): BuildCategory["mods"] =>
    entries.map((entry) => {
      const note = itemNote(entry, assets);
      const { itemId, imbueAbilityId } = entry;
      return { itemId, ...(note ? { note } : {}), ...(imbueAbilityId === undefined ? {} : { imbueAbilityId }) };
    });
  return {
    heroId,
    name: name.slice(0, MAX_NAME_CHARS),
    description,
    language: 0,
    categories: [
      ...line("early", mods(path.early), mods(options.early), STEP_TEXTS.early),
      ...line("mid", mods(path.mid), mods(options.mid), STEP_TEXTS.mid),
      ...line("late", mods(path.late), mods(options.late), stepText("late", content, assets)),
      ...line("hyper", mods(path.hyper), [], stepText("hyper", content, assets)),
      ...(situational.length > 0
        ? [
            category("Any time", mods(situational), Math.min(situational.length, CATEGORY_ROW), {
              optional: true,
              description: "They fit any phase. Auto-buy skips these.",
            }),
          ]
        : []),
    ],
    abilitySteps: abilitySteps(abilityOrder),
  };
}

function heroOf(assets: Pick<Assets, "heroes">, heroId: number): Hero {
  const hero = assets.heroes.find((entry) => entry.id === heroId);
  if (!hero) throw new Error(`Hero ${heroId} is not in the current list`);
  return hero;
}

/** The marker always survives: only the text before it is cut. */
function describe(text: string, marker: string): string {
  return `${cut(text, MAX_DESCRIPTION_BYTES - marker.length - 1)}\n${marker}`;
}

export function baseHeroBuild(base: BaseBuild, assets: Assets): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  const source =
    base.source.kind === "published"
      ? `Based on published build ${base.source.buildId}.`
      : "Built from item results, because no published build has enough matches.";
  const mains = base.mains
    ? ` Purchase order from ${count(base.mains.players)} players who main ${hero.name}, ${count(base.mains.matches)} matches.`
    : "";
  const text = `${base.style.name} build, updated every day. ${sampleText(assets, base.sample)}. ${source}${mains}`;
  return toHeroBuild(hero.id, baseName(hero, base), describe(text, baseMarker(hero.id, base.style.key)), base, assets);
}

export const baseName = (hero: Pick<Hero, "name">, { style }: BaseBuild): string =>
  `${hero.name} Base ${style.name}${NAME_SUFFIX}`;
/** One name per style, so a hero that is played in two ways has two match builds. The mod looks for this ending. */
export const matchName = (hero: Pick<Hero, "name">, { style }: BaseBuild): string =>
  `${hero.name} Match ${style.name}${NAME_SUFFIX}`;

/** A match build before the first match: same items as its base, so that it can always be selected. */
export function seedHeroBuild(base: BaseBuild, assets: Assets): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  const text = "A copy of the base until your next match starts. Then Hexed changes it for the enemy team.";
  return toHeroBuild(
    hero.id,
    matchName(hero, base),
    describe(text, matchMarker(base.style.key, EMPTY_MATCH)),
    base,
    assets,
  );
}

export function matchHeroBuild(build: MatchBuild, assets: Assets): HeroBuild {
  const names = build.enemies.map((id) => nameOf(assets.heroes, id, "hero"));
  const { length } = build.swaps;
  const text = `Against ${names.join(", ")}. ${length} ${length === 1 ? "item" : "items"} changed from the ${build.base.style.name} base. ${sampleText(assets, build.base.sample)}.`;
  const hero = heroOf(assets, build.heroId);
  const content = { ...build, abilityOrder: build.base.abilityOrder };
  const marker = matchMarker(build.base.style.key, build.matchId);
  return toHeroBuild(hero.id, matchName(hero, build.base), describe(text, marker), content, assets);
}
