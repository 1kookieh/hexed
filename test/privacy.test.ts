import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { decodeHeroBuild, encodeHeroBuild } from "../src/core/heroBuild.ts";
import { mask } from "../src/core/mask.ts";
import { parseVdf } from "../src/core/vdf.ts";
import { cleanCache } from "../src/data/cleanup.ts";
import { type Backups, createBackups } from "../src/game/files.ts";
import {
  closeSteam,
  disableCondebug,
  enableCondebug,
  restoreSettings,
  shrinkLaunchCopies,
} from "../src/game/gameSettings.ts";
import { type Installation, launchOptionsFile, windowsTool } from "../src/game/steam.ts";
import { openLog } from "../src/main/log.ts";

const DAY = 24 * 3_600_000;
let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed-privacy-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

test("the log keeps no account, name, folder of the user, key, address or match", async () => {
  await mkdir(join(folder, "logs"));
  await writeFile(join(folder, "logs", "2026-11.log"), "an old file with a name");
  const log = openLog(
    join(folder, "logs"),
    () => Date.parse("2026-12-24T12:00:00Z"),
    () => ["Some Player", "machado"],
  );
  log("ENOENT: open 'C:\\Users\\Maria Silva\\AppData\\Roaming\\Hexed\\cache\\x.json'");
  log('{"path":"C:\\\\Users\\\\Maria Silva\\\\x"} file:///C:/Users/Maria%20Silva/x');
  log("some player (76561198000000001, account 39734273) in match 48211234 on D:\\machado\\x");
  log("X-API-KEY: HEXLIX-a1b2c3d4-e5f6-7890-abcd-ef1234567890 and me@example.com");
  log("heroes 12 of 44, /v1/analytics/hero-stats answered 504");
  const names = await readdir(join(folder, "logs"));
  const text = await readFile(join(folder, "logs", "hexed.log"), "utf8");
  expect(names).toEqual(["hexed.log"]);
  expect(text).not.toMatch(/maria|silva|some player|machado|7656|39734273|48211234|a1b2c3d4|ef1234567890|example/i);
  expect(text).toContain("heroes 12 of 44, /v1/analytics/hero-stats answered 504");
  expect(log.tail(1)[0]).toContain("504");
});

test("the log stays small, and lines of more than a month leave", () => {
  const logs = join(folder, "logs");
  let now = Date.parse("2026-11-01T00:00:00Z");
  openLog(
    logs,
    () => now,
    () => [],
  )("an old line");
  now += 31 * DAY;
  const log = openLog(
    logs,
    () => now,
    () => [],
  );
  expect(log.tail(10)).toEqual([]);
  for (let index = 0; index < 1500; index++) log(`${"word ".repeat(99)}`);
  expect(log.tail(9999).length).toBeLessThan(1200);
});

test("a word of one letter is no name, and one name inside another leaves nothing behind", () => {
  expect(mask("a cat", ["a"])).toBe("a cat");
  expect(mask("Annabel (Ann)", ["Ann", "Annabel"])).toBe("<private> (<private>)");
  expect(mask("a.b*", ["a.b*"])).toBe("<private>");
});

test("answers about other people and old statistics leave the cache, and the rest stays", async () => {
  const put = (name: string, text = "{}"): Promise<void> => writeFile(join(folder, name), text);
  await put("players-steam-0123456789abcdef.json");
  await put("scoreboards-players-0123456789abcdef.json");
  await put("v1-builds-0123456789abcdef.json", '{"author_account_id":1}');
  await put("v1-builds-1123456789abcdef.json", '{"hero_id":1}');
  await put("analytics-hero-stats-0123456789abcdef.json");
  await put("analytics-item-stats-0123456789abcdef.json");
  await put("budget.json");
  await put("notes.txt");
  const old = new Date(Date.now() - 20 * DAY);
  for (const name of ["analytics-item-stats-0123456789abcdef.json", "budget.json", "notes.txt"])
    await utimes(join(folder, name), old, old);
  expect(await cleanCache(folder, Date.now(), true)).toBe(4);
  expect((await readdir(folder)).sort()).toEqual([
    "analytics-hero-stats-0123456789abcdef.json",
    "budget.json",
    "notes.txt",
    "v1-builds-1123456789abcdef.json",
  ]);
});

const config = (options: string): string =>
  `"UserLocalConfigStore"\n{\n\t"friends"\n\t{\n\t\t"99"\n\t\t{\n\t\t\t"name"\t\t"A friend"\n\t\t}\n\t}\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n\t\t\t\t"apps"\n\t\t\t\t{\n\t\t\t\t\t"1422450"\n\t\t\t\t\t{\n\t\t\t\t\t\t"LaunchOptions"\t\t"${options}"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`;

