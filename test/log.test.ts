import { appendFile, mkdtemp, open, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { lineTime, parseLogLine } from "../src/core/logParser.ts";
import {
  idle,
  type MatchEvent,
  type MatchState,
  needsBuild,
  nextState,
  rosterDeadline,
  shouldPaste,
} from "../src/core/matchState.ts";
import type { MatchBuild, Roster } from "../src/core/types.ts";
import { liveMode, type LiveTeams, liveRoster } from "../src/data/live.ts";
import { createLogTail } from "../src/game/logTail.ts";

test("reads the lines of the game and of the mod", () => {
  expect(parseLogLine("\uFEFF12/23 10:43:37 Lobby 1 for Match 55 created\r")).toEqual({
    type: "match-created",
    matchId: "55",
  });
  expect(parseLogLine("12/23 10:43:37 [PanoramaScript] [Hexed] done failed: no paste button")).toEqual({
    type: "import-done",
    ok: false,
    reason: "no paste button",
  });
  expect(parseLogLine("[Hexed] team me=13 allies=1,2 enemies=3,4 lane=3 n=5")).toEqual({
    type: "team",
    me: "13",
    enemies: ["3", "4"],
    laneEnemies: ["3"],
    total: 5,
  });
});

test("ignores chat, unknown messages and other states", () => {
  for (const line of [
    "12/23 10:44:40 somebody: [Hexed] done ok",
    "12/23 10:44:40 [All Chat] somebody: [Hexed] done ok",
    "[Hexed] team",
    "[Hexed] something new",
    "OnGameStateChanged: WaitForMapToLoad (5)",
    "say Lobby 1 for Match 55 created",
    "",
  ])
    expect(parseLogLine(line)).toBeNull();
});

const roster = (enemies: number[], heroId = 1): Roster => ({ heroId, enemies, laneEnemies: [] });
const full = roster([2, 3, 4, 5, 6, 7]);
const build = (matchId: string, from: Roster = full): MatchBuild =>
  ({ matchId, partial: false, ...from }) as unknown as MatchBuild;
const play = (events: MatchEvent[], from: MatchState = idle): MatchState =>
  events.reduce((state, event, index) => nextState(state, event, 1000 * index), from);
const created: MatchEvent = { type: "match-created", matchId: "1" };
const rosterOf = (value: Roster): MatchEvent => ({ type: "roster", matchId: "1", roster: value });
const calculated: MatchEvent[] = [
  { type: "calculating", matchId: "1" },
  { type: "built", build: build("1") },
];

test("the Hideout clock and rosters mean nothing without a match", () => {
  expect(play([{ type: "clock-started" }, rosterOf(full), { type: "want-match" }])).toEqual(idle);
});

test("a match goes from found to imported, and a reconnection keeps the build", () => {
  const ready = play([created, { type: "clock-started" }, rosterOf(full), ...calculated]);
  expect(ready.status).toBe("ready");
  const imported = play([{ type: "want-match" }, { type: "import-done", ok: true, reason: "" }], ready);
  expect(imported).toMatchObject({ status: "imported", delivery: "imported" });
  expect(play([created, rosterOf(roster([9, 8, 4, 5, 6, 7]))], imported)).toEqual(imported);
  const back = play([{ type: "game-closed" }, created], imported);
  expect(back).toMatchObject({ status: "imported", build: { matchId: "1" } });
});

test("an incomplete roster waits for the deadline, and is calculated again if it gets complete in time", () => {
  const short = play([created, rosterOf(roster([2, 3]))]);
  expect(needsBuild(short)).toBe(false);
  expect(rosterDeadline(short, true)).toBe(210_000);
  const partial = play([{ type: "roster-timeout", matchId: "1" }], short);
  expect(needsBuild(partial)).toBe(true);
  const ready = play(calculated, partial);
  expect(needsBuild(play([rosterOf(full)], ready))).toBe(true);
  // A shorter reading, from a scoreboard being drawn, does not replace a complete one.
  expect(play([rosterOf(full), rosterOf(roster([2]))], ready).roster).toEqual(full);
});

test("results that arrive after the match ended or for another match are dropped", () => {
  const calculating = play([created, rosterOf(full), { type: "calculating", matchId: "1" }]);
  const late: MatchEvent = { type: "built", build: build("1") };
  expect(play([{ type: "match-destroyed", matchId: "1" }, late], calculating)).toMatchObject({
    status: "ended",
    build: null,
  });
  expect(play([{ type: "match-created", matchId: "2" }, late], calculating)).toMatchObject({
    status: "found",
    matchId: "2",
    build: null,
  });
});

test("a result calculated for an old roster is dropped", () => {
  const partial = roster([2, 3, 4]);
  const state = play([created, rosterOf(partial), rosterOf(full)]);
  const stale: MatchEvent = { type: "built", build: build("1", partial) };
  expect(nextState(state, stale, 9000)).toEqual(state);
});

test("three failed imports ask for the manual copy, and only Rebuild changes a frozen build", () => {
  const ready = play([created, rosterOf(full), ...calculated]);
  const failure: MatchEvent = { type: "import-done", ok: false, reason: "x" };
  expect(play([failure, failure], ready).delivery).toBe("none");
  const failed = play([failure, failure, failure], ready);
  expect(failed).toMatchObject({ delivery: "failed", error: "x" });
  const copied = play([{ type: "copied" }], failed);
  expect(copied.delivery).toBe("copied");
  expect(needsBuild(play([{ type: "rebuild" }], copied))).toBe(true);
});

test("the code goes to the clipboard only while the shop has just asked for it", () => {
  const ready = play([created, rosterOf(full), ...calculated]);
  expect(shouldPaste(ready, 5000)).toBe(false);
  const wanted = nextState(ready, { type: "want-match" }, 10_000);
  expect(shouldPaste(wanted, 12_000)).toBe(true);
  expect(shouldPaste(wanted, 60_000)).toBe(false);
});

let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed-log-"));
  file = join(folder, "console.log");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

test("follows a growing file, with lines cut in the middle, invalid bytes and a new file", async () => {
  const tail = createLogTail(file);
  expect(await tail.read()).toEqual({ lines: [], restarted: false });
  await writeFile(file, "one\r\ntw");
  expect((await tail.read()).lines).toEqual(["one"]);
  await appendFile(file, Buffer.concat([Buffer.from("o \xff", "latin1"), Buffer.from("\r\nthree")]));
  expect((await tail.read()).lines).toEqual(["two \uFFFD"]);
  await truncate(file, 0);
  await appendFile(file, "new\n");
  expect(await tail.read()).toEqual({ lines: ["new"], restarted: true });
  await rm(file);
  expect((await tail.read()).lines).toEqual([]);
});

test("lines arrive while the game keeps the log open", async () => {
  const game = await open(file, "w");
  try {
    const tail = createLogTail(file);
    for (const line of ["one", "two", "x".repeat(64 * 1024 - 1), "four"]) {
      await game.write(`${line}\n`);
      expect((await tail.read()).lines).toEqual([line]);
      expect((await tail.read()).lines).toEqual([]);
    }
  } finally {
    await game.close();
  }
});

test("a long log arrives complete, in order", async () => {
  const lines = Array.from({ length: 60_000 }, (_, index) => `line ${index} ${"é".repeat(15)}`);
  await writeFile(file, `${lines.join("\r\n")}\r\n`);
  expect((await createLogTail(file).read()).lines).toEqual(lines);
});

test("the simulated session has the expected events", async () => {
  const text = await readFile("test/fixtures/simulated-session.log", "utf8");
  const types = text.split("\n").flatMap((line) => parseLogLine(line)?.type ?? []);
  expect(types.filter((type) => type === "match-created")).toHaveLength(3);
  expect(types.filter((type) => type === "import-done")).toHaveLength(3);
  // The sixth "team" line comes from the chat.
  expect(types.filter((type) => type === "team")).toHaveLength(5);
});

const ME = 100;
const steamId = (account: number): string => String(76561197960265728n + BigInt(account));
const row = (account: number, team: number, heroId: number, lane: number): string =>
  `event: message\ndata: {"m_steamID":${steamId(account)},"m_iTeamNum":${team},"m_PlayerDataGlobal__m_nHeroID":${heroId},"m_nAssignedLane":${lane}}\n\n`;
const players = Array.from({ length: 12 }, (_, index) => ({
  account: ME + index,
  team: 2 + (index % 2),
  hero: index + 1,
  lane: 1 + (index % 3),
}));
const stream = (text: string): typeof fetch => {
  const bytes = new TextEncoder().encode(text);
  // Seven bytes at a time: events never arrive in neat pieces.
  const chunks = Array.from({ length: Math.ceil(bytes.length / 7) }, (_, index) =>
    bytes.slice(index * 7, index * 7 + 7),
  );
  return () => Promise.resolve(new Response(new Blob(chunks).stream()));
};
const readAll = (text: string): Promise<LiveTeams> =>
  liveRoster("1", ME, { signal: AbortSignal.timeout(5000), fetch: stream(text) });

const read = async (text: string): Promise<Roster> => (await readAll(text)).roster;

test("the live roster closes as soon as the 12 players have a hero", async () => {
  const early = row(ME, 2, 0, 0);
  const all = players.map(({ account, team, hero, lane }) => row(account, team, hero, lane)).join("");
  expect(await read(`event: status\ndata: {"retry":1}\n\n${early}${all}event: error\ndata: late\n\n`)).toEqual({
    heroId: 1,
    enemies: [2, 4, 6, 8, 10, 12],
    laneEnemies: [4, 10],
  });
});

test("the live roster tells who plays, and on which side", async () => {
  const all = players.map(({ account, team, hero, lane }) => row(account, team, hero, lane)).join("");
  const { players: live } = await readAll(all);
  expect(live).toHaveLength(12);
  expect(live.find(({ accountId }) => accountId === ME)).toMatchObject({ heroId: 1, isAlly: true });
  expect(live.filter(({ isAlly }) => !isAlly).map(({ heroId }) => heroId)).toEqual([2, 4, 6, 8, 10, 12]);
});

test("the live broadcast tells the mode of the match", async () => {
  const bytes = (n: number): string => `0${n}00000000000000`;
  const mode = (...pairs: [number, number][]): Promise<unknown> => {
    const rows = pairs.map(
      ([kind, game]) =>
        `data: {"m_pGameRules__m_eMatchMode":"${bytes(kind)}","m_pGameRules__m_eGameMode":"${bytes(game)}"}\n\n`,
    );
    const text = `event: status\ndata: {"message":"retrying"}\n\n${rows.join("")}event: end\ndata: {}\n\n`;
    return liveMode("1", { signal: AbortSignal.timeout(5000), fetch: stream(text) });
  };
  expect(await mode([4, 1], [1, 1])).toBe("ranked");
  expect(await mode([1, 1])).toBe("standard");
  expect(await mode([1, 4])).toBe("brawl");
  expect(await mode([0, 0], [4, 1])).toBe("ranked");
  expect(await mode([2, 1])).toBeNull();
  expect(await mode([1, 3])).toBeNull();
  await expect(mode()).rejects.toMatchObject({ kind: "http" });
  const odd = stream('data: {"m_pGameRules__m_eMatchMode":4,"m_pGameRules__m_eGameMode":null}\n\n');
  await expect(liveMode("1", { signal: AbortSignal.timeout(5000), fetch: odd })).rejects.toMatchObject({
    kind: "schema",
  });
});

test("the party comes from the events of the game", () => {
  const event = (kind: string, more = ""): unknown =>
    parseLogLine(
      `12/23 10:26:59 CMsgGCToClientPartyEvent: { party_id: 10 event: k_e${kind} initiator_account_id: 7${more} }`,
    );
  expect(event("JoinedParty")).toEqual({ type: "party", joined: true, accountId: 7 });
  expect(event("LeftParty")).toEqual({ type: "party", joined: false, accountId: 7 });
  expect(event("PlayerKicked", " target_account_id: 8")).toEqual({ type: "party", joined: false, accountId: 8 });
  expect(event("PlayerKicked")).toBeNull();
  expect(event("MatchCompleted")).toBeNull();
  expect(parseLogLine("12/23 11:57:14 [SOCache] CGCSOCacheUnsubscribedJob(owner=<Party:10>)")).toEqual({
    type: "party-closed",
  });
});

test("a live roster without the local player, cut, or in another format is an error", async () => {
  const others = players.map(({ team, hero }, index) => row(5000 + index, team, hero, 1)).join("");
  await expect(read(others)).rejects.toThrow("ended early");
  await expect(read("event: error\ndata: {}\n\n")).rejects.toThrow("ended early");
  await expect(read('data: {"other":1}\n\n')).rejects.toThrow("unexpected format");
});

test("the time of a line is local, and a line from December read in January is from last year", () => {
  const line = "12/31 23:59:58 OnGameStateChanged: GameInProgress (7)";
  expect(lineTime(line, new Date(2027, 0, 1, 0, 1).getTime())).toBe(new Date(2026, 11, 31, 23, 59, 58).getTime());
  expect(lineTime(line, new Date(2026, 11, 31, 23, 59, 59).getTime())).toBe(
    new Date(2026, 11, 31, 23, 59, 58).getTime(),
  );
  expect(lineTime("no date", 0)).toBeNull();
});
