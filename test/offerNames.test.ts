import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import type { Assets, Item } from "../src/core/types.ts";
import { readLabels, writeLabels } from "../src/data/brokerLabels.ts";
import { labelsOf, loadGameWords, loadOfferNames, withNames } from "../src/game/offerNames.ts";

const offers = [{ id: 501, className: "upgrade_snow_day", name: "Snow Day?" }] as Item[];
const assets: Assets = {
  ranks: [],
  heroes: [
    { id: 13, className: "hero_haze" },
    { id: 14, className: "hero_holliday" },
  ] as Assets["heroes"],
  items: [],
  abilities: [],
  offers,
};

test("event names come from the folder of the game that has them, in every language", async () => {
  const citadel = await mkdtemp(join(tmpdir(), "hexed-names-"));
  onTestFinished(() => rm(citadel, { recursive: true, force: true }));
  for (const [folder, language, text] of [
    ["citadel_other", "english", '"upgrade_x" "X"'],
    ["citadel_event", "english", '\t"upgrade_snow_day"\t\t"Snow Day"\n"upgrade_snow_day_desc" "Text"'],
    ["citadel_event", "brazilian", '"upgrade_snow_day" "#|f|#Dia de Neve"'],
  ] as const) {
    const path = join(citadel, "resource", "localization", folder);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, `${folder}_${language}.txt`), text);
  }
  const names = await loadOfferNames(citadel, offers);
  expect(withNames(assets, names).offers?.[0]?.name).toBe("Snow Day");
  const heroNames = new Map([
    ["haze", new Set(["hero_haze"])],
    ["both", new Set(["hero_haze", "hero_holliday"])],
  ]);
  const labels = labelsOf(assets, offers, names, heroNames, { 13: { 501: ["A", 7, 54] } });
  expect(labels).toEqual({
    items: { "snow day": 501, "dia de neve": 501 },
    heroes: { haze: 13 },
    marks: { 13: { 501: ["A", 7, 54] } },
    words: { picked: "picked", won: "won" },
  });
  const file = join(citadel, "data", "broker.json");
  await writeLabels(file, labels);
  expect(await readLabels(file)).toEqual(labels);
  await writeFile(file, "{");
  expect(await readLabels(file)).toBeNull();
  await writeLabels(file, null);
  expect(await readLabels(file)).toBeNull();
  // Without the files of the game, the names of the API stay.
  expect(withNames(assets, await loadOfferNames(join(citadel, "nowhere"), offers))).toEqual(assets);
});

test("the words of the event come in the own language, and in English where it has none", async () => {
  const citadel = await mkdtemp(join(tmpdir(), "hexed-words-"));
  onTestFinished(() => rm(citadel, { recursive: true, force: true }));
  for (const [folder, language, text] of [
    ["citadel_other", "english", '"upgrade_x" "X"\n"Secret_label" "Other"'],
    [
      "citadel_event",
      "english",
      '"upgrade_snow_day" "Snow Day"\n"SnowRange_label""Snow \\"Range\\""\n"OnlyEnglish" "Yes"',
    ],
    ["citadel_event", "brazilian", '"SnowRange_label" "#|m|#Alcance"'],
    ["citadel_attributes", "english", '"InlineAttribute_Slow" "Slow"'],
  ] as const) {
    const path = join(citadel, "resource", "localization", folder);
    await mkdir(path, { recursive: true });
    await writeFile(join(path, `${folder}_${language}.txt`), text);
  }
  const words = await loadGameWords(citadel, offers, "brazilian");
  expect(Object.fromEntries(words)).toEqual({
    upgrade_snow_day: "Snow Day",
    SnowRange_label: "Alcance",
    OnlyEnglish: "Yes",
    InlineAttribute_Slow: "Slow",
  });
  expect((await loadGameWords(citadel, offers, "english")).get("SnowRange_label")).toBe('Snow "Range"');
  expect((await loadGameWords(join(citadel, "nowhere"), offers, "english")).size).toBe(0);
});
