/** Turns a base or a match build into the message that the game stores. */
import { hyperItems } from "./path.ts";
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
  NEW_STYLE_DAYS,
  STYLE_TAGS,
} from "./config.ts";
import { abilitySteps, type BuildCategory, type HeroBuild } from "./heroBuild.ts";
import { rate } from "./stats.ts";
import type {
  Assets,
  BaseBuild,
  BuildContent,
  BuildItem,
  BuildSource,
  EnemyLift,
  TeamLift,
  Hero,
  MatchBuild,
  Sample,
  Scope,
  Step,
  StyleKey,
} from "./types.ts";
import { STYLE_KEYS, STEPS } from "./types.ts";
import { ALT_STAR, MAIN_STAR, slotKey } from "./style.ts";
export { ALT_STAR, MAIN_STAR };
import { list, number, percent, plural, spoken, t, times } from "./text.ts";

/** Changes when the layout or naming changes, so installed bases are written again. */
const FORMAT_VERSION = 8;
/** Style badges used in build names (distinct from Blitz's ►/◆). */
const STYLE_MARK: Record<StyleKey, string> = {
  gun: "◎ GUN",
  spirit: "❖ SPIRIT",
  melee: "◈ MELEE",
  tank: "■ TANK",
  support: "✚ SUPPORT",
};
/** Names that the game translates, the same ones that published builds use. */
const STEP_TITLES: Record<Step, string> = {
  early: "#Citadel_HeroBuilds_EarlyGame",
  mid: "#Citadel_HeroBuilds_MidGame",
  late: "#Citadel_HeroBuilds_LateGame",
  hyper: "Hyper Late",
};

const minute = (seconds: number): number => Math.round(seconds / 60);
/** When each phase happens. The game and the app show the same words. */
export const phaseText = (step: Step): string => {
  const [early, mid] = [minute(EARLY_END_S), minute(MID_END_S)];
  switch (step) {
    case "early":
      return t("First {early} min.", { early });
    case "mid":
      return t("{early} to {mid} min.", { early, mid });
    case "late":
      return t("After {mid} min.", { mid });
    case "hyper":
      return t("Long matches.");
  }
};

/** Ends the name of every build made by Hexed. */
export const NAME_SUFFIX = " | Hexed";
/** And tells a match build from its base, before the end. */
const MATCH_MARK = " · Match";

/** Encodes a slot key ("gun" or "spirit:548943648") for the marker line ("gun" or "spirit-548943648"). */
const encodeSlot = (slot: string): string => slot.replace(":", "-");
const decodeSlot = (raw: string): string | null => {
  const [head, focus] = raw.split("-");
  const valid = [...STYLE_KEYS, "other" as const].find((key) => key === head);
  if (!valid) return null;
  if (focus !== undefined && !/^\d+$/.test(focus)) return null;
  return focus === undefined ? valid : `${valid}:${focus}`;
};

export const baseMarker = (heroId: number, slot: string): string =>
  `[mf:base:${heroId}:${encodeSlot(slot)}:${FORMAT_VERSION}]`;
/** Match of a match build that no match has filled yet. */
export const EMPTY_MATCH = "none";
export const matchMarker = (slot: string, matchId: string): string => `[mf:match:${encodeSlot(slot)}:${matchId}]`;

export interface Marker {
  kind: "base" | "match";
  /** Slot key: "gun", "spirit", "support", "spirit:548943648", or legacy "other". */
  style: string;
  /** Match that filled a match build. */
  matchId?: string;
}
export function readMarker(description: string | undefined): Marker | null {
  const text = description?.trimEnd() ?? "";
  const match = /(?:^|\n)\[mf:(?:base:\d+:([a-z]+(?:-\d+)?):\d+|match:([a-z]+(?:-\d+)?):(\w+))\]$/.exec(text);
  if (!match) return null;
  const [, base, own, matchId] = match;
  const style = decodeSlot(base ?? own ?? "");
  if (!style) return null;
  return base ? { kind: "base", style } : { kind: "match", style, matchId };
}

/** ID inside every build code of Hexed. The game refuses 0, and gives the build a local ID when it saves. */
export const CODE_ID = 1;

