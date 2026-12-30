import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { DAY_S } from "../src/core/config.ts";
import { adoption, type HeroData, mainShare } from "../src/core/heroData.ts";
import { decodeHeroBuild, encodeHeroBuild } from "../src/core/heroBuild.ts";
import { baseHeroBuild } from "../src/core/present.ts";
import type { Assets, BaseBuild, Hero, Item } from "../src/core/types.ts";
import { type Api, createApi } from "../src/data/api.ts";
import { toHeroBuild } from "../src/data/builds.ts";
import { wholeBuildSchema } from "../src/data/schemas.ts";
import { computeBases } from "../src/data/bases.ts";
import { createClient } from "../src/data/client.ts";
import { loadMains, loadMatchups, loadPeriod, orShorter, sameRun, withBuild } from "../src/data/heroes.ts";
import { computeMatch } from "../src/data/matchups.ts";
import { loadCommunity, loadMeta, loadSpans } from "../src/data/meta.ts";
import { NO_ART } from "./helpers.ts";

/** A small server: every answer follows from the query, so that the totals and the parts always agree. */
const NOW_S = Math.floor(Date.UTC(2026, 11, 23, 6) / 1000);
const hero: Hero = {
  id: 1,
  className: "hero_1",
  name: "Hero 1",
  image: null,
  art: NO_ART,
  abilities: [11, 12, 13, 14],
};
const items = Array.from({ length: 24 }, (_, index) => {
  const tier = (Math.floor(index / 6) + 1) as Item["tier"];
  const cost = [800, 1600, 3200, 6400][tier - 1];
  const slot = (["weapon", "vitality", "spirit"] as const)[index % 3];
  return { id: 100 + index, className: `item_${index}`, name: `Item ${index}`, tier, cost, slot, components: [] };
}) as unknown as Item[];
const assets = { heroes: [hero], items, abilities: [], ranks: [] } as unknown as Assets;
const enemies = [2, 3, 4, 5, 6, 7];

const [sampleBuild] = JSON.parse(readFileSync("test/fixtures/api-build-951864-2026-12-23.json", "utf8")) as [
  { hero_build: Record<string, unknown> },
];

let folder: string;
let clock: number;
/** Answers with this status instead, for the calls that match. */
let fail: (query: { path: string; badge: number; days: number; url: URL }) => number | "offline" | null;
/** Matches of the hero per day at any rank. */
let perDay: number;
/** Share of the players who buy each item, by its slot. */
let usual: Record<string, number>;
/** Matches of build 4 of hero 13, by the days of the question, for a build that just came out. */
let fresh: ((days: number) => number) | null;
/** The same for the players who bought one item early, with how often they win. */
let buyers: { shares: Record<string, number>; wins: number } | null;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed-data-"));
  [clock, fail, perDay, buyers, fresh] = [NOW_S * 1000, () => null, 1000, null, null];
  usual = { weapon: 0.6, vitality: 0.6, spirit: 0.6 };
});
afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }));

/** Who mains the hero, and not how much everybody played. */
const isMains = (url: URL): boolean =>
  url.pathname.endsWith("scoreboards/players") && url.searchParams.get("min_matches") !== "1";

