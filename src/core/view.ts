/** What the screens show about a build: names, images, prices and texts, ready to draw. */
import { hyperItems } from "./path.ts";
import { levelsOf } from "./abilities.ts";
import type { BrawlTiers } from "./broker.ts";
import { slotKey } from "./style.ts";
import { MIN_AGAINST_MATCHES } from "./config.ts";
import {
  baseName,
  computedText,
  itemNote,
  mainsText,
  matchName,
  sampleText,
  scopeText,
  sellIn,
  phaseText,
  swapReason,
} from "./present.ts";
import type {
  Assets,
  Author,
  BaseBuild,
  BuildContent,
  BuildItem,
  CommunityBuild,
  HeroMeasure,
  MatchBuild,
  Meta,
  MissingData,
  SlotType,
  Step,
  Style,
  Rise,
} from "./types.ts";
import { HERO_MEASURES, PHASES, STEPS } from "./types.ts";
import type { Mark } from "./rising.ts";
import { t } from "./text.ts";

export interface ItemView {
  id: number;
  name: string;
  tier: number;
  slot: SlotType;
  image: string | null;
  /** The price in the shop, also when the path already bought a component of it: one item has one price on every screen. */
  price: number;
  note: string;
  /** Name of the ability to imbue. */
  imbue?: string;
  /** Entered the path because of this enemy team. */
  isAnswer?: true;
}

export interface HeroView {
  id: number;
  name: string;
  image: string | null;
}

export interface AbilityView extends HeroView {
  /** Place in the ability bar of the game, from 1 to 4. 0 when the hero no longer has it. */
  slot: number;
  level: number | null;
}

export interface SwapView {
  in: ItemView;
  /** Phase in which the item is bought. */
  title: string;
  /** The item that made room, if one had to. */
  out: ItemView | null;
  /** That item moved to Hyper Late instead of leaving. */
  later: boolean;
  reason: string;
}

export interface BuildView {
  kind: "base" | "match";
  /** Name of the build in the game. */
  title: string;
  /** Way to play the hero. In a match build, the one of the base that it started from. */
  style: Style;
  /** Unique slot key ("gun", "support", or "spirit:548943648"). */
  slot?: string;
  /** False for the other ways to play the hero. The name in the game has a star of its own for them. */
  isMain?: boolean;
  /** Focus ability name when the hero has more than one base of the same style. */
  focus?: string;
  hero: HeroView;
  steps: { step: Step; title: string; text: string; items: ItemView[]; options: ItemView[]; sell: ItemView[] }[];
  situational: ItemView[];
  /** One entry for each step, with the level that pays for it. */
  abilities: AbilityView[];
  swaps: SwapView[];
  /** Win rate with sample, rank and period. */
  sample: string;
  /** Where the items and their order come from. */
  source: string;
  /** Rank and period of the numbers against the enemies. */
  scope: string | null;
  /** What the API did not deliver, in words. */
  missing: string[];
  /** The same match in the other styles, for a hero that is played in more than one way. */
  others?: BuildView[];
}

export interface CommunityView {
  id: number;
  name: string;
  author: Author | null;
  result: { winRate: number; matches: number; scope: string };
  /** For a build that took off: shares of the matches with the hero, and the days of the first one. */
  rise?: Rise;
  groups: { name: string; optional: boolean; items: ItemView[] }[];
}

/** What one patch changed in a hero, as the notes of the game say it. */
export interface PatchView {
  /** Day of the patch, in seconds. */
  at: number;
  name: string | null;
  /** True when the notes of this patch stayed in English. */
  english?: boolean;
  /** Without an ability, the lines are about the hero itself. */
  groups: { ability: AbilityView | null; lines: string[] }[];
}

export interface HeroPage {
  /** The last patches that changed the hero, newest first. */
  changes: PatchView[];
  id: number;
  /** The main base first. Empty when there is no base. */
  bases: BuildView[];
  /** What stands out in each of them. */
  marks: (Mark | null)[];
  /** What the hero does in an average match, next to the average of all heroes. */
  measures: { key: HeroMeasure; value: number; average: number }[];
  /** Result against every enemy with enough matches, best first. "change" is the difference from the hero's own rate. */
  against: { hero: HeroView; winRate: number; change: number; matches: number }[];
  community: CommunityView[];
  /** Rank and period of the numbers. */
  scope: string | null;
}

const stepTitle = (step: Step): string =>
  ({ early: t("Early game"), mid: t("Mid game"), late: t("Late game"), hyper: "Hyper Late" })[step];

