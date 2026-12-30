/** Names of items in every language of the game. For an event, the API gets them days later, or never. */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrokerMarks } from "../core/broker.ts";
import type { BrokerLabels } from "../core/modPackage.ts";
import type { Assets, Item } from "../core/types.ts";
import { t } from "../core/text.ts";
import { fold } from "./heroNames.ts";

/** Lines such as `"upgrade_snow_day" "Dia de Neve"`. */
const LINE = /^\s*"(\w+)"\s+"(?:#\|\w*\|#)?([^"]+)"/gm;

export interface OfferNames {
  /** Class name -> name in the language of the app, or in English. */
  names: ReadonlyMap<string, string>;
  /** Name as the shop writes it, folded -> class name. */
  classes: ReadonlyMap<string, string>;
}

/** Each event brings its own folder of texts, so the one that has the items is the right one. */
export async function loadOfferNames(
  citadel: string,
  offers: NonNullable<Assets["offers"]>,
  mine = "english",
): Promise<OfferNames> {
  const [names, classes] = [new Map<string, string>(), new Map<string, string>()];
  const wanted = new Set(offers.map(({ className }) => className));
  const root = join(citadel, "resource", "localization");
  const read = (folder: string, language: string): Promise<string> =>
    readFile(join(root, folder, `${folder}_${language}.txt`), "utf8").catch(() => "");
  for (const folder of await readdir(root).catch(() => [] as string[])) {
    const text = await read(folder, "english");
    const known = [...text.matchAll(LINE)].filter(([, token = ""]) => wanted.has(token));
    if (known.length === 0) continue;
    for (const [, token = "", name = ""] of known) names.set(token, name);
    for (const file of await readdir(join(root, folder)).catch(() => [] as string[])) {
      const language = file.endsWith(".txt") && file.startsWith(`${folder}_`) ? file.slice(folder.length + 1, -4) : "";
      if (!language) continue;
      for (const [, token = "", name = ""] of (await read(folder, language)).matchAll(LINE))
        if (wanted.has(token)) {
          if (language === mine) names.set(token, name);
          const other = classes.get(fold(name));
          // Two items with one name: no label is better than the label of the other one.
          classes.set(fold(name), other === undefined || other === token ? token : "");
        }
    }
  }
  return { names, classes };
}

/** A text with its quotes, as in `"SnowRange_label" "Snow Range"`. Some lines have no space between the two. */
const TOKEN = /^\s*"(\w+)"\s*"(?:#\|\w*\|#)?((?:[^"\\]|\\.)*)"/gm;

/** The words of an event and of the attributes, in the language of the app or in English: for the descriptions. */
export async function loadGameWords(
  citadel: string,
  offers: NonNullable<Assets["offers"]>,
  mine: string,
): Promise<ReadonlyMap<string, string>> {
  const root = join(citadel, "resource", "localization");
  const words = new Map<string, string>();
  for (const folder of await readdir(root).catch(() => [] as string[])) {
    const read = async (language: string): Promise<[string, string][]> => {
      const text = await readFile(join(root, folder, `${folder}_${language}.txt`), "utf8").catch(() => "");
      return [...text.matchAll(TOKEN)].map(([, token = "", word = ""]) => [token, word.replace(/\\(.)/g, "$1")]);
    };
    const english = new Map(await read("english"));
    if (folder !== "citadel_attributes" && !offers.some(({ className }) => english.has(className))) continue;
    for (const [token, word] of [...english, ...(mine === "english" ? [] : await read(mine))]) words.set(token, word);
  }
  return words;
}

export const withNames = (assets: Assets, { names }: OfferNames): Assets => ({
  ...assets,
  ...(assets.offers
    ? { offers: assets.offers.map((offer) => ({ ...offer, name: names.get(offer.className) ?? offer.name })) }
    : {}),
});

/** What the script of the mod needs. "offered" is what the cards can show. A name that two heroes share is left out. */
export function labelsOf(
  assets: Pick<Assets, "heroes">,
  offered: readonly Item[],
  { classes }: OfferNames,
  heroNames: ReadonlyMap<string, ReadonlySet<string>>,
  marks: BrokerMarks,
): BrokerLabels {
  const byClass = (list: readonly { id: number; className: string }[]) =>
    new Map(list.map(({ id, className }) => [className, id]));
  const [items, heroes] = [byClass(offered), byClass(assets.heroes)];
  return {
    items: Object.fromEntries([...classes].flatMap(([name, token]) => pair(name, items.get(token)))),
    heroes: Object.fromEntries(
      [...heroNames].flatMap(([name, tokens]) => {
        const ids = [...tokens].flatMap((token) => heroes.get(token) ?? []);
        return ids.length === 1 ? pair(name, ids[0]) : [];
      }),
    ),
    marks,
    words: labelWords(),
  };
}
export const labelWords = (): BrokerLabels["words"] => ({ picked: t("picked"), won: t("won") });
const pair = (name: string, id: number | undefined): [string, number][] => (id === undefined ? [] : [[name, id]]);
