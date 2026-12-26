/** The whole way of an installation in copies: a Steam with two accounts, another mod and builds of the player. */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { decodeHeroBuild, encodeHeroBuild, type HeroBuild, unwrapBuild, wrapBuild } from "../src/core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Document, type Kv3Value, TAG } from "../src/core/kv3.ts";
import { encodeVpk } from "../src/core/modPackage.ts";
import { baseMarker } from "../src/core/present.ts";
import { installBases } from "../src/game/baseInstaller.ts";
import { type Backups, createBackups } from "../src/game/files.ts";
import { enableCondebug } from "../src/game/gameSettings.ts";
import { installMod } from "../src/game/mod.ts";
import { buildCacheFile, type Installation, launchOptionsFile } from "../src/game/steam.ts";
import { diagnosisOf } from "../src/main/diagnosis.ts";
import type { CoreState, Orchestrator } from "../src/main/orchestrator.ts";
import { pageFile, servePage } from "../src/main/pages.ts";
import { runSetup } from "../src/main/setup.ts";
import { openSettings, type SettingsStore } from "../src/main/store.ts";
import { hasChanges, undoAll } from "../src/main/undo.ts";
import { uninstall } from "../src/main/uninstall.ts";
import { wipeData } from "../src/main/wipe.ts";
import { SHOP } from "./shopPage.ts";

const GAMEINFO = `"GameInfo"\r\n{\r\n\tFileSystem\r\n\t{\r\n\t\tSearchPaths\r\n\t\t{\r\n\t\t\tGame\t\t\t\tcitadel\r\n\t\t}\r\n\t}\r\n}\r\n`;
const launch = (options: string): string =>
  `"UserLocalConfigStore"\n{\n\t"friends"\n\t{\n\t\t"9"\t\t"A friend"\n\t}\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n\t\t\t\t"apps"\n\t\t\t\t{\n\t\t\t\t\t"1422450"\n\t\t\t\t\t{\n\t\t\t\t\t\t"LaunchOptions"\t\t"${options}"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`;
const build = (heroId: number, name: string, description: string): HeroBuild => ({
  ...{ heroId, name, description, language: 0, abilitySteps: [] },
  categories: [{ name: "Early", width: 100, height: 100, optional: false, mods: [{ itemId: 100 }] }],
});
const mine = { ...build(1, "My own build", "By hand"), id: 1, authorId: 1 };
const cache = (): Kv3Document => ({
  format: Buffer.alloc(16, 5),
  root: {
    tag: TAG.object,
    value: [
      ["LastUsedBuilds", { tag: TAG.object, value: [["hero_one", { tag: 11, value: 1 }]] }],
      ["Favorites", { tag: TAG.array, value: [] }],
      [
        "Unpublished",
        {
          tag: TAG.shortArray,
          value: [{ tag: TAG.blob, value: wrapBuild(encodeHeroBuild(mine)) }],
          element: { tag: TAG.blob },
        },
      ],
      ["SavedLastUsed", { tag: TAG.array, value: [] }],
    ],
  },
});
const mod = { script: await readFile("mod/match_build.js", "utf8"), version: "1.0.0" };

let root: string, installation: Installation, backups: Backups, settings: SettingsStore;
let open: Set<string>;
let startup: boolean[];
const processes = { isRunning: (name: string) => Promise.resolve(open.has(name)) };
const steam = (...path: string[]): string => join(root, "steam", ...path);
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "hexed-undo-"));
  [open, startup] = [new Set(), []];
  installation = { steam: steam(), citadel: steam("citadel"), accountId: 1, accounts: [1, 2], names: { 1: "Someone" } };
  await mkdir(steam("citadel", "addons"), { recursive: true });
  await writeFile(steam("citadel", "gameinfo.gi"), GAMEINFO);
  await writeFile(steam("citadel", "pak01_dir.vpk"), SHOP.bytes);
  for (const accountId of installation.accounts) {
    const place = { ...installation, accountId };
    for (const file of [buildCacheFile(place), launchOptionsFile(place)])
      await mkdir(dirname(file), { recursive: true });
    await writeFile(buildCacheFile(place), encodeKv3(cache()));
    await writeFile(launchOptionsFile(place), launch(accountId === 1 ? "-novid" : "-condebug"));
  }
  backups = createBackups(join(root, "data", "backups"));
  settings = await openSettings(join(root, "data"));
});
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }));