function server(url: URL): Response {
  const path = url.pathname;
  const get = (name: string): string | null => url.searchParams.get(name);
  const days = (clock / 1000 - Number(get("min_unix_timestamp"))) / DAY_S;
  const failure = fail({ path, badge: Number(get("min_average_badge")), days, url });
  if (failure === "offline") throw new TypeError("fetch failed");
  if (failure) return new Response("", { status: failure });
  const total = Math.round(perDay * days);
  const row = (matches: number) => ({ wins: Math.round(matches / 2), matches: Math.round(matches) });
  const purchases = (bucket: number, matches: number) =>
    items.map(({ id, tier, slot }) => {
      return { item_id: id, bucket, ...row(matches * (usual[slot] ?? 0)), avg_buy_time_s: tier * 420 };
    });
  if (path.endsWith("scoreboards/players")) {
    if (isMains(url)) return Response.json([{ account_id: 5, ...row(100) }]);
    // Everybody with the hero: the second one is not a main.
    return Response.json([5, 6].map((account_id) => ({ account_id, ...row(total / 2) })));
  }
  if (path.endsWith("hero-stats")) return Response.json([1, 13].map((hero_id) => ({ hero_id, ...row(total) })));
  if (path.endsWith("hero-counter-stats"))
    return Response.json(
      enemies.map((id) => ({ hero_id: 1, enemy_hero_id: id, wins: 1, matches_played: Math.round(total / 10) })),
    );
  if (path.endsWith("item-stats")) {
    const anchor = Number(get("include_item_ids"));
    if (anchor) {
      const { shares, wins } = buyers ?? { shares: {}, wins: 0 };
      return Response.json(
        items.map(({ id, tier, slot }) => {
          const matches = Math.round(total * 0.1 * (id === anchor ? 1 : (shares[slot] ?? 0)));
          return { item_id: id, bucket: 1, matches, wins: Math.round(matches * wins), avg_buy_time_s: tier * 420 };
        }),
      );
    }
    if (get("bucket") === "enemy_hero") return Response.json(enemies.flatMap((id) => purchases(id, total / 10)));
    return Response.json(purchases(1, get("account_ids") ? total / 2 : total));
  }
  if (path.endsWith("hero-build-stats")) {
    const month = days < 8 ? days / 30 : 1;
    return Response.json(
      [
        { hero_id: 13, hero_build_id: 951864, ...row(3000 * month) },
        { hero_id: 13, hero_build_id: 2, ...row(9000 * month) },
        { hero_id: 7, hero_build_id: 3, ...row(20_000) },
        ...(fresh ? [{ hero_id: 13, hero_build_id: 4, ...row(fresh(days)) }] : []),
      ].map((each) => ({ ...each, players: 500 })),
    );
  }
  if (path.endsWith("/v1/builds"))
    return Response.json([
      { hero_build: { ...sampleBuild.hero_build, author_account_id: 77 } },
      { hero_build: { ...sampleBuild.hero_build, hero_build_id: 2, author_account_id: 78 } },
      { hero_build: { ...sampleBuild.hero_build, hero_build_id: 4, author_account_id: 78 } },
    ]);
  if (path.endsWith("/v1/players/steam"))
    return Response.json([
      { account_id: 77, personaname: "Sample", avatarfull: "https://avatars.steamstatic.com/a_full.jpg" },
      { account_id: 78, personaname: "Other", avatarfull: "https://example.com/track.png", realname: "Hidden" },
    ]);
  return Response.json([]);
}
const open = (): Api =>
  createApi(
    createClient({
      cacheDir: folder,
      now: () => clock,
      sleep: async () => undefined,
      fetch: async (url) => server(new URL(String(url))),
    }),
  );
async function dataOf(loaded: Awaited<ReturnType<typeof loadPeriod>>): Promise<HeroData> {
  const data = await loaded.hero(1);
  if (!data) throw new Error("The hero has no data");
  return data;
}
const smallBase = {
  heroId: 1,
  style: { key: "gun", name: "Gun" },
  source: { kind: "computed" },
  path: { early: [{ itemId: 100 }], mid: [{ itemId: 107 }], late: [{ itemId: 114 }], hyper: [] },
  options: { early: [], mid: [], late: [] },
  ...{ situational: [], sell: [], core: [], abilityOrder: [], cleanup: [], missing: [] },
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: NOW_S },
} satisfies BaseBuild;
const request = { minBadge: 81, now: NOW_S, heroIds: [1], fresh: true };

test("a rank that is only late is not replaced by a lower one, whatever stopped it", async () => {
  for (const problem of [429, "offline"] as const) {
    fail = ({ path, badge }) => (badge === 81 && path.endsWith("hero-stats") ? problem : null);
    const { results } = await computeBases(open(), assets, request);
    expect(results).toMatchObject([{ heroId: 1, temporary: true }]);
    expect(results[0]).not.toHaveProperty("build");
  }
});

