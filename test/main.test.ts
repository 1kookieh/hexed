import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lineTime, parseLogLine } from "../src/core/logParser.ts";
import { decodeBuildCode } from "../src/core/buildCode.ts";
import { decodeHeroBuild, unwrapBuild } from "../src/core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Document, type Kv3Value, TAG } from "../src/core/kv3.ts";
import type { Assets, BaseBuild, BaseResult, MatchBuild, Roster } from "../src/core/types.ts";
import { createBackups } from "../src/game/files.ts";
import { buildCacheFile, consoleLogFile, type Installation } from "../src/game/steam.ts";
import { loadHeroNames, parseHeroNames } from "../src/game/heroNames.ts";
import { createLease } from "../src/main/clipboard.ts";
import { USAGE } from "../src/core/support.ts";
import { rankChange, screenState } from "../src/main/screen.ts";
import { assertSandboxed, resolveEnv } from "../src/main/env.ts";
import { createOrchestrator, type CoreState, type DataPort, type Orchestrator } from "../src/main/orchestrator.ts";
import {
  type BasesFile,
  openHistory,
  openSettings,
  parseSettings,
  wantsHardwareAcceleration,
} from "../src/main/store.ts";
import { baseOf, NO_ART } from "./helpers.ts";

const hero = (id: number) => ({
  id,
  className: `hero_${id}`,
  name: `Hero ${id}`,
  image: null,
  art: NO_ART,
  abilities: [901, 902, 903, 904],
});
const assets = {
  ranks: [{ tier: 8, name: "Oracle" }],
  heroes: Array.from({ length: 9 }, (_, index) => hero(index + 1)),
  items: [],
  abilities: [],
} as unknown as Assets;
const START = new Date(2026, 11, 23, 10, 0, 0).getTime();

let folder: string,
  time: number,
  running: boolean,
  board: { text: string; writes: number },
  calls: Record<string, number>;
let live: () => Promise<Roster>;
const PLAYERS = [
  { accountId: 9, heroId: 2, isAlly: false, lane: 1 },
  { accountId: 31, heroId: 3, isAlly: true, lane: 1 },
  { accountId: 32, heroId: 4, isAlly: true, lane: 1 },
];
let settings: Awaited<ReturnType<typeof openSettings>>;
let published: { at: number; results: BaseResult[]; lower?: BaseResult[][] } | null;
let changeBases: (results: BaseResult[]) => BaseResult[];
let place: Installation, orchestrator: Orchestrator, state: CoreState, failMatch: boolean, baseItem: number;
const kv3 = (unpublished: Kv3Value[] = []): Kv3Document => ({
  format: Buffer.alloc(16, 5),
  root: {
    tag: TAG.object,
    value: [
      ["LastUsedBuilds", { tag: TAG.object, value: [] }],
      ["Favorites", { tag: TAG.array, value: [] }],
      ["Unpublished", { tag: TAG.array, value: unpublished }],
      ["SavedLastUsed", { tag: TAG.array, value: [] }],
    ],
  },
});
const names = async (): Promise<string[]> => {
  const members = decodeKv3(await readFile(buildCacheFile(place))).root.value as [string, Kv3Value][];
  const list = members.find(([key]) => key === "Unpublished")?.[1].value as Kv3Value[];
  return list.map(({ value }) => decodeHeroBuild(unwrapBuild(value as Buffer)).name);
};
const data: DataPort = {
  assets: () => Promise.resolve({ assets, at: time, stale: false }),
  meta: () => Promise.reject(new Error("not in this test")),
  published: () => Promise.resolve(published),
  bases(_assets, { heroIds, now }) {
    calls.bases = (calls.bases ?? 0) + 1;
    const results = (heroIds ?? assets.heroes.map(({ id }) => id)).map((id): BaseResult => {
      const build = baseOf(id, baseItem);
      return { heroId: id, build: { ...build, sample: { ...build.sample, until: now } } };
    });
    return Promise.resolve(changeBases(results));
  },
  match(_assets, request) {
    calls.match = (calls.match ?? 0) + 1;
    if (failMatch) return Promise.reject(new Error("no network"));
    const { matchId, roster, partial, base, update } = request;
    const { path, options, situational, sell } = base;
    if (update) {
      calls.update = (calls.update ?? 0) + 1;
      const { from, strong } = update;
      // Hero 3 is one that no item answers.
      const mid = strong.some((id) => id !== 3)
        ? { path: { ...from.path, mid: [...from.path.mid, { itemId: 99 }] } }
        : {};
      return Promise.resolve({ ...from, ...mid, strong: [...strong] });
    }
    // Hero 7 in the lane asks for another item.
    const early = roster.laneEnemies.includes(7) ? { early: [...path.early, { itemId: 98 }] } : {};
    return Promise.resolve({
      matchId,
      partial,
      base,
      ...roster,
      path: { ...path, ...early },
      options,
      situational,
      sell,
      swaps: [],
      scope: { minBadge: 81, since: 0, until: 0 },
    } satisfies MatchBuild);
  },
  roster: async () => {
    calls.roster = (calls.roster ?? 0) + 1;
    return { roster: await live(), players: PLAYERS };
  },
};
async function launch(): Promise<void> {
  settings = await openSettings(folder);
  const backups = createBackups(join(folder, "backups"), () => time);
  const clipboard = createLease({
    clipboard: {
      read: () =>
        Promise.resolve([
          { types: ["text/plain"], getType: () => Promise.resolve(new Blob([board.text], { type: "text/plain" })) },
        ] as never),
      readText: () => Promise.resolve(board.text),
      writeText: (text) => {
        board = { text, writes: board.writes + 1 };
        return Promise.resolve();
      },
      write: async ([item]) => {
        board = {
          text: await (item as unknown as { "text/plain": Blob })["text/plain"].text(),
          writes: board.writes + 1,
        };
      },
      clear: () => {
        board.text = "";
      },
    },
    createItem: (parts) => parts as never,
  });
  orchestrator = createOrchestrator({
    now: () => time,
    locate: () => {
      calls.locate = (calls.locate ?? 0) + 1;
      return Promise.resolve(place);
    },
    processes: {
      isRunning: () => {
        calls.looks = (calls.looks ?? 0) + 1;
        return Promise.resolve(running);
      },
    },
    data,
    settings,
    history: await openHistory(folder),
    clipboard,
    backups: {
      ...backups,
      save: async (kind, bytes) => {
        await duringWrite?.();
        return backups.save(kind, bytes);
      },
    },
    bases: {
      initial: saved,
      save: (next) => {
        saved = next;
        return Promise.resolve();
      },
    },
    loadHeroNames,
    gameStamp: () => Promise.resolve(stamp),
    loginStamp: () => Promise.resolve(login),
    hasLog: ({ accountId }) => Promise.resolve(accountId === 7),
    repairMod: () => {
      calls.mod = (calls.mod ?? 0) + 1;
      return Promise.resolve();
    },
    onState: (next) => {
      state = next;
    },
    onLine: (line, at) => told.push([line, at]),
    log: () => undefined,
  });
}
async function rounds(count: number, stepMs = 500): Promise<void> {
  for (let index = 0; index < count; index++) {
    await orchestrator.tick();
    await orchestrator.settle();
    time += stepMs;
  }
}
let told: [string | null, number][];
let saved: BasesFile | null;
let stamp: number | null;
let login: number;
let duringWrite: (() => Promise<void>) | null;
beforeEach(async () => {
  saved = null;
  told = [];
  stamp = login = 1;
  duringWrite = null;
  folder = await mkdtemp(join(tmpdir(), "hexed-main-"));
  place = { steam: join(folder, "steam"), citadel: join(folder, "citadel"), accountId: 7, accounts: [7], names: {} };
  await mkdir(join(buildCacheFile(place), ".."), { recursive: true });
  await mkdir(place.citadel, { recursive: true });
  await writeFile(buildCacheFile(place), encodeKv3(kv3()));
  live = () => Promise.reject(new Error("not started"));
  published = null;
  changeBases = (results) => results;
  [time, running, board, calls, failMatch, baseItem] = [START, false, { text: "mine", writes: 0 }, {}, false, 100];
});
afterEach(() => rm(folder, { recursive: true, force: true }));
const session = async (): Promise<string[]> =>
  (await readFile("test/fixtures/simulated-session.log", "utf8")).split("\n").filter(Boolean);
const at = (line: string): number => lineTime(line, START) ?? 0;

test("a whole old log with the game closed starts no work and touches nothing", async () => {
  await writeFile(consoleLogFile(place), (await session()).join("\r\n") + "\r\n");
  time = START + 4 * 3_600_000;
  await launch();
  await rounds(40);
  expect(calls.match).toBeUndefined();
  expect(board).toEqual({ text: "mine", writes: 0 });
  expect(await names()).toEqual([]);
  expect(state.match.status).toBe("ended");
  expect(state.install).toBe("off");
});

