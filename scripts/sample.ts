/**
 * Writes the sample data of the screens from real answers of the API, for "npm run dev:ui" and the web prototype.
 * Usage: npx tsx scripts/sample.ts <bases.json from "cli base --all --json"> <output folder> [hero names]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { API_SHARE, BADGE_ORACLE, BROKER_IS_OPEN } from "../src/core/config.ts";
import type { AppState, HistoryRow, MatchView } from "../src/core/contract.ts";
import { markOf } from "../src/core/rising.ts";
import { PUBLISHED_VERSION } from "../src/core/saved.ts";
import { basesOf, slotKey } from "../src/core/style.ts";
import type { Author, BaseResult } from "../src/core/types.ts";
import { scopeText } from "../src/core/present.ts";
import { insightsOf } from "../src/core/insights.ts";
import { lobbyOf } from "../src/core/lobby.ts";
import { playersOf } from "../src/core/players.ts";
import { type PlayedMatch, profileOf } from "../src/core/profile.ts";
import { type BuildView, buildView, heroPage, heroView } from "../src/core/view.ts";
import { createApi } from "../src/data/api.ts";
import { openBudget } from "../src/data/budget.ts";
import { createClient } from "../src/data/client.ts";
import { computeMatch } from "../src/data/matchups.ts";
import { openPublished } from "../src/data/published.ts";
import {
  loadBrawl,
  loadBrawlTiers,
  loadBroker,
  loadCommunity,
  loadMeta,
  loadSpans,
  loadTiers,
} from "../src/data/meta.ts";
import { readPool } from "../src/data/pool.ts";
import { rankRows } from "../src/main/screen.ts";

const npm = JSON.parse(await readFile("package.json", "utf8")) as { version: string };
const [file, folder, ...heroNames] = process.argv.slice(2);
if (!file || !folder) throw new Error("Usage: sample.ts <bases.json> <output folder> [hero names]");
const results = JSON.parse(await readFile(file, "utf8")) as BaseResult[];
const api = createApi(
  createClient({
    ...{ cacheDir: ".cache/api", budget: openBudget(".cache/budget.json"), share: API_SHARE },
    published: openPublished({ version: PUBLISHED_VERSION }),
  }),
);
const now = Math.floor(Date.now() / 1000);
const minBadge = BADGE_ORACLE;
const { assets } = await api.assets();
// Written by "cli base --all".
const pool = await readPool(".cache/pool.json");
const meta = await loadMeta(api, { minBadge, now });
const idOf = (name: string): number => {
  const hero = assets.heroes.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
  if (!hero) throw new Error(`There is no hero called ${name}`);
  return hero.id;
};
const basesFor = (heroId: number) => basesOf(results.find((result) => result.heroId === heroId));
/** Authors sign their builds and name the groups as they like, so the sample leaves every such text out. */
const unsigned = (view: BuildView): BuildView => ({
  ...view,
  ...(view.others ? { others: view.others.map(unsigned) } : {}),
  source: view.source
    .replace(/published build (\d+), ".*?"\.(?= |$)/s, "published build $1.")
    .replace(/published builds, starting with ".*?"\.(?= |$)/s, "published builds."),
});
const save = (name: string, value: unknown): Promise<void> => writeFile(join(folder, name), JSON.stringify(value));
await mkdir(folder, { recursive: true });

// Matches that never happened, calculated by the real code.
const teams = [
  ["Seven", "Vindicta,Infernus,Lash,Venator,Drifter,Graves"],
  ["Shiv", "Abrams,Billy,Ivy,Sinclair,Haze,Wraith"],
  ["Drifter", "Mina,Haze,Lash,Mo & Krill,Seven,Infernus"],
  ["Haze", "Infernus,Wraith,Lash,Dynamo,McGinnis,Shiv"],
  ["Haze", "Abrams,Pocket,Viscous,Vyper,Yamato,Holliday"],
] as const;
const builds: Record<string, BuildView> = {};
const history: HistoryRow[] = [];
let match: MatchView | null = null;
for (const [index, [me, others]] of teams.entries()) {
  const heroId = idOf(me);
  const enemies = others.split(",").map(idOf);
  const [base] = basesFor(heroId);
  if (!base) throw new Error(`${me} has no base in this file`);
  const matchId = String(1001 + index);
  const roster = { heroId, enemies, laneEnemies: enemies.slice(0, 2) };
  const [build, ...rest] = await Promise.all(
    basesFor(heroId).map((own) => computeMatch(api, assets, { matchId, roster, partial: false, base: own, now, pool })),
  );
  if (!build) continue;
  const view = unsigned(buildView({ ...build, ...(rest.length > 0 ? { others: rest } : {}) }, assets));
  const [hero, team] = [heroView(assets, heroId), enemies.map((id) => heroView(assets, id))];
  match ??= {
    ...{ matchId, status: "imported", delivery: "imported", hero, enemies: team },
    ...{ laneEnemies: roster.laneEnemies, partial: false, build: view },
  };
  builds[matchId] = view;
  const at = (now - index * 5400 - 600) * 1000;
  history.push({
    matchId,
    at,
    hero,
    enemies: team,
    swaps: view.swaps.length,
    delivery: "imported",
    partial: false,
  });
}

