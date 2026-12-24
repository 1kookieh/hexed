/** Hero names in every language of the game, so that the scoreboard can be read in the player's language. */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Hero } from "../core/types.ts";

/** The scoreboard may show the name in capitals. */
export const fold = (name: string): string =>
  name.trim().toLowerCase().replaceAll("ß", "ss").replaceAll("ı", "i").replaceAll("\u0307", "");

/** Lines such as `"hero_haze:n" "#|f|#Bruma"`: the token is the class name that the API uses. */
export function parseHeroNames(text: string): [name: string, className: string][] {
  return [...text.matchAll(/^\s*"(hero_\w+):n"\s+"(?:#\|\w*\|#)?([^"]+)"/gm)].flatMap(([, token = "", name = ""]) =>
    /_(search|sort)$/.test(token) ? [] : [[fold(name), token] as [string, string]],
  );
}

export type HeroIdOf = (text: string, heroes: readonly Hero[]) => number | null;

/** Folded name in any language -> class names. */
export async function readHeroNames(citadel: string): Promise<Map<string, Set<string>>> {
  const folder = join(citadel, "resource", "localization", "citadel_gc_hero_names");
  const classes = new Map<string, Set<string>>();
  for (const file of await readdir(folder).catch(() => [] as string[])) {
    if (!file.endsWith(".txt")) continue;
    for (const [name, className] of parseHeroNames(await readFile(join(folder, file), "utf8").catch(() => "")))
      classes.set(name, (classes.get(name) ?? new Set()).add(className));
  }
  return classes;
}

/** Reads the files once. Without them, IDs and English names still work. */
export async function loadHeroNames(citadel: string): Promise<HeroIdOf> {
  const classes = await readHeroNames(citadel);
  return (text, heroes) => {
    const wanted = fold(text);
    const direct = heroes.find(({ id, name }) => String(id) === wanted || fold(name) === wanted);
    if (direct) return direct.id;
    const found = heroes.filter(({ className }) => classes.get(wanted)?.has(className));
    return found.length === 1 ? (found[0]?.id ?? null) : null; // Two heroes with this name: better unknown than wrong.
  };
}
