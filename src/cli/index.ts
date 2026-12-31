import { hyperItems } from "../core/path.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { text as textOf } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { API_HOUR, API_SHARE, BADGE_ORACLE, DAY_S } from "../core/config.ts";
import { decodeBuildCode, encodeBuildCode } from "../core/buildCode.ts";
import { crowdOf } from "../core/crowd.ts";
import { decodeKv3 } from "../core/kv3.ts";
import { PUBLISHED_VERSION } from "../core/saved.ts";
import { basesOf } from "../core/style.ts";
import { baseHeroBuild, itemNote, sampleText, seedHeroBuild, stepText, teamText } from "../core/present.ts";
import {
  type Assets,
  type BaseBuild,
  type BaseResult,
  type BuildContent,
  type BuildItem,
  type Hero,
  PHASES,
  STEPS,
} from "../core/types.ts";
import { createApi } from "../data/api.ts";
import { computeBases } from "../data/bases.ts";
import { openBudget } from "../data/budget.ts";
import { ApiError, createClient } from "../data/client.ts";
import { computeMatch } from "../data/matchups.ts";
import {
  loadBrawlMarks,
  loadBrawlOrder,
  loadBrawlTiers,
  loadMarks,
  loadMeta,
  loadSpans,
  loadTiers,
} from "../data/meta.ts";
import { readPool, writePool } from "../data/pool.ts";
import { writePublished } from "../data/published.ts";
import {
  installBases,
  type InstallResult,
  type InstallTarget,
  removeBuilds,
  restoreBuilds,
} from "../game/baseInstaller.ts";
import { createBackups } from "../game/files.ts";
import { windowsProcesses } from "../game/steam.ts";

