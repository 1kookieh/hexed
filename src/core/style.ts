/** How a build plays. Some heroes are played in more than one way, and each one deserves its own base. */
import {
  MAX_SHARED_SOULS,
  MAX_SUPPORT_SPIRIT_SHARED,
  MELEE_SHARE,
  MIN_CLEAR_SHARE,
  MIN_MELEE_SOULS,
  MIN_STYLE_SOULS,
  SUPPORT_SHARE,
  TANK_SHARE,
} from "./config.ts";
import { type Item, STEPS, type BaseResult, type BaseBuild, type Style, type StyleKey } from "./types.ts";

const NAMES = { gun: "Gun", spirit: "Spirit", melee: "Melee", tank: "Tank", support: "Support" } as const;
/** Star markers for primary vs secondary builds in the game and in the app (distinct from Blitz's ★/☆). */
export const MAIN_STAR = "✦";
export const ALT_STAR = "✧";

/** Souls of a list of items by what they are for. Melee and support items are tracked alongside the base slots. */
function soulsOf(list: Iterable<Item>): Record<StyleKey, number> & { total: number } {
  const souls = { gun: 0, spirit: 0, melee: 0, tank: 0, support: 0, total: 0 };
  for (const { melee, support, slot, cost } of list) {
    souls.total += cost;
    if (support) souls.support += cost;
    souls[melee ? "melee" : slot === "weapon" ? "gun" : slot === "spirit" ? "spirit" : "tank"] += cost;
  }
  return souls;
}

/**
 * Style of a list of items, from where the souls go, and whether nobody would call it another one. The store has few
 * melee items, so a third of the souls for damage already makes a melee build. Support builds spend at least
 * SUPPORT_SHARE of all souls on ally-healing/barrier items. A tank buys mostly vitality, and no kind of damage stands out.
 */
export function readStyle(list: Iterable<Item>): Style & { isClear: boolean } {
  const { gun, spirit, melee, tank, support, total } = soulsOf(list);
  const damage = gun + spirit + melee || 1;
  const all = total || 1;
  const top = Math.max(gun, spirit) / damage;
  const key: StyleKey =
    support / all >= SUPPORT_SHARE
      ? "support"
      : melee / damage >= MELEE_SHARE && melee / all >= MIN_MELEE_SOULS
        ? "melee"
        : tank / all >= TANK_SHARE && top < MIN_CLEAR_SHARE
          ? "tank"
          : gun >= spirit
            ? "gun"
            : "spirit";
  return {
    key,
    name: NAMES[key],
    isClear: key === "support" || key === "melee" || key === "tank" || top >= MIN_CLEAR_SHARE,
  };
}
export function styleOf(list: Iterable<Item>): Style {
  const { key, name } = readStyle(list);
  return { key, name };
}

/** Items that the player ends a normal match with, or passed through. */
const pathIds = ({ path }: BaseBuild): Set<number> =>
  new Set(STEPS.flatMap((step) => (step === "hyper" ? [] : path[step].map(({ itemId }) => itemId))));

/** True when the items are about the style: a clear example of it, with enough souls in that kind of item. */
export function isAbout(style: StyleKey, list: readonly Item[]): boolean {
  const { key, isClear } = readStyle(list);
  const souls = soulsOf(list);
  const min = style === "support" ? SUPPORT_SHARE : style === "melee" ? MIN_MELEE_SOULS : MIN_STYLE_SOULS;
  return isClear && key === style && souls[key] >= min * souls.total;
}
export const isClearBase = (base: BaseBuild, items: ReadonlyMap<number, Item>): boolean =>
  isAbout(
    base.style.key,
    [...pathIds(base)].flatMap((id) => items.get(id) ?? []),
  );

/** True when two bases have so much in common that they are the same build with two names. */
export function isTwin(a: BaseBuild, b: BaseBuild, costs: ReadonlyMap<number, { cost: number }>): boolean {
  const [one, two] = [pathIds(a), pathIds(b)];
  const souls = (ids: Iterable<number>): number => [...ids].reduce((sum, id) => sum + (costs.get(id)?.cost ?? 0), 0);
  const shared = souls([...one].filter((id) => two.has(id)));
  const supportSpirit =
    (a.style.key === "support" && b.style.key === "spirit") || (a.style.key === "spirit" && b.style.key === "support");
  const limit = supportSpirit ? MAX_SUPPORT_SPIRIT_SHARED : MAX_SHARED_SOULS;
  return shared > limit * Math.min(souls(one), souls(two));
}

/** Unique slot identifier for a base: "gun", "support", or "spirit:548943648" when a hero has two bases of one style. */
export const slotKey = ({ style, focus }: Pick<BaseBuild, "style" | "focus">): string =>
  focus === undefined ? style.key : `${style.key}:${focus}`;

/** Every base of a hero, or every build of a match, the main one first. */
export const allOf = <T>({ build, others = [] }: { build: T; others?: readonly T[] }): T[] => [build, ...others];
export const basesOf = (result: BaseResult | undefined): BaseBuild[] =>
  result && "build" in result ? allOf(result) : [];
/** Slot of the main base of a hero, which the builds in the game mark with a star of its own. */
export function mainSlotOf(results: readonly BaseResult[] | undefined, heroId: number): string | undefined {
  const [main] = basesOf(results?.find((entry) => entry.heroId === heroId));
  return main && slotKey(main);
}

/**
 * The base that the player wants for a hero, or the main one. Versions up to 1.5 only knew "gun" and "other": who
 * asked for the other one, or for a style that is gone, gets another one that is not a gun build.
 */
export function chosenBase(bases: readonly BaseBuild[], wanted: string | undefined): BaseBuild | undefined {
  const isGun = wanted === undefined || wanted === "gun";
  return (
    bases.find((base) => slotKey(base) === wanted) ??
    bases.find(({ style }) => style.key === wanted) ??
    (isGun ? undefined : bases.find(({ style }) => style.key !== "gun")) ??
    bases[0]
  );
}
