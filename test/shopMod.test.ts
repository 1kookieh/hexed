import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import type { Assets, Hero, Item, ItemStat } from "../src/core/types.ts";
import type { Api } from "../src/data/api.ts";
import { readLabels, writeLabels } from "../src/data/brokerLabels.ts";
import { openShopMod } from "../src/main/shopMod.ts";
import { openSettings } from "../src/main/store.ts";

const item = (id: number, tier: number): Item => ({
  ...{ id, className: `upgrade_${id}`, name: `Item ${id}`, tier, cost: 800, slot: "spirit" },
  ...{
    active: false,
    melee: false,
    counter: false,
    effects: ["healing"],
    use: "enemy",
    imbue: false,
    components: [],
    image: `https://assets-bucket.deadlock-api.com/assets-api-res/images/items/spirit/item_${id}.webp`,
  },
});
const assets: Assets = {
  ...{
    ranks: [],
    abilities: [],
    heroes: [{ id: 13, className: "hero_haze", name: "Haze", abilities: [71, 72, 73, 74] } as Hero],
  },
  items: [1, 2, 3, 4].map((id) => item(id, 1)),
  legendaries: [item(50, 5)],
};
const NOW = 1_798_070_400;
const request = { minBadge: 81, now: NOW };

async function start(old: Parameters<typeof writeLabels>[1] = null) {
  const folder = await mkdtemp(join(tmpdir(), "hexed-shop-mod-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const names = join(folder, "resource", "localization", "citadel_gc_mod_names");
  await mkdir(names, { recursive: true });
  const write = (language: string, text: string) =>
    writeFile(join(names, `citadel_gc_mod_names_${language}.txt`), text);
  await write("english", '"upgrade_1" "Item One"\n"upgrade_50" "Legend"');
  await write("brazilian", '"upgrade_1" "Item Um"\n"upgrade_50" "Lendário"');
  const file = join(folder, "broker.json");
  await writeLabels(file, old);
  const settings = await openSettings(folder);
  await settings.update({ modWanted: true });
  const asked = { count: 0, fails: false, changed: 0, ready: true, hold: null as null | (() => void) };
  const node = (...abilities: number[]) => ({ abilities, matches: 5000, wins: 2500 });
  const daily = {
    brawlTree: () => Promise.resolve([node(74), node(74, 71)]),
    brawlStats: async () => {
      asked.count++;
      if (asked.hold) await new Promise<void>((resolve) => (asked.hold = resolve));
      if (asked.fails) throw new Error("no network");
      const own = new Map(
        [1, 2, 3, 4, 50].map((itemId): [number, ItemStat] => [
          itemId,
          { itemId, matches: 5000, wins: 2300 + itemId * 100, buyTime: 0 },
        ]),
      );
      return {
        heroes: new Map([[13, own]]),
        enhanced: new Map([[13, own]]),
        scope: { minBadge: 0, since: NOW - 600_000, until: NOW },
      };
    },
  } as unknown as Api;
  const shopMod = await openShopMod({
    ...{ dataDir: folder, script: "", version: "1", settings, daily },
    orchestrator: () =>
      ({
        state: { assets: asked.ready ? assets : null },
        installation: asked.ready ? { citadel: folder } : null,
        modChanged: () => asked.changed++,
      }) as never,
  });
  onTestFinished(() => settings.settled());
  return { shopMod, asked, settings, file };
}

test("who updated gets the grades of Street Brawl at once, in the language of the game, and only once", async () => {
  // What 2.2.2 left after the Broker went away.
  const old = {
    items: { "snow day": 900 },
    heroes: {},
    marks: {},
    skills: {},
  };
  const { shopMod, asked, file } = await start(old);
  expect(shopMod.source.labels?.items).toEqual(old.items);
  await shopMod.firstLabels(request);
  await shopMod.firstLabels({ ...request, now: NOW + 7200 });
  // Once for counter item names once assets load, once when Street Brawl labels arrive.
  expect(asked).toMatchObject({ count: 1, changed: 2 });
  const { labels } = shopMod.source;
  expect(labels?.items).toEqual({ "item one": 1, "item um": 1, legend: 50, lendário: 50 });
  expect(Object.keys(labels?.marks[13] ?? {})).toEqual([
    ...["1", "2", "3", "4", "50"],
    ...["1+", "2+", "3+", "4+", "50+"],
  ]);
  expect(labels?.skills).toEqual({ 13: "41" });
  expect(await readLabels(file)).toEqual(labels);
});

test("without an answer the old grades stay, and it is asked again an hour later", async () => {
  const { shopMod, asked } = await start();
  asked.fails = true;
  await expect(shopMod.firstLabels(request)).rejects.toThrow("no network");
  await shopMod.firstLabels({ ...request, now: NOW + 60 });
  // Counter item names still apply without network; labels stay empty until the retry succeeds.
  expect(asked).toMatchObject({ count: 1, changed: 1 });
  expect(shopMod.source.labels).toBeNull();
  asked.fails = false;
  await shopMod.firstLabels({ ...request, now: NOW + 3600 });
  expect(asked).toMatchObject({ count: 2, changed: 2 });
  asked.fails = true;
  const before = shopMod.source;
  await expect(shopMod.refreshLabels(request)).rejects.toThrow("no network");
  expect(shopMod.source).toBe(before);
});

test("the switch takes the grades out, and then nothing is asked for", async () => {
  const { shopMod, asked, settings, file } = await start();
  await shopMod.firstLabels(request);
  await settings.update({ brokerLabels: false, brawlSkills: false });
  await shopMod.refreshLabels(request);
  await shopMod.firstLabels({ ...request, now: NOW + 7200 });
  expect(asked.count).toBe(1);
  expect(shopMod.source.labels).toBeNull();
  expect(await readLabels(file)).toBeNull();
});

test("the options go into the mod at once, also without the numbers, and the same options change nothing", async () => {
  const { shopMod, asked, settings } = await start();
  expect(shopMod.source.options).toEqual({
    draft: true,
    skills: true,
    ults: false,
    objectives: null,
    counters: {
      title: "Match counters",
      tags: { S: "Strong", L: "Lane", M: "Match", C: "Option" },
      items: {},
    },
  });
  asked.fails = true;
  await settings.update({ objectiveTimers: true, ultTimers: true });
  await expect(shopMod.refreshLabels(request)).rejects.toThrow("no network");
  expect(shopMod.source.options).toMatchObject({
    ults: true,
    objectives: { bridge: "Bridge buffs", up: "Alive" },
    counters: {
      title: "Match counters",
      items: {
        "1": [
          "Item 1",
          "s",
          800,
          "items/spirit/item_1_psd.vtex",
          "Buy against heavy healing or lifesteal. Use it on enemies in a fight.",
        ],
      },
    },
  });
  await settings.update({ brokerLabels: false, brawlSkills: false, shopCounters: false });
  await shopMod.refreshLabels(request);
  await shopMod.refreshLabels(request);
  expect(asked.changed).toBe(2);
  expect(shopMod.source.options).toMatchObject({ draft: false, skills: false, ults: true, counters: null });
});

test("options change before assets load, and an older fetch cannot put labels back after they turn off", async () => {
  const { shopMod, asked, settings, file } = await start();
  asked.ready = false;
  await settings.update({ objectiveTimers: true });
  await shopMod.refreshLabels(request);
  expect(asked.changed).toBe(1);
  expect(shopMod.source.options?.objectives).toMatchObject({ bridge: "Bridge buffs" });

  asked.ready = true;
  asked.hold = () => undefined;
  const pending = shopMod.refreshLabels(request);
  await settings.update({ brokerLabels: false, brawlSkills: false });
  await shopMod.refreshLabels(request);
  asked.hold();
  await pending;
  expect(shopMod.source.labels).toBeNull();
  expect(await readLabels(file)).toBeNull();
});