test("mains that are late make the hero wait, and mains that failed are named in the base", async () => {
  fail = ({ url }) => (isMains(url) ? "offline" : null);
  expect((await computeBases(open(), assets, request)).results).toMatchObject([{ temporary: true }]);
  // Who they are, and then how much they played.
  for (const isAsked of [isMains, (url: URL) => url.searchParams.get("min_matches") === "1"]) {
    fail = ({ url }) => (url.pathname.endsWith("scoreboards/players") && isAsked(url) ? 404 : null);
    const [result] = (await computeBases(open(), assets, request)).results;
    expect(result).toMatchObject({ build: { missing: expect.arrayContaining(["mains"]) as unknown } });
    expect(result).not.toHaveProperty("temporary");
  }
});

test("the share of the mains stays the same while a new patch gets more matches every day", async () => {
  const api = open();
  const period = { minBadge: 81, since: NOW_S - DAY_S, until: NOW_S, variant: "patch" };
  for (let day = 0; day < 4; day++) {
    const data = await dataOf(await loadPeriod(api, assets, period, true));
    const mains = await loadMains(api, period, period, 1, true);
    const full = await withBuild(api, period, data, mains, undefined, { daily: true, fresh: true });
    expect(mainShare(full.data, 100)).toBeCloseTo(0.6, 2);
    // The same again from the disk, where nobody has an account.
    expect((await loadMains(api, period, period, 1))?.matches).toBe(mains?.matches);
    clock += DAY_S * 1000;
  }
});

test("a build whose purchases do not arrive is not counted, and without the first one no other speaks for it", async () => {
  const period = { minBadge: 81, since: NOW_S - 20 * DAY_S, until: NOW_S, variant: "30d" };
  const api = open();
  const data = await dataOf(await loadPeriod(api, assets, period, true));
  const published = (await api.publishedBuild(951864)) ?? undefined;
  const joinedWithout = async (lost: number) => {
    fail = ({ url }) => (url.searchParams.get("hero_build_id") === String(lost) ? 404 : null);
    return withBuild(api, period, data, undefined, published, { daily: false, fresh: true, also: [2, 3] });
  };
  // An answer that arrived once stays on the disk and counts later.
  const none = await joinedWithout(951864);
  expect([none.joined, none.data.path]).toEqual([[], undefined]);
  fail = () => null;
  await rm(folder, { recursive: true });
  const some = await joinedWithout(2);
  expect([some.joined, some.data.path?.matches]).toEqual([[951864, 3], 23_000]);
  expect((await joinedWithout(0)).joined).toEqual([951864, 2, 3]);
});

test("nothing about other people goes to the disk", async () => {
  await computeBases(open(), assets, request);
  const shown = await loadCommunity(open(), { heroId: 13, minBadge: 81, now: NOW_S });
  expect(shown.some(({ author }) => author?.name === "Sample")).toBe(true);
  const files = await readdir(folder);
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const text = await readFile(join(folder, file), "utf8");
    expect(text, file).not.toMatch(/account_id"|personaname|Sample"|avatars\./);
  }
});

test("a style that only the purchases show gets its own base, and the match reads the same players again", async () => {
  const styles = async (): Promise<BaseBuild[]> => {
    await rm(folder, { recursive: true, force: true });
    const [result] = (await computeBases(open(), assets, request)).results;
    if (!result || !("build" in result)) throw new Error("No base");
    return [result.build, ...(result.others ?? [])];
  };
  const anchored = (bases: BaseBuild[]): BaseBuild[] => bases.filter(({ source }) => source.anchor !== undefined);
  usual = { weapon: 0.8, vitality: 0.5, spirit: 0.12 };
  buyers = { shares: { spirit: 0.8, vitality: 0.3, weapon: 0.02 }, wins: 0.5 };
  const [spirit, ...rest] = anchored(await styles());
  if (!spirit) throw new Error("No spirit base");
  expect(rest).toEqual([]);
  expect(spirit).toMatchObject({
    style: { key: "spirit" },
    source: { kind: "computed" },
    sample: { matches: 725, wins: 363 },
  });
  expect(assets.items.find(({ id }) => id === spirit.source.anchor)).toMatchObject({ slot: "spirit", cost: 1600 });
  expect(baseHeroBuild(spirit, assets).description).toMatch(/players who bought Item \d+ early in the last 7 days/);

  const asked: string[] = [];
  fail = ({ url }) => {
    if (url.searchParams.has("include_item_ids")) asked.push(url.search);
    return null;
  };
  await rm(folder, { recursive: true, force: true });
  const roster = { heroId: 1, enemies, laneEnemies: [] };
  const match = await computeMatch(open(), assets, { matchId: "1", roster, partial: false, base: spirit, now: NOW_S });
  expect(asked.some((search) => search.includes(`include_item_ids=${spirit.source.anchor}`))).toBe(true);
  expect(match.base.style.key).toBe("spirit");

  // When the API stops while the app looks for melee, the spirit base stays, and the hero is tried again.
  const brawl = { ...assets, items: items.map((item) => (item.id === 109 ? { ...item, melee: true } : item)) };
  fail = ({ url }) => (url.searchParams.get("include_item_ids") === "109" ? 503 : null);
  await rm(folder, { recursive: true, force: true });
  const [stopped] = (await computeBases(open(), brawl, request)).results;
  expect(stopped).toMatchObject({ temporary: true, others: [{ style: { key: "spirit" } }] });
  fail = () => null;

  // Players who buy the item but play as everybody else, or who lose with it, are not a new style.
  buyers = { shares: usual, wins: 0.5 };
  expect(anchored(await styles())).toEqual([]);
  buyers = { shares: { spirit: 0.8, vitality: 0.3, weapon: 0.02 }, wins: 0.3 };
  expect(anchored(await styles())).toEqual([]);
});

