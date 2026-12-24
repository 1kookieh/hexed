/** How a build plays. Some heroes are played in more than one way, and each one deserves its own base. */
import {
  MAX_SHARED_SOULS,
  MELEE_SHARE,
  MIN_CLEAR_SHARE,
  MIN_MELEE_SOULS,
  MIN_STYLE_SOULS,
  TANK_SHARE,
} from "./config.ts";
import { type Item, STEPS, type BaseResult, type BaseBuild, type Style, type StyleKey } from "./types.ts";

const NAMES = { gun: "Gun", spirit: "Spirit", melee: "Melee", tank: "Tank" } as const;

/** Souls of a list of items by what they are for. A melee item is not a gun, although the store sells it as one. */
function soulsOf(list: Iterable<Item>): Record<StyleKey, number> {
  const souls = { gun: 0, spirit: 0, melee: 0, tank: 0 };
  for (const { melee, slot, cost } of list)
    souls[melee ? "melee" : slot === "weapon" ? "gun" : slot === "spirit" ? "spirit" : "tank"] += cost;
  return souls;
}

/**
 * Style of a list of items, from where the souls go, and whether nobody would call it another one. The store has few
 * melee items, so a third of the souls for damage already makes a melee build. A tank buys mostly vitality, and no
 * kind of damage stands out.
 */
export function readStyle(list: Iterable<Item>): Style & { isClear: boolean } {
  const { gun, spirit, melee, tank } = soulsOf(list);
  const damage = gun + spirit + melee || 1;
  const all = damage + tank;
  const top = Math.max(gun, spirit) / damage;
  const key: StyleKey =
    melee / damage >= MELEE_SHARE && melee / all >= MIN_MELEE_SOULS
      ? "melee"
      : tank / all >= TANK_SHARE && top < MIN_CLEAR_SHARE
        ? "tank"
        : gun >= spirit
          ? "gun"
          : "spirit";
  return { key, name: NAMES[key], isClear: key === "melee" || key === "tank" || top >= MIN_CLEAR_SHARE };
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
  const all = list.reduce((sum, { cost }) => sum + cost, 0);
  return isClear && key === style && soulsOf(list)[key] >= MIN_STYLE_SOULS * all;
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
  return shared > MAX_SHARED_SOULS * Math.min(souls(one), souls(two));
}

/** Every base of a hero, or every build of a match, the main one first. */
export const allOf = <T>({ build, others = [] }: { build: T; others?: readonly T[] }): T[] => [build, ...others];
export const basesOf = (result: BaseResult | undefined): BaseBuild[] =>
  result && "build" in result ? allOf(result) : [];

/**
 * The base that the player wants for a hero, or the main one. Versions up to 1.5 only knew "gun" and "other": who
 * asked for the other one, or for a style that is gone, gets another one that is not a gun build.
 */
export function chosenBase(bases: readonly BaseBuild[], wanted: string | undefined): BaseBuild | undefined {
  const isGun = wanted === undefined || wanted === "gun";
  return (
    bases.find(({ style }) => style.key === wanted) ??
    (isGun ? undefined : bases.find(({ style }) => style.key !== "gun")) ??
    bases[0]
  );
}