test("every line goes on with its time, and a new log says so first", async () => {
  const lines = (await session()).slice(0, 6);
  await writeFile(consoleLogFile(place), lines.join("\r\n") + "\r\n");
  await launch();
  await rounds(2);
  expect(told.map(([line]) => line)).toEqual(lines);
  expect(told.map(([, time]) => time)).toEqual(lines.map(at));
  await writeFile(consoleLogFile(place), `${lines[0]}\n`);
  await rounds(2);
  expect(told.slice(6).map(([line]) => line)).toEqual([null, lines[0]]);
});

test("a log that grows says that the game is open, and Windows is asked again when it stops", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(1);
  expect(calls.looks).toBe(1);
  for (let second = 0; second < 60; second++) {
    await appendFile(consoleLogFile(place), "12/23 10:26:32 [Client] Something else\r\n");
    await rounds(2);
  }
  expect(calls.looks).toBe(1);
  await rounds(60);
  // The first look of the silence still counts the lines before it.
  expect(calls.looks).toBeGreaterThanOrEqual(3);
  await appendFile(consoleLogFile(place), "12/23 10:27:32 [Client] The last one\r\n");
  running = false;
  await rounds(42);
  expect(state.gameRunning).toBe(false);
  // With the game closed, no line opens it.
  await appendFile(consoleLogFile(place), "12/23 10:27:33 [Client] A late one\r\n");
  await rounds(42);
  expect(state.gameRunning).toBe(false);
});

test("a killed game leaves a match without an end: it is closed, not calculated", async () => {
  await writeFile(consoleLogFile(place), (await session()).slice(0, 13).join("\n") + "\n");
  time = START + 4 * 3_600_000;
  await launch();
  await rounds(5);
  expect(state.match.status).toBe("ended");
  expect(calls.match).toBeUndefined();
});

test("the live session gives one build per match, borrows the clipboard only when asked, and survives a restart", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  const seen = new Set<string>();
  let restarted = false;
  for (const line of await session()) {
    while (time < at(line)) {
      await orchestrator.tick();
      await orchestrator.settle();
      if (board.text !== "mine") seen.add(board.text);
      time += 1000;
    }
    if (!restarted && line.includes("10:55:30")) {
      restarted = true;
      await orchestrator.stop();
      await launch();
      await rounds(2, 1);
      expect(state.match).toMatchObject({ status: "imported", matchId: "900001" });
    }
    await appendFile(consoleLogFile(place), `${line}\r\n`);
    await rounds(1, 100);
    if (board.text !== "mine") seen.add(board.text);
  }
  expect(calls.match).toBe(2);
  expect([...seen].map((code) => decodeBuildCode(code).name)).toEqual([
    "✦ Hero 1 ◎ GUN · Match | Hexed",
    "✦ Hero 2 ◎ GUN · Match | Hexed",
    "✦ Hero 2 ◎ GUN · Match | Hexed", // The game refused the first one. Each loan has a code of its own.
  ]);
  expect(board.text).toBe("mine");
  const history = await openHistory(folder);
  expect(history.list().map(({ matchId, delivery, endedAt }) => [matchId, delivery, endedAt !== null])).toEqual([
    ["900002", "imported", true],
    ["900001", "imported", true],
  ]);
}, 30_000);

test("a failing calculation waits between attempts", async () => {
  running = true;
  failMatch = true;
  await writeFile(consoleLogFile(place), (await session()).slice(6, 11).join("\n") + "\n");
  time = at((await session())[10] ?? "") + 1000;
  await launch();
  await rounds(120);
  expect(calls.match).toBeGreaterThan(2);
  expect(calls.match).toBeLessThan(7);
  expect(state.match.error).toBe("no network");
});

test("a build file that Hexed cannot read is told, tried again, and installs when it is readable", async () => {
  await launch();
  await writeFile(buildCacheFile(place), "a format of the future");
  await orchestrator.enableInstall();
  await rounds(200);
  expect(state.install).toBe("failed");
  expect(await readFile(buildCacheFile(place), "utf8")).toBe("a format of the future");
  await writeFile(buildCacheFile(place), encodeKv3(kv3()));
  await rounds(200);
  expect(state.install).toBe("installed");
  expect(await names()).toHaveLength(18);
});

test("installs only after it was allowed and the game closed, then follows the cloud rule", async () => {
  await launch();
  await rounds(60);
  expect(await names()).toEqual([]);
  running = true;
  await rounds(24);
  await orchestrator.enableInstall();
  await rounds(24);
  expect(state.install).toBe("waiting-game");
  expect(await names()).toEqual([]);
  running = false;
  await rounds(40);
  expect(await names()).toHaveLength(18);
  expect(state.install).toBe("installed");
  const lose = async (): Promise<void> => {
    running = true;
    await rounds(24);
    await writeFile(buildCacheFile(place), encodeKv3(kv3()));
    running = false;
    await rounds(40);
  };
  await lose();
  expect(await names()).toHaveLength(18);
  expect(state.notices.map(({ id }) => id)).toEqual(["cloud"]);
  await lose();
  expect(await names()).toEqual([]);
  expect(state.install).toBe("conflict");
  await orchestrator.stop();
  await launch();
  await rounds(40);
  expect(await names()).toEqual([]);
  await orchestrator.enableInstall();
  await rounds(5);
  expect(await names()).toHaveLength(18);
  await orchestrator.removeBuilds();
  await rounds(40);
  expect(await names()).toEqual([]);
  expect(state.install).toBe("off");
});

test("a loss, a good session and another loss are not two in a row", async () => {
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  const play = async (lose: boolean): Promise<void> => {
    running = true;
    await rounds(24);
    if (lose) await writeFile(buildCacheFile(place), encodeKv3(kv3()));
    running = false;
    await rounds(40);
  };
  await play(true);
  await play(false);
  await play(true);
  expect(await names()).toHaveLength(18);
});

test("the bases are calculated again on another day, and not during a match", async () => {
  await launch();
  await rounds(5);
  expect(calls.bases).toBe(1);
  time += 86_400_000;
  await rounds(3);
  expect(calls.bases).toBe(2);
});

test("opening the app again reads the saved bases, and a new day starts at four in the morning", async () => {
  const [first, night, morning] = [new Date(START), new Date(START + 86_400_000), new Date(START + 86_400_000)];
  night.setHours(3, 59, 0);
  morning.setHours(4, 1, 0);
  for (const [at, runs] of [
    [first, 1],
    [new Date(START + 6 * 3_600_000), 1],
    [night, 1],
    [morning, 2],
    [new Date(START + 86_400_000), 2],
  ] as const) {
    time = at.getTime();
    await launch();
    await rounds(5);
    expect(state.bases?.results).toHaveLength(9);
    expect(calls.bases).toBe(runs);
    await orchestrator.stop();
  }
});

test("bases of older rules are calculated again on the same day, and stay until then", async () => {
  await launch();
  await rounds(5);
  await orchestrator.stop();
  const current = state.bases;
  if (!current) throw new Error("No bases");
  const { rules: _, ...older } = current;
  saved = older;
  await launch();
  expect(state.bases?.results).toHaveLength(9);
  await rounds(5);
  expect(calls.bases).toBe(2);
  expect(state.bases?.rules).toBe(current.rules);
});

test("the clipboard keeps what the player copied during the loan, and stays intact when it cannot be saved", async () => {
  let text = "old";
  const items = [{ types: ["x"], getType: () => Promise.reject(new Error("unreadable")) }];
  const clipboard = {
    read: () => Promise.resolve([] as never),
    readText: () => Promise.resolve(text),
    writeText: (next: string) => {
      text = next;
      return Promise.resolve();
    },
    write: () => Promise.resolve(),
    clear: () => {
      text = "";
    },
  };
  const lease = createLease({ clipboard, createItem: (parts) => parts as never });
  await lease.lend("code");
  text = "newer";
  await lease.giveBack();
  expect(text).toBe("newer");
  expect(lease.active).toBe(false);
  const refusing = createLease({
    clipboard: { ...clipboard, read: () => Promise.resolve(items as never) },
    createItem: (parts) => parts as never,
  });
  await expect(refusing.lend("code")).rejects.toThrow("unreadable");
  expect([text, refusing.active]).toEqual(["newer", false]);
});

test("development and tests refuse real folders", () => {
  for (const path of ["C:/Program Files (x86)/Steam", homedir(), tmpdir(), join(tmpdir(), "..", "x")])
    expect(() => assertSandboxed(path)).toThrow("temporary folder");
  const dev = { packaged: false, appData: "C:/x" };
  expect(() => resolveEnv({ HEXED_STEAM: "C:/Program Files (x86)/Steam", HEXED_DATA: folder }, dev)).toThrow();
  expect(resolveEnv({ HEXED_DATA: folder }, dev).real).toBe(false);
  expect(resolveEnv({}, { packaged: true, appData: "C:/x" })).toMatchObject({
    real: true,
    dataDir: join("C:/x", "Hexed"),
  });
  expect(resolveEnv({ HEXED_DATA: folder }, { packaged: true, appData: "C:/x" }).real).toBe(false);
});