/** Every file of Steam and the game. The builds are compared by their content: the packing is not the one of the game. */
async function snapshot(): Promise<Record<string, unknown>> {
  const names = await readdir(steam(), { recursive: true, withFileTypes: true });
  const files = names.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const read = async (file: string): Promise<[string, unknown]> => {
    const bytes = await readFile(file);
    return [file.slice(root.length), file.endsWith(".kv3") ? decodeKv3(bytes) : bytes.toString("latin1")];
  };
  return Object.fromEntries(await Promise.all(files.sort().map(read)));
}
async function installEverything(): Promise<void> {
  const context = { installation, backups, processes };
  const base = build(2, "Hero 2 Base | Hexed", `Text\n${baseMarker(2, "gun")}`);
  for (const accountId of installation.accounts) {
    const target = { file: buildCacheFile({ ...installation, accountId }), accountId, backups, processes };
    expect(await installBases(target, [base], { now: 1 })).toMatchObject({ created: 1 });
  }
  const { lineAdded } = await installMod(context, mod);
  expect(await enableCondebug(context)).toBe(true);
  await settings.update({
    ...{ autoInstall: true, installedCount: 1, modWanted: true, addonsLineAdded: lineAdded, condebugAdded: [1] },
    ...{ startWithWindows: true },
  });
}
const undo = async (): Promise<string[]> =>
  (await undoAll({ installation, settings, backups, processes, setStartup: (on) => startup.push(on) })).problems;

test("undoing everything gives back every file as it was, in both accounts", async () => {
  const before = await snapshot();
  await installEverything();
  expect(await snapshot()).not.toEqual(before);
  expect(hasChanges(settings.value)).toBe(true);
  expect(await undo()).toEqual([]);
  expect(await snapshot()).toEqual(before);
  expect(hasChanges(settings.value)).toBe(false);
  expect(startup).toEqual([false]);
  // Again finds nothing to do.
  expect(await undo()).toEqual([]);
  expect(await snapshot()).toEqual(before);
});

test("what the player and other mods changed after Hexed stays", async () => {
  await installEverything();
  const other = encodeVpk([{ path: "sounds/a.vsnd_c", data: Buffer.from("x") }]);
  await writeFile(steam("citadel", "addons", "pak50_dir.vpk"), other);
  await writeFile(launchOptionsFile(installation), launch("-novid -condebug -high"));
  const setStartup = (): void => undefined;
  const undone = await undoAll({ installation, settings, backups, processes, setStartup });
  expect(undone).toEqual({ problems: [], sharesAddons: true });
  expect(await readdir(steam("citadel", "addons"))).toEqual(["pak50_dir.vpk"]);
  expect(await readFile(steam("citadel", "addons", "pak50_dir.vpk"))).toEqual(other);
  // The other mod needs the line that Hexed added.
  expect(await readFile(steam("citadel", "gameinfo.gi"), "latin1")).toContain("citadel/addons");
  expect(await readFile(launchOptionsFile(installation), "utf8")).toBe(launch("-novid -high"));
  const list = (decodeKv3(await readFile(buildCacheFile(installation))).root.value as [string, Kv3Value][])[2]?.[1];
  const names = (list?.value as Kv3Value[]).map(({ value }) => decodeHeroBuild(unwrapBuild(value as Buffer)).name);
  expect(names).toEqual(["My own build"]);
});

test("with the game open nothing changes, and what failed can be tried again", async () => {
  await installEverything();
  const installed = await snapshot();
  open.add("deadlock.exe");
  expect(await undo()).toEqual(["Close Deadlock first"]);
  expect(await snapshot()).toEqual(installed);
  open.clear();
  // One file that nobody can read: the other steps go on.
  const good = await readFile(buildCacheFile(installation));
  await writeFile(buildCacheFile(installation), "damaged");
  expect(await undo()).toHaveLength(1);
  // The other account is clean already.
  expect(decodeKv3(await readFile(buildCacheFile({ ...installation, accountId: 2 })))).toEqual(cache());
  expect(settings.value).toMatchObject({ autoInstall: false, installedCount: 1, modWanted: false, condebugAdded: [] });
  await writeFile(buildCacheFile(installation), good);
  expect(await undo()).toEqual([]);
  expect(hasChanges(settings.value)).toBe(false);
});

test("a game that Steam removed does not stop the rest", async () => {
  await installEverything();
  // Steam leaves the folder behind, because the file of the mod is not its own.
  for (const name of ["gameinfo.gi", "pak01_dir.vpk"]) await rm(steam("citadel", name));
  expect(await undo()).toEqual([]);
  expect(await readdir(steam("citadel"), { recursive: true })).toEqual(["addons"]);
  expect(hasChanges(settings.value)).toBe(false);

  await writeFile(steam("citadel", "gameinfo.gi"), GAMEINFO);
  await writeFile(steam("citadel", "pak01_dir.vpk"), SHOP.bytes);
  await installEverything();
  await rm(steam("citadel"), { recursive: true });
  expect(await undo()).toEqual([]);
  expect(await readFile(launchOptionsFile(installation), "utf8")).toBe(launch("-novid"));
  expect(hasChanges(settings.value)).toBe(false);
});