test("a match after the daily run asks the API for nothing, and the first hero page only for the last days", async () => {
  const [base] = (await computeBases(open(), assets, request)).results;
  if (!base || !("build" in base)) throw new Error("No base");
  const paid: string[] = [];
  fail = ({ path }) => {
    if (path.includes("analytics")) paid.push(path);
    return null;
  };
  clock += 20 * 3_600_000;
  const roster = { heroId: 1, enemies, laneEnemies: [] };
  const now = clock / 1000;
  await computeMatch(open(), assets, { matchId: "1", roster, partial: false, base: base.build, now });
  await loadMeta(open(), { minBadge: 81, now });
  expect(paid).toEqual([]);
  // The first hero page asks what took off, for all heroes: the builds of the week and of two days, and the heroes of
  // the two days. The daily run already asked for the builds of the month, because of a picked build of hero 1. The
  // next pages are free.
  await loadCommunity(open(), { heroId: 1, minBadge: 81, now });
  const asked = paid.splice(0).map((path) => path.split("/").at(-1));
  expect(asked.toSorted()).toEqual(["hero-build-stats", "hero-build-stats", "hero-stats"]);
  await loadCommunity(open(), { heroId: 13, minBadge: 81, now });
  expect(paid).toEqual([]);
  // The next run reads everything again.
  await computeBases(open(), assets, { ...request, now });
  expect(paid.length).toBeGreaterThan(5);
});

test("the marks compare the items of the last week with the month before the last one", async () => {
  const asked: number[][] = [];
  fail = ({ path, url }) => {
    const [since, until] = ["min", "max"].map((name) => Number(url.searchParams.get(`${name}_unix_timestamp`)));
    const today = Math.floor(NOW_S / DAY_S);
    if (path.endsWith("item-stats")) asked.push([since, until].map((at) => (at ? today - (at ?? 0) / DAY_S : 0)));
    return null;
  };
  const { bought } = await loadSpans(open(), NOW_S);
  expect(asked.toSorted((a, b) => (a[0] ?? 0) - (b[0] ?? 0))).toEqual([
    [7, 0],
    [60, 30],
  ]);
  expect(bought).toMatchObject({ days: 7 });
});

test("a query that runs out of time shortens the whole period, not only itself", async () => {
  const api = open();
  fail = ({ path, days, url }) =>
    path.endsWith("item-stats") && !url.searchParams.has("hero_id") && days > 20 ? 504 : null;
  const month = { minBadge: 81, since: NOW_S - 30 * DAY_S, until: NOW_S, variant: "30d" };
  const [used, loaded] = await orShorter(month, (period) => loadPeriod(api, assets, period, true));
  expect((used.until - used.since) / DAY_S).toBeLessThan(15);
  expect(adoption(await dataOf(loaded), 100)).toBeCloseTo(0.6, 2);
});