test("log time, encoded names and settings with one bad value", () => {
  expect(lineTime("12/31 23:59:00 x", new Date(2027, 0, 1, 0, 5).getTime())).toBe(
    new Date(2026, 11, 31, 23, 59).getTime(),
  );
  expect(parseLogLine("[Hexed] team me=Grey%20Talon enemies=Mo%20%26%20Krill,Haze lane= n=3")).toMatchObject({
    me: "Grey Talon",
    enemies: ["Mo & Krill", "Haze"],
  });
  expect(parseLogLine("[Hexed] team me=%E0%A4%A enemies= n=3")).toBeNull();
  expect(parseSettings({ minBadge: "x", accountId: 3, autoInstall: "yes" })).toMatchObject({
    minBadge: 81,
    accountId: 3,
    autoInstall: false,
  });
});

test("hardware acceleration is on until the player turns it off, also with a broken file", async () => {
  const data = join(folder, "acceleration");
  await mkdir(data, { recursive: true });
  expect(wantsHardwareAcceleration(data)).toBe(true);
  await (await openSettings(data)).update({ hardwareAcceleration: false });
  expect(wantsHardwareAcceleration(data)).toBe(false);
  await writeFile(join(data, "settings.json"), "{");
  expect(wantsHardwareAcceleration(data)).toBe(true);
});