const USAGE = `Usage: npm run cli -- <command>
  heroes                      playable heroes and item counts from the API
  base <hero> | --all         base build of one hero or of all heroes
  match <hero> <enemies>      match build, with the enemies separated by commas; --lane <enemies>
  encode <hero>               build code of a base, as the in-game paste button reads it
  decode <code>               content of a build code
  publish <folder>            bases and statistics of one rank for everybody, as the daily workflow puts them online
  crowd <file>                numbers of a random group of players, to compare a profile with
  cache <copy> [action]       install | remove | backups | restore <id>, on a copy of cached_hero_builds.kv3
Options: --account <id> and --game-open to check for the game (cache), --badge <n> (default ${BADGE_ORACLE}, Oracle), --json,
  --style <gun|spirit|melee|tank> for a hero with more than one base (match, encode)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: "boolean", default: false },
    badge: { type: "string", default: String(BADGE_ORACLE) },
    account: { type: "string", default: "1" },
    "game-open": { type: "boolean", default: false },
    lane: { type: "string", default: "" },
    style: { type: "string", default: "" },
    json: { type: "boolean", default: false },
  },
});

/** What all heroes buy against each enemy, from the last "base --all". */
const POOL_FILE = ".cache/pool.json";
const CACHE = ".cache/api";
const budget = openBudget(".cache/budget.json");
const client = createClient({
  cacheDir: CACHE,
  budget,
  // The computer that publishes has no match to leave room for.
  share: positionals[0] === "publish" ? 1 : API_SHARE,
  apiKey: () => process.env.DEADLOCK_API_KEY,
  onError: (error) => console.error(`warning: ${error.message} (using the cache)`),
});
const api = createApi(client);
const print = (line = ""): void => console.log(line);
const now = (): number => Math.floor(Date.now() / 1000);
const day = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 10);

function findHero(assets: Assets, name: string): Hero {
  const wanted = name.toLowerCase();
  const hero =
    assets.heroes.find((entry) => entry.name.toLowerCase() === wanted || String(entry.id) === wanted) ??
    assets.heroes.find((entry) => entry.name.toLowerCase().includes(wanted));
  if (!hero) throw new Error(`Hero not found: ${name}`);
  return hero;
}

/** What the build panel of the game shows, with the note of each item. */
function printContent(assets: Assets, build: BuildContent & Pick<BaseBuild, "abilityOrder" | "core">): void {
  const items = new Map(assets.items.map((item) => [item.id, item]));
  const abilities = new Map(assets.abilities.map((ability) => [ability.id, ability.name]));
  const itemName = ({ itemId, imbueAbilityId }: BuildItem): string => {
    const item = items.get(itemId);
    const target = imbueAbilityId ? ` -> ${abilities.get(imbueAbilityId)}` : "";
    return `${item?.name ?? itemId} (T${item?.tier ?? "?"}${target})${build.core.includes(itemId) ? "*" : ""}`;
  };
  const line = (title: string, entries: BuildItem[]): void =>
    print(`${title.padEnd(14)} ${entries.map(itemName).join(", ")}`);
  for (const phase of PHASES) {
    line(phase, build.path[phase]);
    line(`  ${phase} options`, build.options[phase]);
  }
  line("hyper", hyperItems(build));
  if (build.counters) line("  counters", build.counters);
  line("whole match", build.situational);
  print(`${"abilities".padEnd(14)} ${build.abilityOrder.map((id) => abilities.get(id) ?? id).join(" > ")}`);
  for (const step of STEPS) print(stepText(step, build, assets));
  const optional = [
    ...PHASES.flatMap((phase) => build.options[phase]),
    ...(build.waiting ?? []),
    ...(build.counters ?? []),
    ...build.situational,
  ];
  for (const entry of [...STEPS.flatMap((step) => build.path[step]), ...optional]) {
    print(`  ${itemName(entry)}: ${itemNote(entry, assets)}`);
  }
}

/** Base that --style asks for, or the main one. */
function chosen(result: BaseResult | undefined): BaseBuild {
  const [main, ...others] = basesOf(result);
  if (!result || !main) throw new Error(result && "reason" in result ? result.reason : "No base");
  if (!values.style) return main;
  const build = [main, ...others].find(({ style }) => style.name.toLowerCase() === values.style.toLowerCase());
  if (!build) throw new Error(`This hero has no ${values.style} base`);
  return build;
}

function printBase(assets: Assets, build: BaseBuild): void {
  const itemName = (id: number): string => assets.items.find((item) => item.id === id)?.name ?? String(id);
  const { source } = build;
  print(`\nStyle: ${build.style.name}`);
  const computed = source.anchor ? `players who bought ${itemName(source.anchor)}` : "item results";
  print(`Source: ${source.kind === "published" ? `build ${source.buildId} "${source.name}"` : computed}`);
  print(`Result: ${sampleText(assets, build.sample)}`);
  if (build.mains) {
    const { players, matches, buildMatches } = build.mains;
    print(`Mains: ${players} players, ${matches} matches, ${buildMatches} with this build`);
  }
  if (build.missing.length > 0) print(`Missing data: ${build.missing.join(", ")}`);
  printContent(assets, build);
  for (const { outItemId, inItemId, reason } of build.cleanup) {
    print(`cleanup        ${itemName(outItemId)} -> ${itemName(inItemId)} (${reason})`);
  }
}

function badge(): number {
  const value = Number(values.badge);
  if (!Number.isInteger(value) || value < 0 || value > 116) throw new Error("--badge must be between 0 and 116");
  return value;
}

async function heroes(): Promise<void> {
  const { assets, at } = await api.assets();
  for (const hero of assets.heroes) {
    print(`${String(hero.id).padStart(3)}  ${hero.name.padEnd(16)} abilities ${hero.abilities.join(", ")}`);
  }
  const tiers = [1, 2, 3, 4].map((tier) => `T${tier} ${assets.items.filter((item) => item.tier === tier).length}`);
  print(`${assets.heroes.length} heroes, ${assets.items.length} purchasable items (${tiers.join(", ")})`);
  print(`Data from ${new Date(at).toISOString()}`);
}

async function base(name: string | undefined): Promise<void> {
  if (!name && !values.all) throw new Error(USAGE);
  const minBadge = badge();
  const { assets } = await api.assets();
  const heroIds = name ? [findHero(assets, name).id] : assets.heroes.map((hero) => hero.id);
  const { results, patchStart, pool } = await computeBases(api, assets, {
    minBadge,
    now: now(),
    heroIds,
  });
  if (pool) await writePool(POOL_FILE, pool);
  if (values.json) return print(JSON.stringify(results, null, 2));
  print(`Last balance patch: ${patchStart ? day(patchStart) : "unknown"}`);
  for (const result of results) {
    const hero = assets.heroes.find((entry) => entry.id === result.heroId);
    if (!values.all && "build" in result) {
      print(`\n${hero?.name}`);
      for (const build of basesOf(result)) printBase(assets, build);
    } else if ("build" in result) {
      for (const build of basesOf(result)) {
        const { path, options, situational, abilityOrder, sample, source, cleanup, missing, style } = build;
        const counts = STEPS.map((step) => (step === "hyper" ? hyperItems(build) : path[step]).length).join("/");
        print(
          `${(hero?.name ?? "").padEnd(16)} ${style.name.padEnd(6)} ${counts}+${PHASES.map((phase) => options[phase].length).join("/")}+${situational.length} items, ${abilityOrder.length} ability steps, ${cleanup.length} cleanups, ${sampleText(assets, sample)}, ${source.kind} ${source.buildId ?? ""} ${missing.join()}`,
        );
      }
    } else print(`${(hero?.name ?? "").padEnd(16)} NO BASE: ${result.reason}`);
  }
  print(`\n${results.filter((result) => "build" in result).length} of ${results.length} heroes with a base`);
}

async function match(name = "", list = ""): Promise<void> {
  const { assets } = await api.assets();
  const hero = findHero(assets, name);
  const find = (text: string): number[] =>
    text.split(",").flatMap((entry) => (entry.trim() ? [findHero(assets, entry.trim()).id] : []));
  const roster = { heroId: hero.id, enemies: find(list), laneEnemies: find(values.lane) };
  if (roster.enemies.length === 0) throw new Error(USAGE);
  const { results } = await computeBases(api, assets, { minBadge: badge(), now: now(), heroIds: [hero.id] });
  const chosenBase = chosen(results[0]);
  const started = performance.now();
  const partial = roster.enemies.length < 6;
  const build = await computeMatch(api, assets, {
    ...{ matchId: "cli", roster, partial, base: chosenBase, now: now() },
    pool: await readPool(POOL_FILE),
  });
  if (values.json) return print(JSON.stringify(build, null, 2));
  const itemName = (id: number): string => assets.items.find((item) => item.id === id)?.name ?? String(id);
  const heroName = (id: number): string => assets.heroes.find((entry) => entry.id === id)?.name ?? String(id);
  print(`${hero.name} against ${build.enemies.map(heroName).join(", ")}`);
  print(`Data: badge ${build.scope.minBadge}+, ${day(build.scope.since)} to ${day(build.scope.until)}`);
  printContent(assets, { ...build, abilityOrder: build.base.abilityOrder, core: build.base.core });
  for (const swap of build.swaps) {
    const out = swap.outItemId === undefined ? null : itemName(swap.outItemId);
    const place = !out ? "added" : swap.later ? `before ${out}` : `instead of ${out}`;
    print(`${swap.phase}: ${itemName(swap.inItemId)}, ${place}. ${teamText(swap.team, assets.heroes)}`);
  }
  if (build.swaps.length === 0) print("Nothing changed: the match build is the same as the base");
  print(`Calculated in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