test("a daily run over the answers of yesterday never mixes the two days", async () => {
  await computeBases(open(), assets, request);
  clock += DAY_S * 1000;
  const next = { ...request, now: clock / 1000 };
  const isShared = ({ path, url }: { path: string; url: URL }): boolean =>
    path.endsWith("item-stats") && !url.searchParams.has("hero_id");
  for (const problem of [503, "offline"] as const) {
    fail = (query) => (isShared(query) ? problem : null);
    const [result] = (await computeBases(open(), assets, next)).results;
    expect(result).toMatchObject({ temporary: true });
    expect(result).not.toHaveProperty("build");
  }
  fail = (query) => (isShared(query) && query.days > 20 ? 504 : null);
  const [result] = (await computeBases(open(), assets, next)).results;
  if (!result || !("build" in result)) throw new Error("No base");
  expect((result.build.sample.until - result.build.sample.since) / DAY_S).toBeLessThan(16);
});

test("a match after a run that stopped halfway asks again for what is a day older than the rest", async () => {
  const api = open();
  const period = { minBadge: 81, since: NOW_S - DAY_S, until: NOW_S, variant: "patch" };
  const load = (each: Api) => Promise.all([each.heroStats(period), loadMatchups(each, period, 1)]);
  await load(api);
  clock += DAY_S * 1000;
  // Today's run renewed what comes for all heroes, and the limit stopped it before this hero.
  await Promise.all([api.heroStats(period, true), api.counters(period, true)]);
  const share = (matchups: Awaited<ReturnType<typeof loadMatchups>>): number => {
    const matchup = matchups.get(2);
    return (matchup?.items.get(100)?.matches ?? 0) / (matchup?.result.matches ?? 0);
  };
  expect(share((await load(api))[1])).toBeCloseTo(0.3, 2);
  expect(share((await sameRun(api, load))[1])).toBeCloseTo(0.6, 2);
});

test("a match goes on to the next period when the first one fails", async () => {
  fail = ({ path, badge }) => (path.endsWith("item-stats") && badge === 81 ? 504 : null);
  const roster = { heroId: 1, enemies, laneEnemies: [] };
  const build = await computeMatch(open(), assets, {
    matchId: "1",
    roster,
    partial: false,
    base: smallBase,
    now: NOW_S,
  });
  expect(build.scope.minBadge).toBe(71);
});

test("the hero pages use a shorter period too when the API runs out of time", async () => {
  fail = ({ path, days }) => (path.endsWith("hero-counter-stats") && days > 20 ? 504 : null);
  const { heroes } = await loadMeta(open(), { minBadge: 81, now: NOW_S });
  expect(heroes.get(1)?.matches).toBeLessThan(15_000);
});

test("a match uses the sample it has when the wider one fails", async () => {
  // 1,900 matches against each enemy: a little under the minimum, so it looks at the next rank.
  perDay = 19_000 / 30;
  const roster = { heroId: 1, enemies, laneEnemies: [] };
  for (const problem of [503, 429, "offline"] as const) {
    fail = ({ path, badge }) => (path.includes("analytics") && badge !== 81 ? problem : null);
    const build = await computeMatch(open(), assets, {
      matchId: "1",
      roster,
      partial: false,
      base: smallBase,
      now: NOW_S,
    });
    expect(build.scope.minBadge).toBe(81);
  }
});

test("a build of the community shows who made it, with a picture only from Steam", async () => {
  const scope = { heroId: 13, minBadge: 81, now: NOW_S };
  const shown = await loadCommunity(open(), scope);
  // The most played one of this hero comes first.
  expect(shown.map(({ buildId, result }) => [buildId, result.matches])).toEqual([
    [2, 9000],
    [951864, 3000],
  ]);
  expect(shown.map(({ author }) => author)).toEqual(
    expect.arrayContaining([
      { name: "Sample", image: "https://avatars.steamstatic.com/a_full.jpg" },
      { name: "Other", image: null },
    ]),
  );
  expect(JSON.stringify(shown)).not.toContain("Hidden");
});

test("the builds of the community show up without their authors when the profiles do not answer", async () => {
  fail = ({ path }) => (path.endsWith("/players/steam") ? 500 : null);
  const shown = await loadCommunity(open(), { heroId: 13, minBadge: 81, now: NOW_S });
  expect(shown).toHaveLength(2);
  expect(shown.every(({ author }) => author === null)).toBe(true);
});