/**
 * The marker of a build that Hexed made. The game writes that a build pasted from a code comes from build CODE_ID, and
 * can lose the description with the marker. The name still tells what it is, and a match filled it.
 */
export function markerOf({ name, description, originId }: HeroBuild): Marker | null {
  if (originId !== CODE_ID) return readMarker(description);
  // New format: "✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed"
  const styled = / (?:◎|❖|◈|■|✚) ([A-Z]+) · Match \| Hexed$/.exec(name);
  if (styled) {
    const style = STYLE_KEYS.find((key) => key === styled[1]?.toLowerCase()) ?? "other";
    return { kind: "match", style, matchId: "pasted" };
  }
  // Legacy formats up to 2.2.1: "« HAZE » Match Gun | Hexed" or "Haze Match | Hexed".
  const found = / Match(?: ([A-Z][a-z]+))? \| Hexed$/.exec(name);
  if (!found) return null;
  const style = STYLE_KEYS.find((key) => key === found[1]?.toLowerCase()) ?? "other";
  return { kind: "match", style, matchId: "pasted" };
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
  new Date(seconds * 1000).toLocaleDateString(spoken().locale, { month: "short", day: "numeric", timeZone: "UTC" });
export const period = ({ since, until }: { since: number; until: number }): string =>
  t("{since} to {until}", { since: day(since), until: day(until) });

/** The rank of a badge and every one above it, with the names of the API: "Oracle+". Nothing is above the last one. */
export function rankText(assets: Pick<Assets, "ranks">, badge: number): string {
  const tier = Math.floor(badge / 10);
  if (tier === 0) return t("All ranks");
  const name = assets.ranks.find((rank) => rank.tier === tier)?.name ?? `Badge ${badge}`;
  return assets.ranks.some((rank) => rank.tier > tier) ? `${name}+` : name;
}

/** Rank and period of a number: "Oracle+, Nov 26 to Dec 23". "shown" is a rank that the screen already says. */
export const scopeText = (assets: Pick<Assets, "ranks">, scope: Scope, shown?: number): string =>
  scope.minBadge === shown ? period(scope) : `${rankText(assets, scope.minBadge)}, ${period(scope)}`;

/** "56.0% win rate in 12,223 matches, Oracle+, Nov 26 to Dec 23" */
export function sampleText(assets: Pick<Assets, "ranks">, sample: Sample, shown?: number): string {
  const wins = rate(sample);
  const result =
    wins === null
      ? t("No data")
      : plural(sample.matches, "{wins} win rate in 1 match", "{wins} win rate in {n} matches", { wins: percent(wins) });
  return `${result}, ${scopeText(assets, sample, shown)}`;
}

const nameOf = (list: readonly { id: number; name: string }[], id: number, kind: string): string =>
  list.find((entry) => entry.id === id)?.name ?? `${kind} ${id}`;

/**
 * "Buy it against Mirage (2.3x as often, 5,157 matches) and Infernus (1.8x, 16,814 matches)."
 * "(150,000 matches, all heroes)" marks a number that is not only from this hero.
 */
export function liftText(against: readonly EnemyLift[], heroes: Assets["heroes"]): string {
  const parts = against.map(({ heroId, ratio, matches, everyone }) => {
    const values = { hero: nameOf(heroes, heroId, "hero"), times: times(ratio) };
    return everyone
      ? plural(matches, "{hero} ({times}, 1 match, all heroes)", "{hero} ({times}, {n} matches, all heroes)", values)
      : plural(matches, "{hero} ({times}, 1 match)", "{hero} ({times}, {n} matches)", values);
  });
  return t("Bought more often against {heroes}.", { heroes: list(parts) });
}

/** "Mostly against Haze and Mirage.", "Bought 2.1x as often against this team (98,120 matches)." The whole team counts. */
function teamSentences({ ratio, matches, everyone, top = [], lane }: TeamLift, heroes: Assets["heroes"]): string[] {
  // The number of the whole team would say that nobody needs it.
  if (lane) return [liftText(lane, heroes)];
  const names = list(top.map((id) => nameOf(heroes, id, "hero")));
  const values = { times: times(ratio) };
  const fact = everyone
    ? plural(
        matches,
        "Bought {times} as often against this team (1 match, some of other heroes).",
        "Bought {times} as often against this team ({n} matches, some of other heroes).",
        values,
      )
    : plural(
        matches,
        "Bought {times} as often against this team (1 match).",
        "Bought {times} as often against this team ({n} matches).",
        values,
      );
  return names ? [t("Mostly against {heroes}.", { heroes: names }), fact] : [fact];
}
export const teamText = (team: TeamLift, heroes: Assets["heroes"]): string => teamSentences(team, heroes).join(" ");

/** Names of the optional categories. The game does not queue what is in them. */
const optionTitle = (step: Step): string =>
  ({ early: t("Early options"), mid: t("Mid options"), late: t("Late options"), hyper: t("Counters") })[step];

/** Who the items and their order come from. */
export const mainsText = ({ players, matches }: NonNullable<BaseBuild["mains"]>, hero: string): string =>
  t("Items and order from {players} players who main {hero}, in {matches} matches.", { players, hero, matches });

type Content = BuildContent & Pick<BaseBuild, "abilityOrder">;

/** Why an item is in the build: the enemies that call for it, how many matches have it, and how much it wins. */
export function itemNote({ itemId, against, team, facts }: BuildItem, assets: Assets): string {
  const parts: string[] = [];
  const item = assets.items.find(({ id }) => id === itemId);
  if (team) parts.push(...teamSentences(team, assets.heroes));
  // An item that does nothing to the enemies is no answer to them, however often players buy it there.
  else if (against?.length && item?.counter) parts.push(liftText(against, assets.heroes));
  // An answer to an enemy is rare in the other matches, so its usual share would say the opposite.
  else if (facts) {
    const share = facts.share < 0.01 ? t("Under {percent}", { percent: percent(0.01, 0) }) : percent(facts.share, 0);
    // The description of the build already has the number of its matches.
    if (facts.group === "build") parts.push(t("{share} of matches with this build have it.", { share }));
    else
      parts.push(
        facts.group === "mains"
          ? plural(facts.matches, "{share} of 1 match of mains has it.", "{share} of {n} matches of mains have it.", {
              share,
            })
          : plural(facts.matches, "{share} of 1 match has it.", "{share} of {n} matches have it.", { share }),
      );
    const tier = item?.tier;
    const { power } = facts;
    if (tier && power && power.low > 0) {
      parts.push(
        plural(
          power.purchases,
          "Wins {points} points more than other tier {tier} items (1 purchase).",
          "Wins {points} points more than other tier {tier} items ({n} purchases).",
          { points: number(power.value * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), tier },
        ),
      );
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

/**
 * What to sell in a phase, first to last: the sales that make room for its items. The mid game counts on no extra slot.
 * Who has some still holds those items later, so Late Game starts with them, and ends with the cheap items that nothing
 * else replaces.
 */
export function sellIn(step: Step, { path, sell, trades = [] }: BuildContent): number[] {
  const isIn = (part: Step, id: number): boolean => path[part].some(({ itemId }) => itemId === id);
  const own = trades
    .filter((trade) => isIn(step, trade.in) || (step === "late" && isIn("mid", trade.in)))
    .map(({ out }) => out);
  if (step !== "late") return own;
  const others = trades.map(({ out }) => out);
  return [...own, ...sell.filter((id) => !others.includes(id) && !isIn("late", id))];
}

/** Text of a category. The game's own sell priority stays empty: players choose what to sell. */
export function stepText(step: Step, content: BuildContent, assets: Pick<Assets, "items">): string {
  const names = sellIn(step, content).map((id) => nameOf(assets.items, id, "item"));
  if (names.length === 0) return phaseText(step);
  return `${phaseText(step)} ${t("Sell priority: {items}.", { items: names.join(" > ") })}`;
}

const optionalText = (): string => t("Auto-buy skips these.");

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
  // The options keep their width, and a long phase breaks into more rows.
  const columns = Math.min(mods.length, CATEGORY_ROW - options.length);
  const rows = Math.max(1, Math.ceil(mods.length / Math.max(1, columns)));
  const rest = { optional: true, rows, description: optionalText() };
  return [
    ...(mods.length > 0 ? [category(STEP_TITLES[step], mods, columns, { optional: false, rows, description })] : []),
    ...(options.length > 0 ? [category(optionTitle(step), options, options.length, rest)] : []),
  ];
}

function toHeroBuild(
  heroId: number,
  name: string,
  description: string,
  content: Content,
  assets: Assets,
  tags?: number[],
): HeroBuild {
  const { path, options, counters = [], situational, abilityOrder } = content;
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
      ...line("early", mods(path.early), mods(options.early), phaseText("early")),
      ...line("mid", mods(path.mid), mods(options.mid), stepText("mid", content, assets)),
      ...line("late", mods(path.late), mods(options.late), stepText("late", content, assets)),
      ...line("hyper", mods(hyperItems(content)), mods(counters), stepText("hyper", content, assets)),
      ...(situational.length > 0
        ? [
            category(t("Any time"), mods(situational), Math.min(situational.length, CATEGORY_ROW), {
              optional: true,
              description: optionalText(),
            }),
          ]
        : []),
    ],
    abilitySteps: abilitySteps(abilityOrder),
    ...(tags && tags.length > 0 ? { tags } : {}),
  };
}

/** Explicit focus ability (for sub-builds), or the first ability of the hero to reach 4 points. */
export function focusAbilityId(
  base: Pick<BaseBuild, "heroId" | "abilityOrder" | "focus">,
  assets?: Pick<Assets, "heroes">,
): number | undefined {
  if (base.focus !== undefined) return base.focus;
  const own = assets?.heroes.find(({ id }) => id === base.heroId)?.abilities;
  const valid = own && own.length > 0 ? new Set(own) : null;
  const counts = new Map<number, number>();
  let first: number | undefined;
  for (const id of base.abilityOrder) {
    if (valid && !valid.has(id)) continue;
    first ??= id;
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    if (count >= 4) return id;
  }
  return first;
}

/** Highest-tier, most-bought final item in the path, shown in the 3rd build icon slot. */
export function keyItemId(base: BaseBuild, assets: Pick<Assets, "items">): number | undefined {
  const byId = new Map(assets.items.map((item) => [item.id, item]));
  const all = STEPS.flatMap((step) => base.path[step]);
  const consumed = new Set(all.flatMap(({ itemId }) => byId.get(itemId)?.components ?? []));
  const finals = all.filter(({ itemId }) => !consumed.has(itemId) && byId.has(itemId));
  const pool = finals.length > 0 ? finals : all.filter(({ itemId }) => byId.has(itemId));
  const core = new Set(base.core);
  return pool
    .map((entry) => ({
      id: entry.itemId,
      tier: byId.get(entry.itemId)?.tier ?? 0,
      share: entry.facts?.share ?? 0,
      isCore: core.has(entry.itemId) ? 1 : 0,
    }))
    .sort((a, b) => b.tier - a.tier || b.share - a.share || b.isCore - a.isCore || a.id - b.id)[0]?.id;
}

/** Up to 3 icon tag IDs for CMsgHeroBuild: [style tag, focus ability, key item]. */
export function buildTags(base: BaseBuild, assets: Pick<Assets, "heroes" | "items">): number[] {
  const tags = [STYLE_TAGS[base.style.key], focusAbilityId(base, assets), keyItemId(base, assets)];
  return [...new Set(tags.filter((id): id is number => id !== undefined && id > 0))];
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

/** Where a base without a published build comes from. */
export function computedText({ anchor }: BuildSource, { items }: Pick<Assets, "items">): string {
  const item = items.find(({ id }) => id === anchor)?.name;
  return item
    ? t(
        "No published build plays this way yet. Based on the players who bought {item} early in the last {days} days.",
        {
          item,
          days: NEW_STYLE_DAYS,
        },
      )
    : t("Based on item results, because no published build has enough matches.");
}

export function baseHeroBuild(base: BaseBuild, assets: Assets, isMain = true): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  const id = String(base.source.buildId);
  const { also = [] } = base.source;
  const source =
    base.source.kind === "published"
      ? also.length > 0
        ? t("Based on {count} published builds, starting with {id}.", { count: also.length + 1, id })
        : t("Based on published build {id}.", { id })
      : computedText(base.source, assets);
  const mains = base.mains ? ` ${mainsText(base.mains, hero.name)}` : "";
  const text = `${t("{style} build, updated every day.", { style: t(base.style.name) })} ${sampleText(assets, base.sample)}. ${source}${mains}`;
  return toHeroBuild(
    hero.id,
    baseName(hero, base, assets, isMain),
    describe(text, baseMarker(hero.id, slotKey(base))),
    base,
    assets,
    buildTags(base, assets),
  );
}

/**
 * "✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed" (Base) and "✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed" (Match).
 * The style badge and ending stay intact; long focus/hero names give way so every name fits within MAX_NAME_CHARS. Both
 * are cut at the same place, because the mod finds the base of a match build by what comes before the ending.
 */
function named(hero: string, focus: string | undefined, style: StyleKey, isMatch: boolean, isMain: boolean): string {
  const prefix = `${isMain ? MAIN_STAR : ALT_STAR} `;
  const longest = ` ${STYLE_MARK[style]}${MATCH_MARK}${NAME_SUFFIX}`;
  const ending = isMatch ? longest : ` ${STYLE_MARK[style]}${NAME_SUFFIX}`;
  const budget = MAX_NAME_CHARS - prefix.length - longest.length;
  const full = focus ? `${focus} ${hero}` : hero;
  if (full.length <= budget) return `${prefix}${full}${ending}`;
  if (focus && focus.length <= budget) return `${prefix}${focus}${ending}`;
  const label = focus ?? hero;
  const trimmed = budget > 1 ? `${label.slice(0, budget - 1).trimEnd()}…` : label.slice(0, Math.max(0, budget));
  return `${prefix}${trimmed}${ending}`;
}
function focusNameOf(
  base: Pick<BaseBuild, "heroId" | "abilityOrder" | "focus">,
  assets?: Pick<Assets, "heroes" | "abilities">,
): string | undefined {
  const id = focusAbilityId(base, assets);
  return id === undefined ? undefined : assets?.abilities.find((ability) => ability.id === id)?.name;
}
export const baseName = (
  hero: Pick<Hero, "name">,
  base: BaseBuild,
  assets?: Pick<Assets, "heroes" | "abilities">,
  isMain = true,
): string => named(hero.name, focusNameOf(base, assets), base.style.key, false, isMain);
/** One name per style, so a hero that is played in more than one way has more than one match build. */
export const matchName = (
  hero: Pick<Hero, "name">,
  base: BaseBuild,
  assets?: Pick<Assets, "heroes" | "abilities">,
  isMain = true,
): string => named(hero.name, focusNameOf(base, assets), base.style.key, true, isMain);

/** A match build before the first match: same items as its base, so that it can always be selected. */
export function seedHeroBuild(base: BaseBuild, assets: Assets, isMain = true): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  const text = t("A copy of the base until your next match starts. Then Hexed changes it for the enemy team.");
  return toHeroBuild(
    hero.id,
    matchName(hero, base, assets, isMain),
    describe(text, matchMarker(slotKey(base), EMPTY_MATCH)),
    base,
    assets,
    buildTags(base, assets),
  );
}

export function matchHeroBuild(build: MatchBuild, assets: Assets, isMain = true): HeroBuild {
  const names = build.enemies.map((id) => nameOf(assets.heroes, id, "hero"));
  const { length } = build.swaps;
  const against = t("Against {heroes}.", { heroes: list(names) });
  const changed = plural(length, "1 item changed from the {style} base.", "{n} items changed from the {style} base.", {
    style: t(build.base.style.name),
  });
  const text = `${against} ${changed} ${sampleText(assets, build.base.sample)}.`;
  const hero = heroOf(assets, build.heroId);
  const content = { ...build, abilityOrder: build.base.abilityOrder };
  const marker = matchMarker(slotKey(build.base), build.matchId);
  return toHeroBuild(
    hero.id,
    matchName(hero, build.base, assets, isMain),
    describe(text, marker),
    content,
    assets,
    buildTags(build.base, assets),
  );
}