async function encode(name = ""): Promise<void> {
  const { assets } = await api.assets();
  const { results } = await computeBases(api, assets, {
    minBadge: badge(),
    now: now(),
    heroIds: [findHero(assets, name).id],
  });
  print(encodeBuildCode({ ...baseHeroBuild(chosen(results[0]), assets), id: 1, updatedAt: now() }));
}

async function decode(code = ""): Promise<void> {
  const text = code || (await textOf(process.stdin));
  print(JSON.stringify(decodeBuildCode(text), null, 2));
}

function report(result: InstallResult): void {
  if (result.status === "deferred") print("Deferred: Deadlock is open");
  else if (result.status === "missing") print("The file does not exist. Open the game once");
  else print(`${result.status}: ${result.created} created, ${result.updated} updated, ${result.removed} removed`);
}

const PUBLISH_TRIES = 10;
const PUBLISH_WAIT_MS = 15 * 60_000;
/** Three days ago in the evening of Europe, when many people play and every match is already in the database. */
async function crowd(file = ""): Promise<void> {
  if (!file) throw new Error(USAGE);
  const today = Math.floor(now() / DAY_S) * DAY_S;
  const rows = await api.crowd(today - 3 * DAY_S + 19 * 3600, today - 30 * DAY_S);
  const result = crowdOf(rows, Date.now());
  if (!result) throw new Error("Too few players");
  await mkdir(dirname(resolve(file)), { recursive: true });
  await writeFile(file, JSON.stringify(result));
  print(`${file}: ${result.players} players`);
}

