import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import {
  count,
  languageFor,
  LANGUAGE_CODES,
  LANGUAGES,
  percent,
  plural,
  speak,
  spoken,
  spokenNames,
  t,
  type Words,
} from "../src/core/text.ts";
import { changesOf } from "../src/core/changes.ts";
import { CATEGORY_LINE_HEIGHT, MAX_BUILD_BYTES, MAX_CHANGES_BYTES, MAX_MATCH_NOTE_BYTES } from "../src/core/config.ts";
import { encodeHeroBuild } from "../src/core/heroBuild.ts";
import { baseHeroBuild, changesText, itemNote, matchHeroBuild } from "../src/core/present.ts";
import type { Assets, BaseBuild, MatchBuild } from "../src/core/types.ts";

/** Texts that reach t() as data. */
const FROM_DATA = ["Gun", "Spirit", "Melee", "Tank", "Support", "Not enough matches at any rank in the last 30 days."];

/** Every sentence of the code: the first argument of t() and say(), and the last sentence of plural(). */
function phrases(): { texts: Set<string>; plurals: Set<string>; odd: string[] } {
  const [texts, plurals, odd] = [new Set(FROM_DATA), new Set<string>(), [] as string[]];
  const files = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes("sample"))
    .map((file) => join("src", file));
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        const place = { t: 0, say: 0, plural: 2 }[name];
        const text = place === undefined ? undefined : node.arguments[place];
        if (text && ts.isStringLiteral(text)) (name === "plural" ? plurals : texts).add(text.text);
        else if (text && name !== "t") odd.push(`${file}: ${node.getText().slice(0, 80)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { texts, plurals, odd };
}
const marks = (text: string): string => [...new Set(text.match(/\{\w+\}/g))].sort().join();
const { texts, plurals, odd } = phrases();
/** The app shows the whole list of its own version in every language. The older ones may leave, or stay. */
const changelog = readFileSync("CHANGELOG.md", "utf8");
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
for (const line of changesOf(changelog, version).flatMap(({ lines }) => lines)) texts.add(line);
const isOldChange = (text: string): boolean => changelog.includes(`- ${text}\n`) || changelog.includes(`- ${text}\r`);
const translated = LANGUAGE_CODES.filter((code) => code !== "en");

afterEach(() => speak("en"));

describe("the words of every language", () => {
  it("can be read from the code", () => {
    expect(odd).toEqual([]);
    expect([...texts].filter((text) => plurals.has(text))).toEqual([]);
  });

  it.each(translated)("%s has every sentence, and keeps the names in braces", async (code) => {
    const words: Words = (await LANGUAGES[code].words()).default;
    const all = [...texts, ...plurals];
    expect(all.filter((text) => !words[text])).toEqual([]);
    expect(Object.keys(words).filter((text) => !texts.has(text) && !plurals.has(text) && !isOldChange(text))).toEqual(
      [],
    );
    const { pluralCategories } = new Intl.PluralRules(LANGUAGES[code].locale).resolvedOptions();
    const isOnlyOne = new Intl.PluralRules(LANGUAGES[code].locale).select(21) !== "one";
    for (const text of texts) expect([text, marks(words[text] as string)]).toEqual([text, marks(text)]);
    for (const text of plurals) {
      const forms = words[text] as Record<string, string>;
      expect([text, Object.keys(forms).sort()]).toEqual([text, [...pluralCategories].sort()]);
      for (const [form, own] of Object.entries(forms)) {
        // "1 other mod" may leave the number out, but not where that form also stands for 21.
        const rest = isOnlyOne && form === "one" ? text.replaceAll("{n}", "") : text;
        expect([text, form, marks(own)]).toEqual([text, form, own.includes("{n}") ? marks(text) : marks(rest)]);
      }
    }
  });
});

describe("text", () => {
  it("fills names and writes numbers as the language does", async () => {
    expect(t("Update to {version}", { version: "2.0" })).toBe("Update to 2.0");
    expect(plural(1, "1 match", "{n} matches")).toBe("1 match");
    expect(plural(1234, "1 match", "{n} matches")).toBe("1,234 matches");
    await speak("pt-BR");
    expect(count(1234)).toBe("1.234");
    expect(percent(0.547)).toBe("54,7%");
    expect(plural(2, "1 match", "{n} matches")).toBe("2 partidas");
  });

  it("calls a build what the game calls it", async () => {
    const all = async (code: "es" | "es-419" | "tr"): Promise<Words> => (await LANGUAGES[code].words()).default;
    const text = "The builds are in My Builds.";
    expect((await all("es-419"))[text]).toBe("Las guías están en Mis guías.");
    expect((await all("es"))[text]).toBe("Las referencias están en Mis referencias.");
    // The Turkish word for a version is not the one for a build.
    const mixed = Object.entries(await all("tr")).filter(
      ([key, own]) => !/version/i.test(key) && /sürüm/i.test(JSON.stringify(own)),
    );
    expect(mixed).toEqual([]);
  });

  it("follows Windows, and falls back to English", () => {
    expect(languageFor(["pt-PT"])).toBe("pt-BR");
    expect(languageFor(["es-MX", "en-US"])).toBe("es-419");
    expect(languageFor(["es-ES"])).toBe("es");
    expect(languageFor(["zh-Hans-CN"])).toBe("zh-CN");
    expect(languageFor(["fi-FI", "de-AT"])).toBe("de");
    expect(languageFor(["fi-FI"])).toBe("en");
  });
});

it("the last choice wins when two languages load at once", async () => {
  await Promise.all([speak("ru"), speak("de")]);
  expect(spoken().code).toBe("de");
  expect(spokenNames().code).toBe("de");
});

it("keeps hero and item names in a separate language when asked", async () => {
  await speak("pt-BR", "en");
  expect(spoken()).toMatchObject({ code: "pt-BR", game: "brazilian" });
  expect(spokenNames()).toMatchObject({ code: "en", game: "english" });
  expect(t("Language")).toBe("Idioma");
  await speak("pt-BR");
  expect(spokenNames()).toMatchObject({ code: "pt-BR", game: "brazilian" });
});

it.each(LANGUAGE_CODES)("the note of an answer is never empty and fits the game in %s", async (code) => {
  await speak(code);
  const heroes = [1, 2, 3].map((id) => ({ id, name: "Ж".repeat(24) }));
  const assets = { heroes, items: [] } as unknown as Assets;
  const note = itemNote(
    { itemId: 1, team: { ratio: 12.3, matches: 1_000_000, everyone: true, top: [1, 2, 3] } } as never,
    assets,
  );
  expect(note).not.toBe("");
  expect(Buffer.byteLength(note)).toBeLessThanOrEqual(240);
});

it.each(LANGUAGE_CODES)("the longest match build stays inside the limits of the game in %s", async (code) => {
  await speak(code);
  const ids = Array.from({ length: 60 }, (_, index) => index + 1);
  const long = (id: number): string => `Ж${id} `.padEnd(26, "Ж");
  const assets = {
    heroes: ids.map((id) => ({ id, name: long(id), abilities: [1, 2, 3, 4] })),
    items: ids.map((id) => ({
      id,
      name: long(id),
      tier: 4,
      counter: true,
      // The longest sentences, with one of each kind.
      effects: ["parry"],
      gives: ["pierce", "crit"],
      use: "ally",
      components: [],
    })),
    ...{ abilities: [{ id: 1, name: long(1) }], ranks: [] },
  } as unknown as Assets;
  const lane = [1, 2].map((heroId) => ({ heroId, ratio: 12.3, matches: 1_000_000, everyone: true as const }));
  const team = { ratio: 12.3, matches: 1_000_000, everyone: true as const, top: [1, 2], lane };
  const facts = { share: 0.5, matches: 1_000_000, group: "all" as const, buyTime: 1500 };
  const entries = (from: number, to: number) =>
    ids.slice(from, to).map((itemId) => ({ itemId, facts, team, imbueAbilityId: 1 }));
  const content = {
    path: { early: entries(0, 10), mid: entries(10, 20), late: entries(20, 30), hyper: entries(30, 36) },
    options: { early: entries(36, 40), mid: entries(40, 44), late: entries(44, 48) },
    ...{ situational: entries(48, 60), sell: ids.slice(0, 8), heroId: 1 },
  };
  const base = {
    ...content,
    ...{
      style: { key: "spirit", name: "Spirit" },
      source: { kind: "computed" },
      abilityOrder: [1, 2, 3, 4],
      core: [5],
    },
    sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
  };
  const swaps = ids.slice(10, 20).map((inItemId) => ({
    ...{ inItemId, outItemId: inItemId + 20, later: true, phase: "mid", score: 1, team, strong: [1, 2] },
  }));
  const build = { ...content, base, swaps, matchId: "7", enemies: ids.slice(1, 7), laneEnemies: [], strong: [1, 2] };
  const made = matchHeroBuild(build as unknown as MatchBuild, assets);
  expect(encodeHeroBuild(made).length).toBeLessThan(MAX_BUILD_BYTES);
  const own = baseHeroBuild({ ...base, options: content.options } as unknown as BaseBuild, assets);
  // The changes come on top of the first text, and the box grows with them, so that the game cuts no item.
  const [first, options] = made.categories;
  expect(first?.height).toBeGreaterThanOrEqual((own.categories[0]?.height ?? 0) + 3 * CATEGORY_LINE_HEIGHT);
  expect(options?.height).toBe(first?.height);
  expect(encodeHeroBuild(own).length).toBeLessThan(MAX_BUILD_BYTES);
  const notes = made.categories.flatMap(({ mods }) => mods.map(({ note }) => note ?? ""));
  expect(notes.filter((note) => note === "")).toEqual([]);
  for (const note of notes) expect(Buffer.byteLength(note)).toBeLessThanOrEqual(MAX_MATCH_NOTE_BYTES);
  expect(Buffer.byteLength(made.categories[0]?.description ?? "")).toBeLessThanOrEqual(MAX_CHANGES_BYTES + 400);
  // Popular builds of the game reach 1,945 bytes in one category.
  for (const { description } of made.categories) expect(Buffer.byteLength(description ?? "")).toBeLessThan(1200);
  expect(changesText(build as unknown as MatchBuild, assets)).toMatch(/\d/);
});
