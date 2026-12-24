/** How a build does its damage. Some heroes are played in two ways, and each one deserves its own base. */
import { STYLE_GAP } from "./config.ts";
import type { Item, Style } from "./types.ts";

/** Style of a list of items, from where the souls go. Vitality says nothing about it. */
export function styleOf(list: Iterable<Item>): Style {
  const souls = { gun: 0, spirit: 0, melee: 0 };
  for (const item of list) {
    if (item.melee) souls.melee += item.cost;
    else if (item.slot === "weapon") souls.gun += item.cost;
    else if (item.slot === "spirit") souls.spirit += item.cost;
  }
  const total = souls.gun + souls.spirit + souls.melee;
  const isGun = souls.gun >= Math.max(souls.spirit, souls.melee);
  return {
    key: isGun ? "gun" : "other",
    name: isGun ? "Gun" : souls.melee > souls.spirit ? "Melee" : "Spirit",
    gun: total > 0 ? souls.gun / total : 0,
  };
}

/** Far enough to be another way to play, and not the same one with a few different items. */
export const isOtherStyle = (a: Style, b: Style): boolean => a.key !== b.key && Math.abs(a.gun - b.gun) >= STYLE_GAP;