async function publishRank(folder: string, minBadge: number): Promise<void> {
  const { assets } = await api.assets(true);
  // One rank has them for everybody. First, because they are 0.2% of the hourly limit: at the end, a wait for the next
  // hour would keep finished bases from being written. Without them the bases still go out.
  if (minBadge === BADGE_ORACLE) {
    await loadSpans(api, now()).catch((error: unknown) => print(`Builds that took off: ${String(error)}`));
    const orders = assets.heroes.map(({ id }) => loadBrawlOrder(api, assets, { heroId: id, now: now() }));
    await Promise.all([loadBrawlTiers(api, assets, now()), loadBrawlMarks(api, assets, now()), ...orders]).catch(
      (error: unknown) => print(`Street Brawl: ${String(error)}`),
    );
  }
  const { results, pool } = await computeBases(api, assets, { minBadge, now: now(), fresh: true });
  const missing = results.filter(({ temporary }) => temporary).length;
  print(`${results.length - missing} of ${results.length} heroes`);
  if (missing > 0 || !pool) throw new ApiError("limit", "bases", `${missing} heroes are missing`);
  const request = { minBadge, now: now(), heroId: null };
  await Promise.all([loadMeta(api, request), loadTiers(api, assets, request), loadMarks(api, assets, request)]);
  // The other older patches are asked for less often, and each app does it by itself.
  const [, last, before] = await api.patches();
  for (const patch of [last, before]) if (patch) await loadTiers(api, assets, { ...request, patch: patch.start });
  const target = join(folder, PUBLISHED_VERSION, String(minBadge));
  const answers = await writePublished(target, CACHE, { minBadge, at: Date.now(), results, pool });
  print(`${target}: ${answers} answers, ${Math.round(budget.spent)} of ${API_HOUR} MB in the last hour`);
}

/** Every hero of one rank. What the hourly limit stops goes on later, from the answers that are already here. */
async function publish(folder = ""): Promise<void> {
  if (!folder) throw new Error(USAGE);
  const minBadge = badge();
  for (let attempt = 1; ; attempt++)
    try {
      return await publishRank(folder, minBadge);
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind === "schema" || attempt === PUBLISH_TRIES) throw error;
      print(`Try ${attempt}: ${error.message}`);
      await sleep(PUBLISH_WAIT_MS);
    }
}

/** Works on copies only: the user's real file changes only through the app. */
async function cache(path = "", action = "", id = ""): Promise<void> {
  const file = resolve(path);
  if (!path || /[\\/]userdata[\\/]/i.test(file)) throw new Error("Give the path of a copy, outside the Steam folder");
  const target: InstallTarget = {
    file,
    accountId: Number(values.account),
    backups: createBackups(`${file}.backups`),
    processes: values["game-open"] ? windowsProcesses : { isRunning: () => Promise.resolve(false) },
  };
  if (action === "install") {
    const { assets } = await api.assets();
    const { results } = await computeBases(api, assets, { minBadge: badge(), now: now() });
    const builds = results.flatMap((result) =>
      "build" in result
        ? [...basesOf(result).map((base) => baseHeroBuild(base, assets)), seedHeroBuild(result.build, assets)]
        : [],
    );
    report(await installBases(target, builds, { now: now() }));
  } else if (action === "remove") report(await removeBuilds(target));
  else if (action === "restore") print(await restoreBuilds(target, id));
  else if (action === "backups") for (const backup of await target.backups.list()) print(backup.id);
  else
    for (const [name, { value }] of decodeKv3(await readFile(file)).root.value as [string, { value: unknown[] }][])
      print(`${name.padEnd(16)} ${value.length} entries`);
}

const commands: Record<string, () => Promise<void>> = {
  heroes,
  base: () => base(positionals[1]),
  match: () => match(positionals[1], positionals[2]),
  encode: () => encode(positionals[1]),
  decode: () => decode(positionals[1]),
  publish: () => publish(positionals[1]),
  crowd: () => crowd(positionals[1]),
  cache: () => cache(...positionals.slice(1)),
};

const command = commands[positionals[0] ?? ""];
if (!command) {
  print(USAGE);
  process.exitCode = 1;
} else {
  await command().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