test("a match written by the game is never replaced by a seed, and only the base follows the day", async () => {
  const { planInstall } = await import("../src/core/buildCache.ts");
  const { baseHeroBuild, matchMarker, seedHeroBuild } = await import("../src/core/present.ts");
  const { encodeHeroBuild, wrapBuild } = await import("../src/core/heroBuild.ts");
  const pair = (item: number, id = 1) => [
    baseHeroBuild(baseOf(id, item), assets),
    seedHeroBuild(baseOf(id, item), assets),
  ];
  const first = planInstall(kv3(), 7, pair(100), 1);
  expect([first.created, first.ids.size]).toEqual([2, 1]);
  expect(planInstall(first.document, 7, pair(100), 2)).toMatchObject({ created: 0, updated: 0, removed: 0 });
  expect(planInstall(first.document, 7, pair(200), 2)).toMatchObject({ created: 0, updated: 1 });
  for (const authorId of [7, 99]) {
    const played = {
      ...seedHeroBuild(baseOf(1), assets),
      id: 3,
      authorId,
      description: `Text\n${matchMarker("gun", "55")}`,
    };
    const file = kv3([{ tag: TAG.blob, value: wrapBuild(encodeHeroBuild(played)) }]);
    expect(planInstall(file, 7, pair(200), 2)).toMatchObject({ created: 1, updated: 0 });
  }
});
const line = (offset: number, text: string): string => {
  const d = new Date(START + offset);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${text}\r\n`;
};
const say = (text: string): Promise<void> => appendFile(consoleLogFile(place), line(time - START, text));
const old = "[Hexed] team me=1 enemies=2,3,4,5,6,7 lane= n=12";

test("the teams of the last match never count for the next one, however long the scoreboard shows them", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(3);
  await say(old);
  await rounds(2);
  await say("Lobby 1 for Match 71 created");
  await rounds(2);
  await say("OnGameStateChanged: GameInProgress (7)");
  await say(old);
  await rounds(60);
  expect([calls.match, state.match.roster]).toEqual([undefined, null]);
  await say("[Hexed] team me=2 enemies=1,3,4,5,6,7 lane= n=12");
  await rounds(3);
  expect(state.match).toMatchObject({ status: "ready", build: { heroId: 2 } });
});

test("a live roster that arrives while the game takes the build waits, and the import still counts", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(3);
  await say("Lobby 1 for Match 72 created");
  await say("OnGameStateChanged: GameInProgress (7)");
  await rounds(2);
  await say("[Hexed] team me=1 enemies=2,3 lane= n=3");
  await rounds(400);
  expect(state.match).toMatchObject({ status: "ready", partial: true });
  let answer: (roster: Roster) => void = () => undefined;
  live = () =>
    new Promise((done) => {
      answer = done;
    });
  const before = calls.roster ?? 0;
  while ((calls.roster ?? 0) === before) {
    await orchestrator.tick();
    await new Promise((done) => setTimeout(done, 1));
    time += 500;
  }
  await say("[Hexed] want match");
  await orchestrator.tick();
  await orchestrator.tick();
  expect(board.text).not.toBe("mine");
  answer({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [] });
  await say("[Hexed] done ok");
  await rounds(3);
  expect(state.match).toMatchObject({ status: "imported", delivery: "imported" });
  expect(board.text).toBe("mine");
});

test("a removal that fails keeps the automatic installation, and the mod is repaired only when wanted and closed", async () => {
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  running = true;
  await rounds(24);
  await expect(orchestrator.removeBuilds()).rejects.toThrow("Close Deadlock first");
  running = false;
  await writeFile(buildCacheFile(place), encodeKv3(kv3()));
  await rounds(40);
  expect(await names()).toHaveLength(18);
  expect(calls.mod).toBeUndefined();
});

test("an update of the game puts the mod in again, also with the app open all the time", async () => {
  await launch();
  await settings.update({ modWanted: true });
  await rounds(60);
  expect(calls.mod).toBe(1);
  stamp = null; // Steam is changing the file.
  await rounds(30);
  expect(calls.mod).toBe(1);
  stamp = 2;
  await rounds(60);
  expect(calls.mod).toBe(2);
  running = true;
  stamp = 3;
  await rounds(60);
  expect(calls.mod).toBe(2);
  running = false;
  await rounds(60);
  expect(calls.mod).toBe(3);
});

test("a killed match keeps the same end in every start of the app", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(3);
  await say("Lobby 1 for Match 73 created");
  await say(old);
  await rounds(3);
  await orchestrator.stop();
  running = false;
  time += 60_000;
  await launch();
  await rounds(3);
  const first = (await openHistory(folder)).get("73")?.endedAt;
  await orchestrator.stop();
  time += 60_000;
  await launch();
  await rounds(3);
  expect(first).toBeTypeOf("number");
  expect((await openHistory(folder)).get("73")?.endedAt).toBe(first);
});

test("names of the scoreboard in another language", async () => {
  expect(
    parseHeroNames(
      '\uFEFF"lang"\r\n\t"hero_haze:n" "#|f|#Bruma"\r\n\t"hero_haze_search:n" "x"\r\n\t"Steam_RP_hero_haze" "y"',
    ),
  ).toEqual([["bruma", "hero_haze"]]);
  const folderOf = join(place.citadel, "resource", "localization", "citadel_gc_hero_names");
  await mkdir(folderOf, { recursive: true });
  await writeFile(
    join(folderOf, "a_brazilian.txt"),
    '\uFEFF"hero_1:n" "#|f|#Bruma"\r\n"hero_2:n" "Dupla"\r\n"hero_3:n" "Dupla"\r\n',
  );
  const find = await loadHeroNames(place.citadel);
  expect(["BRUMA", "Hero 4", "5", "Dupla", "?"].map((name) => find(name, assets.heroes))).toEqual([
    1,
    4,
    5,
    null,
    null,
  ]);
});

test("the build written by a match wins over an empty one, whoever signed it and whatever its date", async () => {
  const { planInstall } = await import("../src/core/buildCache.ts");
  const { matchMarker, seedHeroBuild } = await import("../src/core/present.ts");
  const { encodeHeroBuild, wrapBuild } = await import("../src/core/heroBuild.ts");
  const seed = { ...seedHeroBuild(baseOf(1), assets), id: 3, authorId: 7, updatedAt: 999 };
  const played = { ...seed, id: 4, description: `Text\n${matchMarker("gun", "55")}`, updatedAt: undefined };
  const file = (...builds: object[]) =>
    kv3(builds.map((build) => ({ tag: TAG.blob, value: wrapBuild(encodeHeroBuild(build as never)) })));
  const left = (document: Kv3Document): number[] =>
    ((document.root.value as [string, Kv3Value][])[2]?.[1].value as Kv3Value[]).map(
      ({ value }) => decodeHeroBuild(unwrapBuild(value as Buffer)).id ?? 0,
    );
  expect(left(planInstall(file(seed, played), 7, [seed], 1).document)).toEqual([4]);
  expect(left(planInstall(file(played, seed), 7, [seed], 1).document)).toEqual([4]);
  expect(planInstall(file({ ...played, authorId: 99 }), 7, [seedHeroBuild(baseOf(1), assets)], 1)).toMatchObject({
    created: 0,
    removed: 0,
  });
});

test("a build that a match filled under an old description gets the new one, and nothing else changes", async () => {
  const { planInstall } = await import("../src/core/buildCache.ts");
  const { markerOf, seedHeroBuild } = await import("../src/core/present.ts");
  const { encodeHeroBuild, wrapBuild } = await import("../src/core/heroBuild.ts");
  const seed = seedHeroBuild(baseOf(1, 100), assets);
  const filled = {
    ...seedHeroBuild(baseOf(1, 200), assets),
    ...{ id: 4, authorId: 7, originId: 1, updatedAt: 5, version: 1 },
    description: `A text of an older version.\n${seed.description?.split("\n").at(-1) ?? ""}`,
  };
  const file = kv3([{ tag: TAG.blob, value: wrapBuild(encodeHeroBuild(filled)) }]);
  const plan = planInstall(file, 7, [seed], 9);
  expect(plan).toMatchObject({ created: 0, updated: 1, removed: 0 });
  const [, , unpublished] = plan.document.root.value as [string, Kv3Value][];
  const [entry] = unpublished?.[1].value as Kv3Value[];
  const now = decodeHeroBuild(unwrapBuild(entry?.value as Buffer));
  const was = decodeHeroBuild(encodeHeroBuild(filled));
  expect(now).toEqual({ ...was, description: seed.description, updatedAt: 9 });
  expect(markerOf(now)?.matchId).toBe("pasted");
  // Once is enough.
  expect(planInstall(plan.document, 7, [seed], 10)).toMatchObject({ created: 0, updated: 0, removed: 0 });
});

test("a clipboard that is busy for a moment still gives back what the player had", async () => {
  let [text, busy] = ["mine", 0];
  const open = <T>(work: () => T): Promise<T> =>
    busy-- > 0 ? Promise.reject(new Error("busy")) : Promise.resolve(work());
  const lease = createLease({
    clipboard: {
      read: () =>
        open(() => [{ types: ["text/plain"], getType: () => Promise.resolve(new Blob([text])) }]) as Promise<never>,
      readText: () => open(() => text),
      writeText: (next) => open(() => void (text = next)),
      write: () => open(() => void (text = "mine")),
      clear: () => undefined,
    },
    createItem: (parts) => parts as never,
  });
  busy = 1;
  await lease.lend("code");
  expect(text).toBe("code");
  busy = 1;
  await lease.giveBack();
  expect([text, lease.active]).toEqual(["mine", false]);
});

test("a leftover game folder in another library is not the game", async () => {
  const { locate } = await import("../src/game/steam.ts");
  const [steam, other] = [join(folder, "s"), join(folder, "other")];
  await mkdir(join(steam, "config"), { recursive: true });
  await mkdir(join(steam, "steamapps", "common", "Deadlock", "game", "citadel"), { recursive: true });
  await mkdir(join(other, "steamapps", "common", "Deadlock", "game", "citadel"), { recursive: true });
  await writeFile(join(other, "steamapps", "appmanifest_1422450.acf"), '"AppState"\n{\n"installdir" "Deadlock"\n}\n');
  await writeFile(
    join(steam, "steamapps", "libraryfolders.vdf"),
    `"libraryfolders"\n{\n"1"\n{\n"path" "${other.replaceAll("\\", "\\\\")}"\n}\n}\n`,
  );
  await writeFile(
    join(steam, "config", "loginusers.vdf"),
    `"users"\n{\n"76561197960265738"\n{\n"MostRecent" "1"\n}\n}\n`,
  );
  expect((await locate({ steamRoot: steam })).citadel).toContain("other");
});

const otherStyle = (heroId: number): BaseBuild => ({
  ...baseOf(heroId, 200),
  style: { key: "spirit", name: "Spirit" },
  sample: { ...baseOf(heroId).sample, until: START / 1000 },
});

test("a second style that is only late stays installed, and one that is really gone leaves", async () => {
  changeBases = (results) =>
    results.map((entry) => (entry.heroId === 1 && "build" in entry ? { ...entry, others: [otherStyle(1)] } : entry));
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  expect(await names()).toHaveLength(19);
  // Another rank starts from an empty list, and the hourly limit stops the second style of hero 1.
  await settings.update({ minBadge: 91 });
  changeBases = (results) => results.map((entry) => (entry.heroId === 1 ? { ...entry, temporary: true } : entry));
  orchestrator.settingsChanged();
  time += 24 * 3_600_000;
  await rounds(40);
  expect(state.bases).toMatchObject({ minBadge: 91, todo: [1] });
  expect(await names()).toHaveLength(19);
  changeBases = (results) => results;
  time += 3_600_000;
  await rounds(40);
  expect(state.bases?.todo).toEqual([]);
  expect(await names()).toHaveLength(18);
});

test("a hero that never gets its data is asked for less and less, and progress brings the short wait back", async () => {
  await launch();
  await orchestrator.enableInstall();
  changeBases = (results) => results.map((entry) => (entry.heroId === 1 ? { ...entry, temporary: true } : entry));
  await rounds(10);
  const runs: number[] = [];
  for (let half = 0; half < 12; half++) {
    time += 30 * 60_000;
    await rounds(2);
    runs.push(calls.bases ?? 0);
  }
  // Six hours in rounds of 30 minutes would be 12 more.
  expect((runs.at(-1) ?? 0) - 1).toBeLessThanOrEqual(5);
  expect((runs.at(-1) ?? 0) - 1).toBeGreaterThanOrEqual(3);
});

/** Somebody else signs in to Steam. */
async function signIn(accountId: number): Promise<void> {
  place = { ...place, accountId, accounts: [accountId, ...place.accounts.filter((id) => id !== accountId)] };
  if (!existsSync(buildCacheFile(place))) {
    await mkdir(join(buildCacheFile(place), ".."), { recursive: true });
    await writeFile(buildCacheFile(place), encodeKv3(kv3()));
  }
  login++;
}

test("the builds follow the account that is signed in, and come back with it", async () => {
  await launch();
  await orchestrator.enableInstall();
  await rounds(60);
  expect(settings.value.accountId).toBe(7);
  for (const accountId of [8, 7]) {
    await signIn(accountId);
    await rounds(60);
    expect(state.installation?.accountId).toBe(accountId);
    expect(settings.value).toMatchObject({ accountId, installedCount: 9, cloudStrikes: 0 });
    expect(await names()).toHaveLength(18);
    expect(state.notices).toEqual([]);
  }
  // Nobody new: the same place stays, with what was read from it.
  const before = state.installation;
  login++;
  await rounds(60);
  expect(state.installation).toBe(before);
});

test("somebody who signs in right after the app opened is seen too", async () => {
  await launch();
  await rounds(2);
  expect(state.installation?.accountId).toBe(7);
  await signIn(8);
  await rounds(60);
  expect(state.installation?.accountId).toBe(8);
});

test("an account that Steam names a moment after the file changed is seen too", async () => {
  await launch();
  await rounds(3);
  login++;
  await rounds(30);
  expect(state.installation?.accountId).toBe(7);
  await signIn(8);
  login--;
  await rounds(60);
  expect(state.installation?.accountId).toBe(8);
});

test("the start of the game also asks who is signed in", async () => {
  await launch();
  await rounds(30, 5000); // Past the first minute, when it looks by itself.
  await signIn(8);
  login--;
  await rounds(60);
  expect(state.installation?.accountId).toBe(7);
  running = true;
  await rounds(60);
  expect(state.installation?.accountId).toBe(8);
});

test("another account without the game log gets a notice, only for who turned the log on", async () => {
  await launch();
  await rounds(3);
  await signIn(8);
  await rounds(60);
  expect(state.notices).toEqual([]);
  await settings.update({ setupSteps: [{ id: "log", state: "done", text: "" }] });
  await signIn(7);
  await rounds(60);
  expect(state.notices).toEqual([]);
  await signIn(8);
  await rounds(60);
  expect(state.notices).toMatchObject([{ id: "log", action: { action: { type: "setup", steps: ["log"] } } }]);
  await signIn(7);
  await rounds(60);
  expect(state.notices).toEqual([]);
});

test("another account that signs in during a write gets its own builds", async () => {
  duringWrite = async () => {
    duringWrite = null;
    await signIn(8);
    time += 11_000;
    for (let round = 0; round < 3; round++) {
      await orchestrator.tick();
      await new Promise((done) => setTimeout(done, 5));
    }
    expect(settings.value.accountId).toBe(8);
  };
  await launch();
  await orchestrator.enableInstall();
  await rounds(60);
  expect(duringWrite).toBeNull();
  expect(state.installation?.accountId).toBe(8);
  expect(await names()).toHaveLength(18);
  expect(state.install).toBe("installed");
  expect(state.notices).toEqual([]);
});

const complete = "[Hexed] team me=1 enemies=2,3,4,5,6,7 lane= n=12";
/** Starts a match with the given team, through the log of the game. */
async function playMatch(team: string): Promise<void> {
  await say("Lobby 1 for Match 74 created");
  await say("OnGameStateChanged: GameInProgress (7)");
  await rounds(2);
  await say(team);
}

test("without the mod, a complete team is copied to the clipboard by itself, once", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(3);
  await playMatch(complete);
  await rounds(6);
  expect(state.match).toMatchObject({ status: "ready", delivery: "copied", matchId: "74" });
  expect(board.writes).toBe(1);
  expect(decodeBuildCode(board.text).name).toBe("✦ Hero 1 ◎ GUN · Match | Hexed");
  await rounds(10);
  expect(board.writes).toBe(1);
});

test("with the automatic copy off, nothing is copied", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await settings.update({ autoCopy: false });
  await rounds(3);
  await playMatch(complete);
  await rounds(10);
  expect(state.match).toMatchObject({ status: "ready", delivery: "none" });
  expect(board).toEqual({ text: "mine", writes: 0 });
});

test("when the mod is wanted, nothing is copied by the app", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await settings.update({ modWanted: true });
  await rounds(3);
  await playMatch(complete);
  await rounds(10);
  expect(state.match).toMatchObject({ status: "ready", delivery: "none" });
  expect(board).toEqual({ text: "mine", writes: 0 });
});

test("an incomplete team is not copied while the live roster may complete it, and the full build is copied after", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  live = () => Promise.resolve({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [] });
  await launch();
  await rounds(3);
  await playMatch("[Hexed] team me=1 enemies=2,3 lane= n=3");
  await rounds(10);
  expect(state.match).toMatchObject({ status: "roster", delivery: "none" });
  expect(board).toEqual({ text: "mine", writes: 0 });
  await rounds(80);
  expect(state.match).toMatchObject({ status: "ready", delivery: "copied" });
  expect(state.match.roster?.enemies).toHaveLength(6);
  expect(board.writes).toBe(1);
  expect(decodeBuildCode(board.text).name).toBe("✦ Hero 1 ◎ GUN · Match | Hexed");
});

test("the plan of a team gives a build and changes neither the match nor the clipboard", async () => {
  await launch();
  await rounds(5);
  const before = orchestrator.state.match;
  const build = await orchestrator.plan({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [] });
  expect(build).toMatchObject({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7] });
  expect(orchestrator.state.match).toEqual(before);
  expect(board).toEqual({ text: "mine", writes: 0 });
});

test("after the game folder is changed and settings are told, the game is located again", async () => {
  await launch();
  await rounds(3);
  expect(calls.locate).toBe(1);
  await settings.update({ gameDir: join(folder, "elsewhere") });
  orchestrator.settingsChanged();
  await rounds(3);
  expect(calls.locate).toBe(2);
});

const withStyles = (results: BaseResult[]): BaseResult[] =>
  results.map((entry) => (entry.heroId === 1 && "build" in entry ? { ...entry, others: [otherStyle(1)] } : entry));
async function startMatch(id: number): Promise<void> {
  running = true;
  changeBases = withStyles;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(6);
  await say("[Hexed] v1 loaded");
  await say(`Lobby 1 for Match ${id} created`);
  await say("OnGameStateChanged: GameInProgress (7)");
  await say(old);
  await rounds(6);
}
async function takeBuild(): Promise<void> {
  time += 5000;
  await say("[Hexed] want match");
  await rounds(2);
  await say("[Hexed] done ok");
  await rounds(3);
}

test("a match only gets the build that the player chose, and another choice replaces it in the same match", async () => {
  await startMatch(73);
  expect(state.match).toMatchObject({ status: "ready", build: { base: { style: { key: "gun" } } } });
  expect([calls.match, state.match.build?.others]).toEqual([1, undefined]);
  await takeBuild();
  expect(state.match.delivery).toBe("imported");

  time += 5000;
  await orchestrator.setStyle(1, "spirit");
  await rounds(3);
  const second = { status: "ready", delivery: "none", build: { base: { style: { key: "spirit" } } } };
  expect(state.match).toMatchObject(second);
  // The log of the game still has the answer about the first build when the app reads it again.
  await orchestrator.stop();
  await launch();
  await rounds(6);
  expect(state.match).toMatchObject(second);
  await takeBuild();
  expect(state.match).toMatchObject({ ...second, status: "imported", delivery: "imported" });
  // The same choice again changes nothing.
  await orchestrator.setStyle(1, "spirit");
  await rounds(3);
  expect(state.match.delivery).toBe("imported");
});

test("after Copy to game the store still gets the build, with a code that was not in the clipboard before", async () => {
  await startMatch(76);
  await orchestrator.copyMatch();
  await rounds(1);
  expect(state.match.delivery).toBe("copied");
  const copied = board.text;
  time += 5000;
  await say("[Hexed] want match");
  await rounds(2);
  expect(board.text).not.toBe(copied);
  expect(decodeBuildCode(board.text).name).toBe(decodeBuildCode(copied).name);
  await say("[Hexed] done ok");
  await rounds(3);
  expect(state.match).toMatchObject({ status: "imported", delivery: "imported" });
  expect(board.text).toBe(copied);
});

test("a store opened again during the loan gets a new code, and a store that only closed is no failure", async () => {
  await startMatch(78);
  const mine = board.text;
  const want = async (): Promise<string> => {
    await say("[Hexed] want match");
    await rounds(1, 1000);
    return board.text;
  };
  time += 5000;
  const first = await want();
  time += 1000;
  const second = await want();
  expect(second).not.toBe(first);
  expect(decodeBuildCode(second).name).toBe(decodeBuildCode(first).name);
  await rounds(30, 1000);
  expect(board.text).toBe(mine);
  expect(state.match).toMatchObject({ delivery: "none", attempts: 0 });
  // The mod that keeps asking does not see the code. Three loans like that end the attempts.
  for (let loan = 1; loan <= 3; loan++) {
    for (let ask = 0; ask < 9; ask++) {
      await want();
      await rounds(3, 1000);
    }
    await rounds(20, 1000);
    expect(state.match.attempts).toBe(loan);
  }
  expect(state.match.delivery).toBe("failed");
  expect(board.text).toBe(mine);
});

test("a code given near the end of a loan stays long enough for the game to paste it", async () => {
  await startMatch(79);
  const mine = board.text;
  time += 5000;
  await say("[Hexed] want match");
  await rounds(18, 1000);
  expect(board.text).not.toBe(mine);
  await say("[Hexed] want match");
  await rounds(18, 1000); // The longest import of the mod.
  expect(board.text).not.toBe(mine);
  await rounds(4, 1000);
  expect(board.text).toBe(mine);
});

test("the build comes in after the player leaves a build that is not in the list, for a base of the same style", async () => {
  await startMatch(77);
  for (let opening = 0; opening < 4; opening++) {
    time += 5000;
    await say("[Hexed] want match");
    await rounds(2);
    await say("[Hexed] done failed: the build of the player is not in the list");
    await rounds(2);
    expect(state.match).toMatchObject({ status: "ready", delivery: "none" });
  }
  await say(`[Hexed] chose ${encodeURIComponent("✦ Hero 1 ◎ GUN | Hexed")}`);
  await rounds(2);
  expect(state.match.error).toBeNull();
  await takeBuild();
  expect(state.match.delivery).toBe("imported");
});

test("a choice made while the game takes the build waits for it, and one for another hero leaves the match alone", async () => {
  await startMatch(74);
  await orchestrator.setStyle(2, "gun");
  await rounds(2);
  expect(calls.match).toBe(1);
  time += 5000;
  await say("[Hexed] want match");
  await rounds(1);
  await orchestrator.setStyle(1, "spirit");
  await rounds(1);
  expect(state.match.build?.base.style.key).toBe("gun");
  await say("[Hexed] done ok");
  await rounds(4);
  expect(state.match).toMatchObject({
    status: "ready",
    delivery: "none",
    build: { base: { style: { key: "spirit" } } },
  });
});

test("a base selected in the store is the same choice as in the app, and only while it happens", async () => {
  const chose = (name: string): Promise<void> => say(`[Hexed] chose ${encodeURIComponent(name)}`);
  await startMatch(75);
  await takeBuild();
  const first = { status: "imported", build: { base: { style: { key: "gun" } } } };
  // The base of today, a base of another hero and a build that Hexed does not know change nothing.
  for (const name of ["✦ Hero 1 ◎ GUN | Hexed", "✦ Hero 2 ◈ MELEE | Hexed", "Somebody ■ TANK | Hexed", "%"]) {
    await chose(name);
    await rounds(3);
    expect(state.match).toMatchObject(first);
  }
  expect(settings.value.styles).toEqual({});
  // The name in the game is of another day: the star and the ability are not the same.
  time += 5000;
  await chose("✦ Old Ability Hero 1 ❖ SPIRIT | Hexed");
  await rounds(3);
  expect(settings.value.styles).toEqual({ 1: "spirit" });
  const second = { status: "ready", delivery: "none", build: { base: { style: { key: "spirit" } } } };
  expect(state.match).toMatchObject(second);
  await takeBuild();
  expect(state.match).toMatchObject({ ...second, status: "imported", delivery: "imported" });
  // A choice of the app that came later stays when the log is read again.
  await orchestrator.setStyle(1, "gun");
  await rounds(3);
  await orchestrator.stop();
  time += 60_000;
  await launch();
  await rounds(6);
  expect(settings.value.styles).toEqual({ 1: "gun" });
  expect(state.match.build?.base.style.key).toBe("gun");
});

test("an enemy who gets strong changes the match build once, and the store takes it again", async () => {
  await startMatch(76);
  await takeBuild();
  const souls = (own: Record<number, number>): Promise<void> =>
    say(`[Hexed] souls ${[1, 2, 3, 4, 5, 6, 7].map((id) => `${id}:${own[id] ?? 10_000}`).join()}`);
  const mid = (): number[] => state.match.build?.path.mid.map(({ itemId }) => itemId) ?? [];
  await souls({});
  await rounds(4);
  expect([calls.update, state.match.delivery]).toEqual([undefined, "imported"]);
  // One that no item answers is remembered, and leaves the build in the game alone.
  await souls({ 3: 16_000 });
  await rounds(6);
  expect([calls.update, state.match.delivery, mid().includes(99)]).toEqual([1, "imported", false]);
  await souls({ 5: 16_000 });
  await rounds(6);
  expect([state.match.status, state.match.delivery, mid().includes(99)]).toEqual(["ready", "none", true]);
  await takeBuild();
  expect(state.match).toMatchObject({ status: "imported", delivery: "imported" });
  // The same enemies again, now and after the app opens in the middle of the match.
  const before = calls.update;
  await souls({ 5: 18_000 });
  await rounds(6);
  await orchestrator.stop();
  await launch();
  await rounds(8);
  expect([calls.update, mid().includes(99)]).toEqual([before, true]);
  expect(state.match.delivery).toBe("imported");
});

test("a choice made with the game closed changes the match build in My Builds, and no other", async () => {
  changeBases = withStyles;
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  const before = await names();
  expect(before.filter((name) => name.includes("· Match"))).toHaveLength(9);
  await orchestrator.setStyle(1, "spirit");
  await rounds(10);
  const after = await names();
  expect(after).toHaveLength(before.length);
  const changed = after.filter((name) => !before.includes(name));
  expect(changed).toHaveLength(1);
  expect(changed[0]).toMatch(/^✧ .*SPIRIT · Match \| Hexed$/);
});

test("the party follows the log, and the players of a match are asked for once", async () => {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(3);
  const me = orchestrator.installation?.accountId ?? 0;
  const event = (kind: string, id: number): string =>
    `CMsgGCToClientPartyEvent: { party_id: 10 event: k_e${kind} initiator_account_id: ${id} }`;
  await say(event("JoinedParty", me));
  await say(event("JoinedParty", 21));
  await say(event("JoinedParty", 22));
  await say(event("LeftParty", 21));
  await rounds(1);
  expect(state.party).toEqual([me, 22]);
  live = () => Promise.resolve({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [] });
  await say("[Hexed] v1.0.0 loaded");
  await say("Lobby 1 for Match 81 created");
  await say("OnGameStateChanged: GameInProgress (7)");
  await rounds(2);
  await say("[Hexed] team me=1 enemies=2,3,4,5,6,7 lane= n=12");
  const before = calls.roster ?? 0;
  await rounds(400);
  expect((calls.roster ?? 0) - before).toBe(1);
  expect(state.players).toEqual(PLAYERS);
  expect(state.allies).toEqual([31, 32]);
  await say(event("LeftParty", 32));
  await rounds(1);
  expect(state.allies).toEqual([31]);
  await say(event("JoinedParty", me));
  await rounds(1);
  expect(state).toMatchObject({ party: [me], allies: [] });
  running = false;
  await rounds(40);
  expect(state).toMatchObject({ party: [], players: null });
  await say("[SOCache] CGCSOCacheUnsubscribedJob(owner=<Party:10>)");
  await say("Lobby 2 for Match 82 created");
  await rounds(1);
  expect(state).toMatchObject({ party: [], players: null });
});

test("a pause survives a restart, and turning it off starts the work again", async () => {
  await launch();
  await orchestrator.setPaused(true);
  await launch();
  await rounds(5);
  expect(orchestrator.state.paused).toBe(true);
  expect(calls.bases).toBeUndefined();
  await orchestrator.setPaused(false);
  await rounds(5);
  expect(orchestrator.state.paused).toBe(false);
  expect(calls.bases).toBe(1);
});

const PROJECT = (at: number): typeof published => ({
  at,
  results: assets.heroes.map(({ id }) => ({ heroId: id, build: baseOf(id, 100) })),
});

test("the bases of the project come first, and the app calculates nothing with them", async () => {
  published = PROJECT(time - 3_600_000);
  await launch();
  await rounds(5);
  expect(calls.bases).toBeUndefined();
  expect(state.bases).toMatchObject({ published: true, todo: [], updatedAt: published?.at });
  const [first] = published?.results ?? [];
  published = PROJECT(time + 60_000);
  time += 3 * 3_600_000;
  await rounds(5);
  expect(first).toBeDefined();
  expect(state.bases?.updatedAt).toBe(published?.at);
  // Another rank is ready at once, and goes to the game by itself.
  await orchestrator.enableInstall();
  await rounds(20);
  expect(state.install).toBe("installed");
  baseItem = 200;
  published = { at: time, results: assets.heroes.map(({ id }) => ({ heroId: id, build: baseOf(id, 200) })) };
  await settings.update({ minBadge: 91 });
  const before = await readFile(buildCacheFile(place));
  orchestrator.settingsChanged();
  await orchestrator.settle();
  expect(state.bases?.minBadge).toBe(91); // It did not wait for a round.
  expect(rankChange(state, settings.value)).toBeNull();
  await rounds(20);
  expect(calls.bases).toBeUndefined();
  expect(rankChange(state, settings.value)).toBeNull();
  expect((await readFile(buildCacheFile(place))).equals(before)).toBe(false);
});

test("after a change of rank, the open store of the Hideout gets the bases of its hero", async () => {
  published = PROJECT(time);
  await writeFile(consoleLogFile(place), "");
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  expect(state.install).toBe("installed");
  running = true;
  await rounds(10);
  await say("[Hexed] v9.9.9 loaded");
  await say('[Client] Map: "dl_hideout"');
  const wants = async (hero: number | string): Promise<string> => {
    await say(`[Hexed] want base ${hero}`);
    await rounds(1);
    return board.text;
  };
  // Nothing changed, so the clipboard of the player is left alone.
  expect(await wants(2)).toBe("mine");
  const chooseRank = async (minBadge: number): Promise<void> => {
    await settings.update({ minBadge });
    orchestrator.settingsChanged();
    await rounds(3);
  };
  await chooseRank(91);
  await settings.update({ modWanted: true });
  expect(rankChange(state, settings.value, "9.9.9")).toContain("Open the shop with a hero");
  expect(rankChange(state, settings.value, "10.0.0")).toContain("when Deadlock closes");
  expect(rankChange(state, { minBadge: 91, autoInstall: false, modWanted: true }, "9.9.9")).toBeNull();

  const offered = decodeBuildCode(await wants(2));
  expect(offered).toMatchObject({ heroId: 2, name: "✦ Hero 2 ◎ GUN | Hexed" });
  expect(offered.description).toContain("[mf:base:2:gun:");
  await say("[Hexed] done base ok");
  await rounds(1);
  expect(board.text).toBe("mine");
  expect(await wants(2)).toBe("mine"); // It has this one already.

  // Without the scoreboard, the hero comes from the lines of the game.
  await say("[Server] Created physics for dl_hideout");
  await say("[Server] Loaded hero 359/hero_4");
  expect(decodeBuildCode(await wants("?")).heroId).toBe(4);
  await say("[Hexed] done base failed: the store was closed");
  await rounds(1);
  expect(board.text).toBe("mine");
  // A closed store is no failure. Two real ones are enough.
  for (let i = 0; i < 2; i++) {
    expect(decodeBuildCode(await wants("?")).heroId).toBe(4);
    await say("[Hexed] done base failed: the build editor did not open");
    await rounds(1);
  }
  expect(await wants("?")).toBe("mine");

  // The store opened again, and the mod ignores the code that was there before: it gets another one, also of another hero.
  const first = await wants(3);
  await rounds(4);
  const second = await wants(3);
  expect(decodeBuildCode(first).heroId).toBe(3);
  expect(decodeBuildCode(second).heroId).toBe(3);
  expect(second).not.toBe(first);
  expect(decodeBuildCode(await wants(7)).heroId).toBe(7);
  await say("[Hexed] done base failed: the store was closed");
  await rounds(1);
  expect(board.text).toBe("mine");

  // A loan without an answer ends, and so does one when a match begins. A match never gets a base.
  expect(await wants(5)).not.toBe("mine");
  await rounds(45);
  expect(board.text).toBe("mine");
  expect(await wants(6)).not.toBe("mine");
  await say("Lobby 1 for Match 71 created");
  await rounds(1);
  expect(board.text).toBe("mine");
  expect(await wants(6)).toBe("mine");
  await say("Lobby 1 for Match 71 destroyed");
  await rounds(1);
  expect(await wants(6)).toBe("mine"); // The match is over, and the player is not in the Hideout yet.
  await say('[Client] Map: "dl_hideout"');
  expect(await wants(6)).not.toBe("mine");
  await say("[Hexed] done base ok");
  await rounds(1);

  // Back to the first rank: only what went in has to change again.
  await chooseRank(81);
  expect(await wants(3)).toBe("mine");
  expect(await wants(2)).not.toBe("mine");
  await say("[Hexed] done base ok");
  await chooseRank(91);
  // A base that the player copies has no marker, so the mod leaves it alone.
  await orchestrator.copyBase(3, "gun");
  expect(decodeBuildCode(board.text).description).not.toContain("[mf:");
  expect(settings.value.pastedBases).toEqual(["2:gun", "4:gun", "3:gun", "7:gun", "5:gun", "6:gun"]);
  running = false;
  await rounds(100);
  expect(settings.value.pastedBases).toEqual([]);
  expect(state).toMatchObject({ install: "installed", oldRankInGame: false });
});

test("another rank during a match changes the build of that match, at the next opening of the store", async () => {
  published = PROJECT(time);
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(5);
  await say("Lobby 1 for Match 71 created");
  await say("[Hexed] v9.9.9 loaded");
  await say("[Hexed] team me=1 enemies=2,3,4,5,6,7 lane= n=12");
  await rounds(5);
  const wants = async (): Promise<string> => {
    await say("[Hexed] want match");
    await rounds(1);
    return board.text;
  };
  expect(await wants()).not.toBe("mine");
  await say("[Hexed] done ok");
  await rounds(3);
  const { build } = state.match;
  expect(state.match.delivery).toBe("imported");
  const before = calls.match ?? 0;
  await settings.update({ minBadge: 91 });
  orchestrator.settingsChanged();
  await rounds(5);
  expect(state.bases?.minBadge).toBe(91);
  expect(state.match.build).not.toBe(build);
  expect(calls.match).toBe(before + 1);
  expect(state.bases?.results).toContainEqual({ heroId: 1, build: state.match.build?.base });
  expect(await wants()).not.toBe("mine");
  // Without builds of the rank there is nothing to calculate during a match.
  await say("[Hexed] done ok");
  published = null;
  await settings.update({ minBadge: 101 });
  orchestrator.settingsChanged();
  await rounds(5);
  expect([state.bases?.minBadge, calls.bases]).toEqual([91, undefined]);
});

test("a new rank that could not be downloaded is tried again within the hour, or at the next choice", async () => {
  published = PROJECT(time);
  await launch();
  await rounds(5);
  const choose = async (minBadge: number): Promise<void> => {
    await settings.update({ minBadge });
    orchestrator.settingsChanged();
    await rounds(3);
  };
  // The builds of another day came, and the list of heroes and items did not.
  time += 24 * 3_600_000;
  published = PROJECT(time);
  const assetsOf = data.assets;
  data.assets = () => Promise.reject(new Error("504"));
  try {
    await choose(91);
    expect(state.bases?.minBadge).toBe(81);
    // The numbers on the screen are of another rank than the box, so they say whose they are.
    expect([rankChange(state, settings.value), state.shownRank]).toEqual([null, 91]);
  } finally {
    data.assets = assetsOf;
  }
  // Another setting does not end the wait after a failure, and another rank does.
  orchestrator.settingsChanged();
  await rounds(3);
  expect(state.bases?.minBadge).toBe(81);
  await choose(101);
  expect(state.bases?.minBadge).toBe(101);
  // Without an answer of the project, which looks the same as a rank without builds.
  published = null;
  await choose(111);
  published = PROJECT(time);
  await rounds(3);
  expect(state.bases?.minBadge).toBe(101);
  time += 31 * 60_000;
  await rounds(3);
  expect(state.bases?.minBadge).toBe(111);
});

test("while a rank loads, the screens speak of the last one", async () => {
  published = PROJECT(time);
  await launch();
  await rounds(5);
  const seen: unknown[] = [];
  const { published: answer, meta } = data;
  let come = (_: typeof published): void => undefined;
  data.published = () => new Promise((done) => (come = done));
  data.meta = () => Promise.resolve({ heroes: new Map(), against: new Map() });
  try {
    await settings.update({ minBadge: 91 });
    orchestrator.settingsChanged();
    await orchestrator.tick();
    seen.push([state.shownRank, state.bases?.minBadge, rankChange(state, settings.value)]);
    // A slow download: the numbers on the screen now say whose they are.
    time += 1500;
    void orchestrator.state; // A read in between does not use up the change.
    await orchestrator.tick();
    seen.push([state.shownRank, state.bases?.minBadge]);
    come(published);
    await orchestrator.settle();
    seen.push([state.shownRank, state.bases?.minBadge, state.metaKey.endsWith(" 91")]);
  } finally {
    Object.assign(data, { published: answer, meta });
  }
  expect(seen).toEqual([
    [81, 81, null],
    [91, 81],
    [91, 91, true],
  ]);
});

test("after a restart, the first change of rank needs no new list of heroes", async () => {
  published = PROJECT(time);
  await launch();
  await rounds(5);
  orchestrator.stop();
  await orchestrator.settle();
  await launch();
  await rounds(5);
  const { assets: answer } = data;
  data.assets = (fresh) => (fresh ? Promise.reject(new Error("504")) : answer(fresh));
  try {
    await settings.update({ minBadge: 91 });
    orchestrator.settingsChanged();
    await orchestrator.settle();
    expect(state.bases).toMatchObject({ published: true, minBadge: 91 });
  } finally {
    data.assets = answer;
  }
});

test("without new bases of the project for too long, the app calculates its own", async () => {
  published = PROJECT(time);
  await launch();
  await rounds(3);
  published = null;
  time += 24 * 3_600_000;
  await rounds(5);
  expect(calls.bases).toBeUndefined();
  time += 24 * 3_600_000;
  await rounds(5);
  expect(calls.bases).toBe(1);
  expect(state.bases?.published).toBeUndefined();
});

test("the bases of the project finish a run that the limit of the API stopped", async () => {
  changeBases = (results) => results.map((entry) => (entry.heroId === 1 ? { ...entry, temporary: true } : entry));
  await launch();
  await rounds(3);
  expect(state.bases?.todo).toEqual([1]);
  published = PROJECT(time);
  time += 3 * 3_600_000;
  await rounds(3);
  expect(state.bases).toMatchObject({ published: true, todo: [] });
});

test("published high-rank bases keep their own builds and fill missing styles from lower ranks", async () => {
  const gun111: BaseBuild = {
    ...baseOf(1, 200),
    sample: { wins: 60, matches: 100, minBadge: 111, since: 0, until: 10 },
  };
  const spirit81: BaseBuild = {
    ...baseOf(1, 300),
    style: { key: "spirit", name: "Spirit" },
    sample: { wins: 55, matches: 100, minBadge: 81, since: 0, until: 10 },
  };
  const gun81: BaseBuild = { ...baseOf(1, 400), sample: { wins: 50, matches: 100, minBadge: 81, since: 0, until: 10 } };
  published = {
    at: time,
    results: [{ heroId: 1, build: gun111 }],
    lower: [[{ heroId: 1, build: gun81, others: [spirit81] }]],
  };
  await launch();
  await settings.update({ minBadge: 111 });
  await rounds(3);
  expect(state.bases).toMatchObject({ published: true, filled: true, minBadge: 111 });
  const hero1 = state.bases?.results.find((entry) => entry.heroId === 1);
  expect(hero1).toMatchObject({
    heroId: 1,
    build: { style: { key: "gun" }, sample: { minBadge: 111 } },
    others: [{ style: { key: "spirit" }, sample: { minBadge: 81 } }],
  });
});

test("a new rank says what it waits for: the next day", async () => {
  await launch();
  await rounds(5);
  await settings.update({ minBadge: 91 });
  await rounds(3);
  // The project has no bases of this rank.
  expect(state.bases?.minBadge).toBe(81);
  expect(rankChange(state, { minBadge: 91, autoInstall: true, modWanted: false })).toContain("next daily update");
  expect(rankChange(state, { minBadge: 81, autoInstall: true, modWanted: false })).toBeNull();
  expect(rankChange({ ...state, checkedRank: 81 }, { minBadge: 91, autoInstall: true, modWanted: false })).toBeNull();
});

test("a new rank asks for nothing until the next daily run", async () => {
  await launch();
  await rounds(5);
  expect(calls.bases).toBe(1);
  const before = state.bases?.minBadge;
  for (const minBadge of [91, 101, 111, 91]) {
    await settings.update({ minBadge });
    orchestrator.settingsChanged();
    await rounds(3);
  }
  expect(calls.bases).toBe(1);
  expect(state.bases?.minBadge).toBe(before);
  time += 24 * 3_600_000;
  await rounds(5);
  expect(calls.bases).toBe(2);
  expect(state.bases?.minBadge).toBe(91);
});

test("a run for a rank below Oracle, from 1.6.0, does not go on", async () => {
  await launch();
  await settings.update({ minBadge: 11 });
  changeBases = (results) => results.map((entry) => (entry.heroId === 1 ? { ...entry, temporary: true } : entry));
  await rounds(5);
  expect(state.bases).toMatchObject({ minBadge: 11, todo: [1] });
  await settings.update({ minBadge: 81 });
  changeBases = (results) => results;
  time += 3_600_000;
  await rounds(5);
  expect(state.bases).toMatchObject({ minBadge: 81, todo: [] });
});

test("a rank chosen during a run leaves that run whole", async () => {
  await launch();
  await rounds(5);
  const before = state.bases?.minBadge;
  let changed = false;
  changeBases = (results) => {
    if (!changed) {
      changed = true;
      void settings.update({ minBadge: 91 });
      orchestrator.settingsChanged();
    }
    return results.map((entry) => (entry.heroId === 1 ? { ...entry, temporary: true } : entry));
  };
  time += 24 * 3_600_000;
  await rounds(4);
  expect(changed).toBe(true);
  expect(state.bases?.minBadge).toBe(before);
  // The rest of the same run keeps its rank, or the heroes would come from two ranks.
  changeBases = (results) => results;
  time += 3_600_000;
  await rounds(5);
  expect(state.bases?.todo).toEqual([]);
  expect(state.bases?.minBadge).toBe(before);
  await settings.settled();
});

test("a theme change starts no installation, and keeping the selected builds does", async () => {
  await launch();
  await orchestrator.enableInstall();
  await rounds(40);
  expect(await names()).toHaveLength(18);
  expect(settings.value.installedLanguage).toBe("en");
  expect(settings.value.installedNamesLanguage).toBeNull();
  const update = vi.spyOn(settings, "update");
  const installations = (): number => update.mock.calls.filter(([change]) => "installedCount" in change).length;
  await settings.update({ theme: "classic" });
  orchestrator.settingsChanged();
  await rounds(40);
  expect(installations()).toBe(0);
  await settings.update({ keepSelected: true });
  orchestrator.settingsChanged();
  await rounds(40);
  expect(installations()).toBe(1);
  await settings.settled();
});

test("settings.json keeps the choices after a restart, and a bad value falls back alone", async () => {
  const first = await openSettings(folder);
  await first.update({ theme: "classic", textSize: 125, paused: true });
  expect(await openSettings(folder)).toMatchObject({
    value: { theme: "classic", textSize: 125, paused: true },
  });
  await writeFile(
    join(folder, "settings.json"),
    JSON.stringify({ textSize: 9000, theme: "x", startScreen: "shop", snow: false, minBadge: 91, paused: true }),
  );
  expect((await openSettings(folder)).value).toMatchObject({
    textSize: 100,
    theme: "season",
    // An option that is newer than the file starts with what the app did before.
    ...{ startScreen: "match", snow: false, notifySound: true, showOnMatch: false },
    minBadge: 91,
    paused: true,
  });
});

const lineUp = (lane: string): string => `[Hexed] team me=1 enemies=2,3,4,5,6,7 lane=${lane} n=12`;
const earlyItems = (): number[] => state.match.build?.path.early.map(({ itemId }) => itemId) ?? [];
/** A match whose teams are known while the map loads. */
async function loadMatch(id: number): Promise<void> {
  running = true;
  await writeFile(consoleLogFile(place), "");
  await launch();
  await rounds(6);
  await say("[Hexed] v1 loaded");
  await say(`Lobby 1 for Match ${id} created`);
  await say(lineUp(""));
  await rounds(6);
}

test("at the start of the match the build goes to a closed store, once the hero is in the map", async () => {
  await loadMatch(90);
  await say("[Hexed] want early");
  await rounds(4);
  expect([state.match.status, board.writes]).toEqual(["ready", 0]);
  await say("OnGameStateChanged: PreGameWait (6)");
  await rounds(3);
  expect(decodeBuildCode(board.text).name).toBe("✦ Hero 1 ◎ GUN · Match | Hexed");
  await say("[Hexed] done ok");
  await rounds(3);
  expect(board.text).toBe("mine");
  expect(state.match).toMatchObject({ status: "imported", delivery: "imported" });
});

test("a closed store that does not take the build uses up nothing, and the open store gets it as always", async () => {
  for (const [id, answer] of [
    [91, "[Hexed] done early failed: the build list did not open"],
    [92, null],
  ] as const) {
    await loadMatch(id);
    await say("OnGameStateChanged: PreGameWait (6)");
    await say("[Hexed] want early");
    await rounds(3);
    expect(board.text).not.toBe("mine");
    if (answer) await say(answer);
    // Without an answer it keeps asking, and gets no second loan.
    for (let ask = 0; ask < 12; ask++) {
      if (!answer) await say("[Hexed] want early");
      await rounds(8);
    }
    expect(board.text).toBe("mine");
    expect(state.match).toMatchObject({ status: "ready", delivery: "none", attempts: 0, error: null });
    await takeBuild();
    expect(state.match).toMatchObject({ status: "imported", delivery: "imported" });
    await orchestrator.stop();
  }
});

test("a lane that comes after the import changes the build only when it asks for other items", async () => {
  await startMatch(93);
  await takeBuild();
  const before = calls.match ?? 0;
  await say(lineUp("2,3"));
  await rounds(6);
  expect([state.match.delivery, state.match.roster?.laneEnemies, calls.match]).toEqual([
    "imported",
    [2, 3],
    before + 1,
  ]);
  // The mod repeats its line, and an empty lane takes nothing away.
  for (const lane of ["2,3", "", "3,2"]) {
    await say(lineUp(lane));
    await rounds(4);
  }
  expect([state.match.delivery, state.match.roster?.laneEnemies, calls.match]).toEqual([
    "imported",
    [2, 3],
    before + 1,
  ]);
  await say(lineUp("6,7"));
  await rounds(6);
  expect([state.match.status, state.match.delivery, earlyItems().includes(98)]).toEqual(["ready", "none", true]);
  await takeBuild();
  await say(lineUp("6,7"));
  await rounds(6);
  expect([state.match.delivery, calls.match]).toEqual(["imported", before + 2]);
});

test("a lane that comes late in the match changes nothing", async () => {
  await startMatch(94);
  await takeBuild();
  const before = calls.match;
  await rounds(130, 1000);
  await say(lineUp("6,7"));
  await rounds(6);
  expect([state.match.delivery, state.match.roster?.laneEnemies, calls.match]).toEqual(["imported", [], before]);
});

test("the live roster gives the lane when the mod does not", async () => {
  live = () => Promise.resolve({ heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [6, 7] });
  await startMatch(95);
  await takeBuild();
  expect(earlyItems().includes(98)).toBe(false);
  await rounds(60, 1000);
  expect([state.match.status, earlyItems().includes(98)]).toEqual(["ready", true]);
});

test("a clipboard that cannot be given back is tried again, and does not count as a failure of the mod", async () => {
  let [text, busy] = ["mine", false];
  const refuse = (): Promise<never> => Promise.reject(new Error("busy"));
  const lease = createLease({
    clipboard: {
      read: () =>
        Promise.resolve([{ types: ["text/plain"], getType: () => Promise.resolve(new Blob([text])) }] as never),
      readText: () => (busy ? refuse() : Promise.resolve(text)),
      writeText: (next: string) => Promise.resolve(void (text = next)),
      write: () => (busy ? refuse() : Promise.resolve(void (text = "mine"))),
      clear: () => undefined,
    },
    createItem: (parts) => parts as never,
  });
  await lease.lend("code");
  busy = true;
  await expect(lease.giveBack()).rejects.toThrow("busy");
  expect(lease.active).toBe(true);
  busy = false;
  await lease.giveBack();
  expect([text, lease.active]).toEqual(["mine", false]);
  // What never works ends too, so that the next build is not held back for ever.
  await lease.lend("code");
  busy = true;
  for (let round = 0; round < 20; round++) await expect(lease.giveBack()).rejects.toThrow("busy");
  expect(lease.active).toBe(false);
});

test("the usage data is asked once, never during a match", async () => {
  await launch();
  await rounds(1);
  const asks = (usage: boolean | null, hasUsage = true): boolean =>
    screenState(state, {
      settings: { ...settings.value, setupClosed: true, usage },
      history: [],
      dataDir: folder,
      update: { version: "2.2.6", status: "idle", next: null } as never,
      needsRestart: false,
      edition: "setup" as never,
      hasOtherCopy: false,
      hasUsage,
    }).notices.some(({ id }) => id === USAGE);
  expect([asks(null), asks(false), asks(true), asks(null, false)]).toEqual([true, false, false, false]);
  await startMatch(77);
  expect(asks(null)).toBe(false);
});