test("a copy of the Steam file has only the launch options, and it still restores them", async () => {
  const installation: Installation = { steam: folder, citadel: folder, accountId: 7, accounts: [7], names: {} };
  const backups = createBackups(join(folder, "backups"));
  const context = { installation, backups, processes: { isRunning: () => Promise.resolve(false) } };
  const file = launchOptionsFile(installation);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, config("-novid"));
  expect(await enableCondebug(context)).toBe(true);
  expect(await readFile(file, "utf8")).toBe(config("-novid -condebug"));
  const [copy] = await backups.list("launch-7");
  if (!copy) throw new Error("no copy");
  expect((await backups.read(copy.id)).toString()).toBe('{"launchOptions":"-novid"}');

  // What Steam changed since stays.
  await writeFile(file, config("-condebug -high").replace("A friend", "Another friend"));
  await restoreSettings(context, "launch-7", copy.id);
  expect(await readFile(file, "utf8")).toBe(config("-novid").replace("A friend", "Another friend"));
  await writeFile(file, config("-novid -condebug -high"));
  expect(await disableCondebug(context)).toBe(true);
  expect(await readFile(file, "utf8")).toBe(config("-novid -high"));
});

test("whole copies of versions up to 1.5.0 shrink, keep their time and tell who got the option", async () => {
  const backups = createBackups(join(folder, "backups"));
  const old = await backups.save("launch-7", Buffer.from(config("-novid")));
  await backups.save("launch-8", Buffer.from(config("-condebug")));
  await backups.save("launch-9", Buffer.from("not a Steam file"));
  const builds = await backups.save("builds-7", Buffer.from("x"));
  expect(await shrinkLaunchCopies(backups)).toEqual([7]);
  const [copy] = await backups.list("launch-7");
  expect(copy?.at).toBe(old.at);
  expect((await backups.read(copy?.id ?? "")).toString()).toBe('{"launchOptions":"-novid"}');
  expect(await backups.list("launch-9")).toEqual([]);
  expect((await backups.read(builds.id)).toString()).toBe("x");
  for (const name of await readdir(join(folder, "backups")))
    expect(await readFile(join(folder, "backups", name), "utf8")).not.toContain("friend");
  // Again changes nothing.
  expect(await shrinkLaunchCopies(backups)).toEqual([7]);
});

test("old copies leave, but the newest of each kind never does", async () => {
  let now = Date.now();
  const backups = createBackups(join(folder, "backups"), () => now);
  for (const text of ["first", "second", "third"]) {
    await backups.save("builds-1", Buffer.from(text));
    now += 1000;
  }
  const kept = async (): Promise<string[]> =>
    Promise.all((await backups.list("builds-1")).map(async ({ id }) => String(await backups.read(id))));
  now += 31 * DAY;
  await backups.prune();
  expect(await kept()).toEqual(["third", "first"]);
  now += 60 * DAY;
  await backups.prune();
  expect(await kept()).toEqual(["third"]);
});

test("the tools of Windows run by their whole path", () => {
  expect(windowsTool("reg.exe")).toMatch(/^[a-z]:\\.+\\System32\\reg\.exe$/i);
});

test("a text file full of open brackets is read in no time", () => {
  const start = performance.now();
  expect(parseVdf(`"a" "1" [$WIN32]\n${"[ ".repeat(100_000)}\n"b" "2"`).map(({ value }) => value)).toEqual(["1", "2"]);
  expect(performance.now() - start).toBeLessThan(1000);
});

test("a list of numbers without an end is refused at once", () => {
  const base = { ...{ heroId: 1, name: "a", description: "", language: 0 }, abilitySteps: [], categories: [] };
  // Field 11, 200,000 bytes that all say that the number goes on.
  const endless = Buffer.concat([Buffer.from([0x5a, 0xc0, 0x9a, 0x0c]), Buffer.alloc(200_000, 0x80)]);
  expect(() => decodeHeroBuild(Buffer.concat([encodeHeroBuild(base), endless]))).toThrow("too long");
});

test("a copy that may not start Steam closes it in its own way", async () => {
  const asked: string[] = [];
  const processes = {
    isRunning: () => Promise.resolve(asked.length === 0),
    shutSteam: (program: string) => void asked.push(program),
  };
  const installation = { steam: "C:\\Steam" } as Installation;
  expect(await closeSteam({ installation, processes, backups: {} as Backups })).toBe(true);
  expect(asked).toEqual(["C:\\Steam\\steam.exe"]);
});