test("the setup does only what was chosen", async () => {
  const before = await snapshot();
  const done: string[] = [];
  let state: { running: boolean; steps: { id: string; state: string }[] } = { running: false, steps: [] };
  const orchestrator = {
    state: { setup: state },
    settingsChanged: () => undefined,
    dismiss: () => undefined,
    setSetup: (next: typeof state) => (state = next),
    exclusive: (work: () => Promise<unknown>) => work(),
    enableInstall: () => Promise.resolve(void done.push("builds")),
  } as unknown as Orchestrator;
  const context = {
    ...{ orchestrator, settings, processes, backups },
    locate: () => Promise.resolve(installation),
    installMod: () => Promise.resolve(String(done.push("mod"))),
    setStartup: () => void done.push("startup"),
  };
  await runSetup(context, ["account"]);
  expect(done).toEqual([]);
  expect(await snapshot()).toEqual(before);
  expect(settings.value).toMatchObject({ autoInstall: false, modWanted: false, condebugAdded: [] });
  await runSetup(context, ["builds"]);
  expect(done).toEqual(["builds"]);
  expect(await snapshot()).toEqual(before);
  await runSetup(context, ["log"]);
  expect(settings.value.condebugAdded).toEqual([1]);
  expect(state.steps.map((step) => `${step.id} ${step.state}`)).toEqual([
    ...["account done", "log done", "mod pending", "builds done", "startup pending"],
  ]);
});

test("the uninstaller asks, tries again, and deletes only after a yes", async () => {
  const asked: string[] = [];
  const run = async (answers: boolean[], problems: string[][], hasChanges = true): Promise<string[]> => {
    asked.length = 0;
    const calls: string[] = [];
    await uninstall({
      ...{ hasChanges, dataDir: "X" },
      ask: ({ message }) => Promise.resolve(asked.push(message) > 0 && (answers.shift() ?? false)),
      undo: () => Promise.resolve(calls.push("undo") > 0 ? (problems.shift() ?? []) : []),
      wipe: () => Promise.resolve(void calls.push("wipe")),
    });
    return calls;
  };
  expect(await run([true, true], [])).toEqual(["undo", "wipe"]);
  expect(await run([false, false], [])).toEqual([]);
  expect(await run([true, true, false], [["Close Deadlock first"], []])).toEqual(["undo", "undo"]);
  expect(asked).toEqual([
    "Undo what Hexed changed in Deadlock?",
    "Not everything could be undone.",
    "Delete the data of Hexed too?",
  ]);
  expect(await run([true], [], false)).toEqual(["wipe"]);
  // Without the data nobody could undo the rest later.
  expect(await run([true, false, true], [["Close Deadlock first"]])).toEqual(["undo"]);
});

test("deleting the data leaves the files that are not of the app", async () => {
  const data = join(root, "data");
  await installEverything();
  await settings.settled();
  await mkdir(join(data, "browser"));
  await mkdir(join(data, "history"));
  await writeFile(join(data, "notes.txt"), "of the player");
  expect(await wipeData(data, { browser: false })).toEqual([]);
  expect(await readdir(data)).toEqual(["browser", "notes.txt"]);
  await wipeData(data, { browser: true });
  expect(await readdir(data)).toEqual(["notes.txt"]);
  await rm(join(data, "notes.txt"));
  await wipeData(data, { browser: true });
  expect(await readdir(root)).toEqual(["steam"]);
});

test("the report has no name, account, folder or key", async () => {
  await settings.update({
    accountId: 39734273,
    apiKey: "c2VjcmV0",
    gameDir: "C:\\Users\\Maria\\x",
    condebugAdded: [1],
  });
  const core = { installation, bases: null, match: { status: "idle", matchId: "48211234" }, install: "off" };
  const log = ["2026-12-24T12:00:00.000Z error at C:\\Users\\Maria\\x for Someone"];
  const facts = { settings: settings.value, core: core as unknown as CoreState, version: "1.6.0", log };
  const text = diagnosisOf(facts, ["Someone"]);
  expect(text).toContain("version: 1.6.0");
  expect(text).toContain("hasApiKey: true");
  expect(text).not.toMatch(/39734273|c2VjcmV0|Maria|Someone|48211234/);
});

test("the address of the pages reads only the pages", async () => {
  const pages = join(root, "pages");
  await mkdir(pages);
  await writeFile(join(pages, "index.html"), "<p>");
  await writeFile(join(root, "secret.html"), "secret");
  const get = async (url: string, method = "GET"): Promise<number> => (await servePage(pages, { method, url })).status;
  expect(await get("hexed://app/index.html?tray#x")).toBe(200);
  expect(await get("hexed://app/index.html", "POST")).toBe(404);
  for (const path of [
    ...["../secret.html", "%2e%2e/secret.html", "..%2fsecret.html", "..%5csecret.html", "%2e%2e%5csecret.html"],
    ...[
      "C:%5cWindows%5cwin.html",
      "%5c%5cserver%5cx.html",
      "index.html%00.html",
      "index.html:x.html",
      "",
      "missing.html",
    ],
  ])
    expect(await get(`hexed://app/${path}`), path).toBe(404);
  expect(pageFile(pages, "hexed://other/index.html")).toBeNull();
  expect(pageFile(pages, "hexed://app/index.map")).toBeNull();
});