test("a build that took off comes first, from Oracle for every rank, unless it already has a base", async () => {
  // All its 1,400 matches are of the last week, so the month has no more than the week.
  fresh = (days) => Math.min(1400, Math.round(days * 200));
  const badges = new Set<number>();
  fail = ({ path, badge, days }) => {
    if (path.endsWith("hero-build-stats") && days < 8) badges.add(badge);
    return null;
  };
  const scope = { heroId: 13, minBadge: 101, now: NOW_S };
  const [first, ...others] = await loadCommunity(open(), scope);
  expect(first).toMatchObject({ buildId: 4, rise: { before: 0 }, result: { minBadge: 81 } });
  expect(first?.rise?.now).toBeCloseTo(0.2, 1);
  expect(others.every(({ rise, buildId }) => !rise && buildId !== 4)).toBe(true);
  expect([...badges]).toEqual([81]);
  const known = await loadCommunity(open(), { ...scope, bases: [4] });
  expect(known.some(({ rise }) => rise)).toBe(false);
});

test("the builds of the community show up when the last days do not answer", async () => {
  fail = ({ path, days }) => (path.endsWith("hero-build-stats") && days < 8 ? 500 : null);
  const shown = await loadCommunity(open(), { heroId: 13, minBadge: 81, now: NOW_S });
  expect(shown.map(({ buildId }) => buildId)).toEqual([2, 951864]);
});

test("a copied build keeps its items, notes and points, and names the original", () => {
  const [whole] = wholeBuildSchema.parse([sampleBuild]);
  if (!whole) throw new Error("No build");
  const build = toHeroBuild(whole);
  expect(build.originId).toBe(951864);
  expect(build.categories.length).toBeGreaterThan(0);
  expect(build.abilitySteps).toHaveLength(whole.hero_build.details.ability_order?.currency_changes?.length ?? 0);
  const back = decodeHeroBuild(encodeHeroBuild(build));
  expect(back.categories.map(({ mods }) => mods.map(({ itemId }) => itemId))).toEqual(
    build.categories.map(({ mods }) => mods.map(({ itemId }) => itemId)),
  );
  const [category] = whole.hero_build.details.mod_categories ?? [];
  const [mod] = category?.mods ?? [];
  if (!mod) throw new Error("No item");
  mod.annotation = "é".repeat(2000);
  expect(() => encodeHeroBuild(toHeroBuild(whole))).not.toThrow();
});

test("the own picture is asked from Steam again, and the one of other people is not", async () => {
  const asked: URL[] = [];
  const client = createClient({
    cacheDir: null,
    fetch: (input) => {
      asked.push(new URL(String(input)));
      return Promise.resolve(Response.json([]));
    },
  });
  const api = createApi(client);
  await api.profiles([77], { live: true });
  await api.profiles([78]);
  expect(asked.map(({ searchParams }) => searchParams.get("refresh"))).toEqual(["true", null]);
});

test("heroes kept by a version that left the models out are asked again, once and only with network", async () => {
  const viper = { id: 1, class_name: "hero_viper", name: "Vyper" };
  const hero_select = "https://x/assets/models/heroes_staging/viper/viper/hero_select.glb";
  let heroes: object[] | null = [viper];
  let asked = 0;
  const load = async () => {
    const client = createClient({
      cacheDir: folder,
      now: () => clock,
      sleep: async () => undefined,
      fetch: (input) => {
        const isHeroes = new URL(String(input)).pathname.endsWith("/heroes");
        if (isHeroes) asked++;
        if (!heroes) return Promise.reject(new TypeError("offline"));
        return Promise.resolve(Response.json(isHeroes ? heroes : []));
      },
    });
    return (await createApi(client).assets()).assets.heroes[0];
  };
  await load();
  heroes = null;
  expect(await load()).toMatchObject({ className: "hero_viper" });
  heroes = [{ ...viper, models: { hero_select } }];
  asked = 0;
  expect(await load()).toMatchObject({ model: "models/heroes_staging/viper/viper" });
  expect(await load()).toMatchObject({ model: "models/heroes_staging/viper/viper" });
  expect(asked).toBe(1);
});