const missingText = (data: MissingData): string =>
  ({
    mains: t("No data from players who main this hero, so the order comes from everybody at this rank."),
    income: t("No data about souls per minute, so the path was not checked against an average match."),
    power: t("No data about the effect of each item, so win rates took its place."),
    imbue: t("No data about how other authors imbue."),
    matchups: t("No data about the enemies that call for each item."),
  })[data];

export function heroView(assets: Assets, id: number): HeroView {
  const hero = assets.heroes.find((entry) => entry.id === id);
  return { id, name: hero?.name ?? `Hero ${id}`, image: hero?.image ?? null };
}

const isMatch = (build: BaseBuild | MatchBuild): build is MatchBuild => "matchId" in build;

/** "shown" is the rank that the screen of this build already says. */
/** "mainSlot" is the slot of the main base of the hero. Without it, the first build of a match is the main one. */
export function buildView(build: BaseBuild | MatchBuild, assets: Assets, shown?: number, mainSlot?: string): BuildView {
  const match = isMatch(build) ? build : null;
  const base = match ? match.base : (build as BaseBuild);
  const content: BuildContent & Pick<BaseBuild, "abilityOrder"> = { ...build, abilityOrder: base.abilityOrder };
  const items = new Map(assets.items.map((item) => [item.id, item]));
  const swapped = new Set(match?.swaps.map(({ inItemId }) => inItemId));
  const itemView = (entry: BuildItem): ItemView => {
    const item = items.get(entry.itemId);
    const imbue = assets.abilities.find(({ id }) => id === entry.imbueAbilityId)?.name;
    return {
      id: entry.itemId,
      name: item?.name ?? `Item ${entry.itemId}`,
      tier: item?.tier ?? 0,
      slot: item?.slot ?? "weapon",
      image: item?.image ?? null,
      price: item?.cost ?? 0,
      note: itemNote(entry, assets),
      ...(imbue ? { imbue } : {}),
      ...(swapped.has(entry.itemId) ? { isAnswer: true as const } : {}),
    };
  };
  const single = (itemId: number): ItemView => {
    const all = [
      ...STEPS.flatMap((step) => content.path[step]),
      ...PHASES.flatMap((phase) => content.options[phase]),
      ...(content.waiting ?? []),
      ...(content.counters ?? []),
      ...content.situational,
    ];
    return itemView(all.find((entry) => entry.itemId === itemId) ?? { itemId });
  };

  const hero = heroView(assets, build.heroId);
  const { source, mains } = base;
  const id = String(source.buildId);
  const count = (source.also?.length ?? 0) + 1;
  const origin =
    source.kind === "published"
      ? count > 1
        ? source.name
          ? t('Based on {count} published builds, starting with "{name}".', { count, name: source.name })
          : t("Based on {count} published builds, starting with {id}.", { count, id })
        : source.name
          ? t('Based on published build {id}, "{name}".', { id, name: source.name })
          : t("Based on published build {id}.", { id })
      : computedText(source, assets);
  const people = mains ? ` ${mainsText(mains, hero.name)}` : "";
  const owner = assets.heroes.find(({ id }) => id === base.heroId);
  const table = owner?.levels ?? [];
  const levels = levelsOf(base.abilityOrder, table);
  const isMain = mainSlot === undefined || slotKey(base) === mainSlot;
  const focus = base.focus === undefined ? undefined : assets.abilities.find(({ id }) => id === base.focus)?.name;
  return {
    kind: match ? "match" : "base",
    title: match ? matchName(hero, base, assets, isMain) : baseName(hero, base, assets, isMain),
    style: base.style,
    slot: slotKey(base),
    isMain,
    ...(focus ? { focus } : {}),
    hero,
    steps: STEPS.map((step) => ({
      step,
      title: stepTitle(step),
      text: phaseText(step),
      items: (step === "hyper" ? hyperItems(content) : content.path[step]).map(itemView),
      options: (step === "hyper" ? (content.counters ?? []) : content.options[step]).map(itemView),
      sell: sellIn(step, content).map(single),
    })),
    situational: content.situational.map(itemView),
    abilities: base.abilityOrder.map((id, index) => abilityView(assets, base.heroId, id, levels[index])),
    swaps: (match?.swaps ?? []).map((swap) => ({
      in: single(swap.inItemId),
      title: stepTitle(
        STEPS.find((step) => content.path[step].some((entry) => entry.itemId === swap.inItemId)) ?? swap.phase,
      ),
      out: swap.outItemId === undefined ? null : single(swap.outItemId),
      later: swap.later,
      reason: swapReason(swap, assets.heroes),
    })),
    sample: sampleText(assets, base.sample, shown),
    source: origin + people,
    scope: match ? t("Numbers against the enemies: {scope}", { scope: scopeText(assets, match.scope, shown) }) : null,
    missing: base.missing.map((name) => missingText(name)),
    ...(match?.others
      ? { others: match.others.map((other) => buildView(other, assets, shown, mainSlot ?? slotKey(base))) }
      : {}),
  };
}

