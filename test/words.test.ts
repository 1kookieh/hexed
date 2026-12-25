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
  t,
  type Words,
} from "../src/core/text.ts";
import { itemNote } from "../src/core/present.ts";
import type { Assets } from "../src/core/types.ts";

/** Texts that reach t() as data. */
const FROM_DATA = ["Gun", "Spirit", "Melee", "Tank", "Not enough matches at any rank in the last 30 days."];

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
    expect(Object.keys(words).filter((text) => !texts.has(text) && !plurals.has(text))).toEqual([]);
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
    expect(languageFor("auto", ["pt-PT"])).toBe("pt-BR");
    expect(languageFor("auto", ["es-MX", "en-US"])).toBe("es-419");
    expect(languageFor("auto", ["es-ES"])).toBe("es");
    expect(languageFor("auto", ["zh-Hans-CN"])).toBe("zh-CN");
    expect(languageFor("auto", ["fi-FI", "de-AT"])).toBe("de");
    expect(languageFor("auto", ["fi-FI"])).toBe("en");
    expect(languageFor("ja", ["pt-BR"])).toBe("ja");
  });
});

it("the last choice wins when two languages load at once", async () => {
  await Promise.all([speak("ru"), speak("de")]);
  expect(spoken().code).toBe("de");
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