const spans = await loadSpans(api, now);
const marks = new Map(
  results.flatMap((result) =>
    basesOf(result).map((base) => [`${result.heroId} ${slotKey(base)}`, markOf(result.heroId, base, results, spans)]),
  ),
);
const own = meta.heroes.values().next().value;
const state: AppState = {
  language: "en",
  namesLanguage: null,
  update: {
    version: npm.version,
    status: "none",
    next: null,
    reachable: true,
    automatic: true,
    isChecking: false,
    percent: 0,
  },
  needsRestart: false,
  loaded: true,
  setup: { done: true, running: false, steps: [] },
  status: "Both builds for this match are in the game.",
  match,
  lobby: match && `match ${match.matchId}`,
  paused: false,
  gameOpen: true,
  mod: "active",
  data: {
    at: now * 1000,
    offline: false,
    key: "",
    scope: own ? scopeText(assets, own, minBadge) : null,
  },
  updating: null,
  heroes: assets.heroes
    .map((hero): AppState["heroes"][number] => {
      const own = meta.heroes.get(hero.id);
      const list = basesFor(hero.id);
      return {
        ...heroView(assets, hero.id),
        art: hero.art,
        numbers: own ? { winRate: own.wins / own.matches, matches: own.matches, pick: own.pick } : null,
        base: list.length > 0 ? "installed" : "none",
        styles: list.map((base, index) => {
          const { style, sample } = base;
          const focus = assets.abilities.find(({ id }) => id === base.focus)?.name;
          return {
            ...{ key: slotKey(base), name: style.name, ...(focus ? { focus } : {}) },
            ...{ winRate: sample.wins / sample.matches, matches: sample.matches },
            ...{ at: sample.until * 1000, chosen: index === 0, mark: marks.get(`${hero.id} ${slotKey(base)}`) ?? null },
          };
        }),
        reason: list.length > 0 ? null : "Not enough matches at any rank in the last 30 days.",
        lastMatchAt: history.find((row) => row.hero.id === hero.id)?.at ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en")),
  hasUsage: true,
  hasBroker: BROKER_IS_OPEN && (assets.offers?.length ?? 0) > 0,
  notices: [],
  rankChange: null,
  settings: {
    ...{ minBadge, accountId: 1, keepSelected: false, startWithWindows: true, autoCopy: true, notify: true },
    ...{ notifySound: true, showOnMatch: false, discord: true, snow: true, startScreen: "match" },
    ...{ autoUpdate: true, closeToTray: true, hardwareAcceleration: true },
    ...{
      theme: "season",
      language: "en",
      namesLanguage: null,
      textSize: 100,
      strongContrast: false,
      heroesTable: false,
      usage: null,
      brokerLabels: true,
      brawlSkills: true,
      objectiveTimers: false,
      ultTimers: false,
      shopCounters: false,
    },
  },
  ranks: rankRows(assets),
  hasApiKey: false,
  hasChanges: true,
  edition: "setup",
  folders: { chosen: false, game: "C:/Games/Deadlock", data: "C:/Hexed" },
};
await save("state.json", { state, history, builds });
// A player that does not exist: the numbers only fill the screen.
const played = Array.from({ length: 64 }, (_, index): PlayedMatch => {
  const roll = (index * 7919 + 13) % 97;
  const kept = history[index]; // The newest are the ones in the history of the app.
  const heroId = kept?.hero.id ?? idOf(["Haze", "Lash", "Seven", "Haze", "Shiv"][(roll * 3 + index) % 5] ?? "Haze");
  return {
    ...{
      matchId: kept ? Number(kept.matchId) : 900 - index,
      heroId,
      at: now - (index * index + index) * 1200 - 600,
      duration: 1500 + roll * 14,
    },
    ...{ kills: roll % 17, deaths: 2 + (roll % 9), assists: 4 + (roll % 15), souls: 21_000 + roll * 330 },
    ...{ won: roll === 5 ? null : roll % 9 < 5, ranked: index % 3 > 0, change: index % 3 > 0 ? 350 : null },
    brawl: false,
  };
}).map((match) => (match.won || match.change === null ? match : { ...match, change: match.won === null ? 0 : -350 }));
const brawls = played
  .filter(({ won }, index) => won !== null && index % 4 === 2)
  .map((match, index) => ({
    ...{ ...match, matchId: 700 - index, at: match.at - 5400, duration: 600 + (match.duration % 480) },
    ...{ souls: 36_000 + (match.souls % 14_000), ranked: false, change: null, brawl: true },
  }));
// Invented players around the heroes of the sample match.
const NAMES =
  "Sample player,Moth,Brass Lantern,ninefold,Okapi,Vesper,Tin Whistle,halfmoon,Dredge,Pigeon,Saltwater,Orrin";
const known = NAMES.split(",").map((name, index) => ({ id: index + 1, name }));
const friendsOf: Record<number, number[]> = { 1: [2, 3], 8: [9], 10: [11] };
const people = new Map(known.map(({ id, name }) => [id, { name, image: null, friends: friendsOf[id] ?? [] }]));
const badges = new Map(known.map(({ id }) => [id, [82, 83, 76, 91, 84, 0, 85, 81, 92, 75, 83, 86][id - 1] ?? 0]));
const allies = ["Haze", "McGinnis", "Shiv", "Abrams", "Dynamo"].map(idOf);
const players = [...(match?.hero ? [match.hero.id] : []), ...allies, ...(match?.enemies ?? []).map(({ id }) => id)].map(
  (heroId, index) => ({ accountId: index + 1, heroId, isAlly: index < 6, lane: 1 + (index % 3) }),
);
const shared = { me: 1, party: [1, 2, 3], people, badges };
await save("lobby.json", {
  match: lobbyOf(assets, { ...shared, players }),
  party: lobbyOf(assets, { ...shared, players: null }),
});
// More people for the search, some with almost the same name.
const others = "MOTH,mothwing,Lost Moth,moth in a lamp,The Moth King,mothball".split(",").map((name, index) => ({
  id: 101 + index,
  name,
}));
[92, 85, 81, 76, 64, 0].forEach((badge, index) => badges.set(101 + index, badge));
const found = [...known, ...others].map(({ id: accountId, name }) => ({
  accountId,
  name,
  image: null,
  matches: (accountId * 37) % 90,
}));
await save("players.json", playersOf(assets, found, badges));
await save(
  "profile.json",
  profileOf(assets, {
    person: null,
    rank: { badge: 82, progress: 46_890, at: now },
    seasons: await api.seasons(),
    matches: [...played, ...brawls],
    at: Date.now(),
  }),
);
await save("insights.json", insightsOf(assets, { meta, bases: results, pool }));

const names: Record<string, { name: string; author: Author | null; groups: string[] }> = {};
const wanted = heroNames.length > 0 ? heroNames.map(idOf) : assets.heroes.map(({ id }) => id);

// With every hero these two files would be larger than the rest of the sample together.
const graded = [null, ...wanted];
const taken: Record<string, unknown> = {};
for (const badge of [minBadge, 111])
  for (const heroId of graded)
    taken[`${heroId} ${badge}`] = await loadBroker(api, assets, { heroId, minBadge: badge, now });
await save("broker.json", taken);
const brawl: Record<string, unknown> = {};
for (const heroId of wanted) brawl[heroId] = await loadBrawl(api, assets, { heroId, now });
await save("brawl.json", brawl);
const tiers: Record<string, unknown> = {};
for (const heroId of graded)
  tiers[String(heroId)] = await loadTiers(api, assets, { heroId, minBadge, now, shown: minBadge });
tiers.brawl = await loadBrawlTiers(api, assets, now);
await save("tiers.json", tiers);
for (const heroId of wanted) {
  const used = basesFor(heroId).flatMap(({ source }) => source.buildId ?? []);
  const community = await loadCommunity(api, { heroId, minBadge, now, bases: used });
  const bases = basesFor(heroId).map((base) => unsigned(buildView(base, assets, minBadge)));
  for (const { buildId, name, author, categories } of community)
    names[buildId] = {
      name,
      author,
      groups: categories.filter(({ mods }) => mods.length > 0).map((group) => group.name),
    };
  const anonymous = community.map((build) => ({
    ...build,
    name: `Build ${build.buildId}`,
    author: null,
    categories: build.categories.map((group, index) => ({ ...group, name: `Group ${index + 1}` })),
  }));
  const standing = basesFor(heroId).map(({ style }) => marks.get(`${heroId} ${style.key}`) ?? null);
  await save(
    `hero-${heroId}.json`,
    heroPage(heroId, { assets, meta, bases, marks: standing, community: anonymous, shown: minBadge }),
  );
}
// The real names stay on this computer: git ignores the file, and the web prototype leaves it out.
await save("names.local.json", names);
console.log(`${wanted.length} heroes and ${teams.length} matches in ${folder}`);