/** Names that the game translates: "#Citadel_HeroBuilds_EarlyGame" becomes "Early game". */
function groupName(name: string): string {
  const step = /^#Citadel_HeroBuilds_(Early|Mid|Late|Lane)/.exec(name)?.[1];
  if (!step) return name.trim();
  return stepTitle(step === "Mid" ? "mid" : step === "Late" ? "late" : "early");
}

function communityView(build: CommunityBuild, assets: Assets, shown: number | undefined): CommunityView {
  const items = new Map(assets.items.map((item) => [item.id, item]));
  const { result } = build;
  return {
    id: build.buildId,
    name: build.name.trim() || `Build ${build.buildId}`,
    author: build.author,
    result: {
      winRate: result.wins / result.matches,
      matches: result.matches,
      scope: scopeText(assets, result, shown),
    },
    ...(build.rise ? { rise: build.rise } : {}),
    groups: build.categories
      .map(({ name, optional, mods }) => ({
        name: groupName(name),
        optional,
        items: mods.flatMap(({ itemId, imbueAbilityId }): ItemView[] => {
          const item = items.get(itemId);
          if (!item) return [];
          const imbue = assets.abilities.find(({ id }) => id === imbueAbilityId)?.name;
          const { id, tier, slot, image, cost } = item;
          return [{ id, name: item.name, tier, slot, image, price: cost, note: "", ...(imbue ? { imbue } : {}) }];
        }),
      }))
      .filter((group) => group.items.length > 0),
  };
}

export function heroPage(
  heroId: number,
  data: {
    assets: Assets;
    bases: readonly BuildView[];
    marks: readonly (Mark | null)[];
    meta: Meta | null;
    community: readonly CommunityBuild[];
    patches?: readonly {
      at: number;
      name: string | null;
      english?: boolean;
      groups: { abilityId: number | null; lines: string[] }[];
    }[];
    /** The rank that the screen already says. */
    shown?: number;
  },
): HeroPage {
  const { assets, meta } = data;
  const own = meta?.heroes.get(heroId);
  const everybody = [...(meta?.heroes.values() ?? [])];
  const total = everybody.reduce((sum, hero) => sum + hero.matches, 0);
  const rate = own ? own.wins / own.matches : 0;
  return {
    id: heroId,
    changes: (data.patches ?? []).map(({ at, name, english, groups }) => ({
      at,
      name,
      ...(english ? { english } : {}),
      groups: groups.map(({ abilityId, lines }) => ({
        ability: abilityId === null ? null : abilityView(assets, heroId, abilityId),
        lines,
      })),
    })),
    bases: [...data.bases],
    marks: [...data.marks],
    measures: own
      ? HERO_MEASURES.map((key) => ({
          key,
          value: own.perMatch[key],
          average: everybody.reduce((sum, hero) => sum + hero.perMatch[key] * hero.matches, 0) / total,
        }))
      : [],
    against: own
      ? [...(meta?.against.get(heroId) ?? [])]
          .filter(([, { matches }]) => matches >= MIN_AGAINST_MATCHES)
          .map(([id, { wins, matches }]) => ({
            hero: heroView(assets, id),
            winRate: wins / matches,
            change: wins / matches - rate,
            matches,
          }))
          .sort((a, b) => b.winRate - a.winRate || a.hero.id - b.hero.id)
      : [],
    community: data.community.map((build) => communityView(build, assets, data.shown)),
    scope: own ? scopeText(assets, own) : null,
  };
}

/** What the Street Brawl tab of a hero shows. */
export interface BrawlView extends BrawlTiers {
  abilities: AbilityView[];
}

export function abilityView(assets: Assets, heroId: number, id: number, level: number | null = null): AbilityView {
  const ability = assets.abilities.find((entry) => entry.id === id);
  const slot = (assets.heroes.find((hero) => hero.id === heroId)?.abilities.indexOf(id) ?? -1) + 1;
  return { id, name: ability?.name ?? `Ability ${id}`, image: ability?.image ?? null, slot, level };
}
