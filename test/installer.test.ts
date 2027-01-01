import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { parseDefaultBuilds } from "../src/core/buildCache.ts";
import { decodeHeroBuild, encodeHeroBuild, type HeroBuild, unwrapBuild, wrapBuild } from "../src/core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Document, type Kv3Value, TAG } from "../src/core/kv3.ts";
import { encodeVpk } from "../src/core/modPackage.ts";
import { baseMarker, matchMarker } from "../src/core/present.ts";
import type { StyleKey } from "../src/core/types.ts";
import { installBases, type InstallTarget, removeBuilds, restoreBuilds } from "../src/game/baseInstaller.ts";
import { createBackups, replaceFile } from "../src/game/files.ts";
import { readDefaultBuilds } from "../src/game/mod.ts";
import { findCitadel, launchOptionsFile, locate, loginStamp } from "../src/game/steam.ts";

const ACCOUNT = 1;
const base = (heroId: number, item = 100, style: StyleKey = "gun"): HeroBuild => ({
  heroId,
  name: `Hero ${heroId} Base | Hexed`,
  description: `Text\n${baseMarker(heroId, style)}`,
  language: 0,
  categories: [{ name: "Early", width: 100, height: 100, optional: false, mods: [{ itemId: item }] }],
  abilitySteps: [{ abilityId: 7, currency: 2, delta: -1 }],
});
const blob = (build: HeroBuild): Kv3Value => ({ tag: TAG.blob, value: wrapBuild(encodeHeroBuild(build)) });
const mine: HeroBuild = { ...base(1), id: 1, authorId: ACCOUNT, name: "My own build", description: "By hand" };
const pretender: HeroBuild = { ...base(1), id: 2, authorId: 99, name: "Copied text of Hexed" };

const short = (values: Kv3Value[]): Kv3Value => ({ tag: TAG.shortArray, value: values, element: { tag: TAG.blob } });
const cache = (unpublished: Kv3Value[]): Kv3Document => ({
  format: Buffer.alloc(16, 5),
  root: {
    tag: TAG.object,
    value: [
      [
        "LastUsedBuilds",
        {
          tag: TAG.object,
          value: [
            ["hero_one", { tag: 11, value: 3 }],
            ["hero_two", { tag: 15, value: 0n }],
          ],
        },
      ],
      ["Favorites", short([blob({ ...base(5), id: 5000, authorId: 9, publishedAt: 1 })])],
      ["Unpublished", unpublished.length > 0 ? short(unpublished) : { tag: TAG.array, value: [] }],
      ["SavedLastUsed", { tag: TAG.array, value: [] }],
    ],
  },
});

let folder: string;
let target: InstallTarget;
let gameOpen: boolean | (() => boolean);
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed é "));
  gameOpen = false;
  target = {
    file: join(folder, "cached_hero_builds.kv3"),
    accountId: ACCOUNT,
    backups: createBackups(join(folder, "backups")),
    processes: { isRunning: () => Promise.resolve(typeof gameOpen === "function" ? gameOpen() : gameOpen) },
  };
  await writeFile(target.file, encodeKv3(cache([blob(mine), blob(pretender)])));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const section = async (name: string): Promise<Kv3Value> =>
  (decodeKv3(await readFile(target.file)).root.value as [string, Kv3Value][]).find(
    ([key]) => key === name,
  )?.[1] as Kv3Value;
const installed = async (): Promise<HeroBuild[]> =>
  ((await section("Unpublished")).value as Kv3Value[]).map(({ value }) =>
    decodeHeroBuild(unwrapBuild(value as Buffer)),
  );

test("installs, updates only what changed, and keeps other builds and local IDs", async () => {
  const first = await installBases(target, [base(1), base(2)], { now: 1000 });
  // ID 3 is the selection of hero_one: a new build must not steal it.
  expect(first).toMatchObject({ status: "installed", created: 2, updated: 0, ids: { "1:gun": 4, "2:gun": 5 } });
  expect((await installed()).slice(0, 2)).toEqual([mine, pretender]);

  const before = await readFile(target.file);
  expect(await installBases(target, [base(1), base(2)], { now: 2000 })).toMatchObject({ status: "unchanged" });
  expect(await readFile(target.file)).toEqual(before);

  const next = await installBases(target, [base(1, 200)], { now: 3000 });
  expect(next).toMatchObject({ created: 0, updated: 1, removed: 0, ids: { "1:gun": 4, "2:gun": 5 } });
  expect((await installed()).map(({ id, updatedAt }) => [id, updatedAt])).toEqual([
    [1, undefined],
    [2, undefined],
    [4, 3000],
    [5, 1000],
  ]);
  expect((await section("LastUsedBuilds")).value).toEqual([
    ["hero_one", { tag: 11, value: 3 }],
    ["hero_two", { tag: 15, value: 0n }],
  ]);
});

test("a hero with two styles has two bases, and one that loses a style loses its base", async () => {
  const both = [base(2, 100, "spirit"), base(2, 200, "gun")];
  const keepSelected = new Map([[2, "hero_two"]]);
  const first = await installBases(target, both, { now: 1, keepSelected });
  expect(first).toMatchObject({ created: 2, ids: { "2:spirit": 4, "2:gun": 5 } });
  expect((await section("LastUsedBuilds")).value).toContainEqual(["hero_two", { tag: 11, value: 4 }]);

  // The user prefers the other style: the app leaves it like that, whichever comes first today.
  const file = decodeKv3(await readFile(target.file));
  const last = (file.root.value as [string, Kv3Value][])[0]?.[1].value as [string, Kv3Value][];
  last[1] = ["hero_two", { tag: 11, value: 5 }];
  await writeFile(target.file, encodeKv3(file));
  expect(await installBases(target, both, { now: 2, keepSelected })).toMatchObject({ status: "unchanged" });

  expect(await installBases(target, [base(2, 100, "spirit")], { now: 3 })).toMatchObject({ removed: 1 });
  expect((await installed()).map(({ id }) => id)).toEqual([1, 2, 4]);
  expect((await section("LastUsedBuilds")).value).toContainEqual(["hero_two", { tag: 11, value: 4 }]);
});

test("copies, renamed and published versions of a base belong to the user", async () => {
  const own = { ...base(1), authorId: ACCOUNT };
  const users = [
    { ...own, id: 1, originId: 4 },
    { ...own, id: 2, name: "Copy of Hero 1" },
    { ...own, id: 5, publishedAt: 100 },
  ];
  await writeFile(target.file, encodeKv3(cache(users.map(blob))));
  expect(await installBases(target, [base(1, 200)], { now: 1 })).toMatchObject({ created: 1, updated: 0, removed: 0 });
  await removeBuilds(target);
  expect((await installed()).map(({ id }) => id)).toEqual([1, 2, 5]);
});

test("a build that cannot be read stops the write: its ID could be reused", async () => {
  const broken = blob({ ...base(2), id: 1, authorId: 99 });
  const bytes = Buffer.concat([encodeHeroBuild({ ...base(2), id: 1, authorId: 99 }), Buffer.from([0x7b])]);
  await writeFile(target.file, encodeKv3(cache([{ ...broken, value: wrapBuild(bytes) }])));
  await expect(installBases(target, [base(7)], { now: 1 })).rejects.toThrow("cannot read");
});

test("restoring returns the same bytes", async () => {
  const original = await readFile(target.file);
  const result = await installBases(target, [base(1)], { now: 1 });
  if (!("backupId" in result) || !result.backupId) throw new Error("no backup");
  expect(await restoreBuilds(target, result.backupId)).toBe("restored");
  expect(await readFile(target.file)).toEqual(original);
  await expect(restoreBuilds({ ...target, accountId: 2 }, result.backupId)).rejects.toThrow("another file or account");
});

test("removing takes out only Hexed builds and the selections of them", async () => {
  await installBases(target, [base(1), base(2)], { now: 1, keepSelected: new Map([[2, "hero_two"]]) });
  expect((await section("LastUsedBuilds")).value).toEqual([
    ["hero_one", { tag: 11, value: 3 }],
    ["hero_two", { tag: 11, value: 5 }],
  ]);
  expect(await removeBuilds(target)).toMatchObject({ status: "installed", removed: 2 });
  expect(await installed()).toEqual([mine, pretender]);
  expect((await section("LastUsedBuilds")).value).toEqual([
    ["hero_one", { tag: 11, value: 3 }],
    ["hero_two", { tag: 15, value: 0n }],
  ]);
});

test("match builds stay when the bases are updated, and leave with the removal", async () => {
  const match = { ...base(1), id: 9, authorId: ACCOUNT, description: `x\n${matchMarker("gun", "77")}` };
  await writeFile(target.file, encodeKv3(cache([blob(match)])));
  await installBases(target, [base(1), { ...match, id: undefined }], { now: 1 });
  expect((await installed()).map(({ id }) => id)).toEqual([9, 1]);
  await removeBuilds(target);
  expect(await installed()).toEqual([]);
});

test("an open game defers, also when it opens during the write", async () => {
  const original = await readFile(target.file);
  gameOpen = true;
  expect(await installBases(target, [base(1)], { now: 1 })).toEqual({ status: "deferred" });
  let calls = 0;
  gameOpen = () => ++calls > 2;
  expect(await installBases(target, [base(1)], { now: 1 })).toEqual({ status: "deferred" });
  expect(calls).toBe(3);
  expect(await readFile(target.file)).toEqual(original);
  expect((await readdir(folder)).sort()).toEqual(["backups", "cached_hero_builds.kv3"]);
});

test("a missing or unknown file is never replaced", async () => {
  await writeFile(target.file, "not a cache");
  await expect(installBases(target, [base(1)], { now: 1 })).rejects.toThrow();
  expect(await readFile(target.file, "utf8")).toBe("not a cache");
  await rm(target.file);
  expect(await installBases(target, [base(1)], { now: 1 })).toEqual({ status: "missing" });
  expect(await readdir(folder)).toEqual([]);
});

test("more than 255 builds still fit", async () => {
  const many = Array.from({ length: 300 }, (_, index) => base(index + 1));
  expect(await installBases(target, many, { now: 1 })).toMatchObject({ created: 300 });
  expect(await installed()).toHaveLength(302);
});

test("a failed check after the write puts the original back", async () => {
  const file = join(folder, "any.txt");
  await writeFile(file, "old");
  const verify = (): never => {
    throw new Error("bad");
  };
  const { backups } = target;
  const free = (): Promise<null> => Promise.resolve(null);
  const request = { file, expected: Buffer.from("old"), next: Buffer.from("new"), backups, kind: "gameinfo", verify };
  await expect(replaceFile({ ...request, blockedBy: free })).rejects.toThrow("restored: bad");
  expect(await readFile(file, "utf8")).toBe("old");
});

test("keeps the oldest backup and the 5 most recent ones of each kind, and refuses damaged ones", async () => {
  let at = Date.now();
  const backups = createBackups(join(folder, "backups"), () => ++at);
  const first = await backups.save("gameinfo", Buffer.from("x"));
  for (let index = 0; index < 25; index++) await backups.save("builds-1", Buffer.from(`${index}`));
  const list = await backups.list("builds-1");
  const kept = await Promise.all(list.map(async ({ id }) => String(await backups.read(id))));
  expect(kept).toEqual(["24", "23", "22", "21", "20", "0"]);
  expect((await backups.read(first.id)).toString()).toBe("x");
  await writeFile(join(folder, "backups", first.id), "y");
  await expect(backups.read(first.id)).rejects.toThrow("damaged");
  await expect(backups.read("../../secret")).rejects.toThrow("Unknown backup");
});

test("finds the game in another library and the most recent account", async () => {
  const steam = join(folder, "Steam");
  const library = join(folder, "Outra Biblioteca");
  const citadel = join(library, "steamapps", "common", "Deadlock", "game", "citadel");
  await mkdir(citadel, { recursive: true });
  await mkdir(join(steam, "config"), { recursive: true });
  await mkdir(join(steam, "steamapps"), { recursive: true });
  await writeFile(
    join(steam, "steamapps", "libraryfolders.vdf"),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${library.replaceAll("\\", "\\\\")}"\n\t}\n}\n`,
  );
  const user = (id: number, at: number): string =>
    `\t"${76561197960265728n + BigInt(id)}"\n\t{\n\t\t"PersonaName"\t\t"a \\"b\\" {"\n\t\t"timestamp"\t\t"${at}"\n\t}\n`;
  await writeFile(join(steam, "config", "loginusers.vdf"), `"users"\n{\n${user(10, 5)}${user(20, 9)}}\n`);
  const found = await locate({ steamRoot: steam });
  expect(found).toEqual({
    steam,
    citadel,
    accountId: 20,
    accounts: [20, 10],
    names: { 10: `a "b" {`, 20: `a "b" {` },
  });
  expect(launchOptionsFile(found)).toBe(join(steam, "userdata", "20", "config", "localconfig.vdf"));
  // Somebody else signs in.
  const before = await loginStamp(steam);
  const signedIn = `"users"\n{\n${user(10, 5).replace("\t}", '\t\t"MostRecent"\t\t"1"\n\t}')}${user(20, 9)}}\n`;
  await writeFile(join(steam, "config", "loginusers.vdf"), signedIn);
  await utimes(join(steam, "config", "loginusers.vdf"), 1, 1);
  expect(await loginStamp(steam)).not.toBe(before);
  expect((await locate({ steamRoot: steam })).accountId).toBe(10);
  expect(await loginStamp(folder)).toBeNull();
});

test("finds the game from its folder, a folder inside it, a Steam library, and not from the wrong ones", async () => {
  const library = join(folder, "Steam");
  const game = join(library, "steamapps", "common", "Deadlock");
  const citadel = join(game, "game", "citadel");
  await mkdir(join(game, "game", "bin", "win64"), { recursive: true });
  await mkdir(citadel);
  await writeFile(join(citadel, "gameinfo.gi"), "");
  await writeFile(join(citadel, "pak01_dir.vpk"), "");
  for (const start of [game, join(game, "game"), citadel, join(game, "game", "bin", "win64"), library]) {
    expect(findCitadel(start)).toBe(citadel);
  }
  await mkdir(join(folder, "Documents"));
  expect(findCitadel(join(folder, "Documents"))).toBeNull();
  for (const [name, file] of [
    ["NoInfo", "pak01_dir.vpk"],
    ["NoPak", "gameinfo.gi"],
  ] as const) {
    await mkdir(join(folder, name, "game", "citadel"), { recursive: true });
    await writeFile(join(folder, name, "game", "citadel", file), "");
    expect(findCitadel(join(folder, name))).toBeNull();
  }
});

test("a game folder that does not exist is refused with the chosen folder named", async () => {
  await mkdir(join(folder, "Steam"));
  await expect(locate({ steamRoot: join(folder, "Steam"), gameDir: join(folder, "gone") })).rejects.toThrow(
    "chosen folder",
  );
});

test("the uninstaller goes on without the game, and nobody else does", async () => {
  const steam = join(folder, "Steam");
  await mkdir(join(steam, "config"), { recursive: true });
  await writeFile(join(steam, "config", "loginusers.vdf"), `"users"\n{\n\t"76561197960265738"\n\t{\n\t}\n}\n`);
  await expect(locate({ steamRoot: steam })).rejects.toThrow("was not found in any Steam library");
  const usual = join(steam, "steamapps", "common", "Deadlock", "game", "citadel");
  expect(await locate({ steamRoot: steam, withoutGame: true })).toMatchObject({ accountId: 10, citadel: usual });
  const gameDir = join(folder, "gone");
  expect((await locate({ steamRoot: steam, gameDir, withoutGame: true })).citadel).toBe(gameDir);
});

const match = (heroId: number, matchId: string, item = 100): HeroBuild => ({
  ...base(heroId, item),
  name: `Hero ${heroId} Match | Hexed`,
  description: `Text\n${matchMarker("gun", matchId)}`,
});

test("each hero keeps its base and its match build, and the daily update only touches the base", async () => {
  await installBases(target, [base(1), match(1, "none")], { now: 1 });
  const names = (await installed()).slice(2).map(({ name }) => name);
  expect(names).toEqual(["Hero 1 Base | Hexed", "Hero 1 Match | Hexed"]);

  const seed = (await installed())[3];
  expect(await installBases(target, [base(1, 200), match(1, "none", 200)], { now: 2 })).toMatchObject({ updated: 1 });
  expect((await installed())[3]).toEqual(seed);
  const played = { ...match(1, "77", 300), id: 5, authorId: ACCOUNT };
  await writeFile(target.file, encodeKv3(cache([blob({ ...base(1), id: 4, authorId: ACCOUNT }), blob(played)])));
  const result = await installBases(target, [base(1, 200), match(1, "none", 200)], { now: 3 });
  expect(result).toMatchObject({ created: 0, updated: 1, removed: 0, ids: { "1:gun": 4 } });
  expect((await installed())[1]).toEqual(played);
});

test("of two match builds of one hero, the newest one stays", async () => {
  const old = blob({ ...match(1, "76"), id: 5, authorId: ACCOUNT, updatedAt: 10 });
  const recent = { ...match(1, "77"), id: 6, authorId: ACCOUNT, updatedAt: 20 };
  await writeFile(target.file, encodeKv3(cache([old, blob(recent)])));
  expect(await installBases(target, [match(1, "none")], { now: 30 })).toMatchObject({ created: 0, removed: 1 });
  expect(await installed()).toEqual([recent]);
});

const styled = (heroId: number, style: StyleKey, item: number, matchId?: string): HeroBuild =>
  matchId === undefined
    ? base(heroId, item, style)
    : {
        ...base(heroId, item, style),
        name: `Hero ${heroId} Match ${style === "gun" ? "Gun" : "Spirit"} | Hexed`,
        description: `Text\n${matchMarker(style, matchId)}`,
      };

const two = [styled(1, "gun", 100), styled(1, "spirit", 200)];
const pastedBuild = (id: number, name: string, item: number): HeroBuild => {
  return { ...base(1, item), id, authorId: ACCOUNT, name, originId: 1, description: "", updatedAt: id };
};

test("a hero with two styles keeps both bases and one match build, which changes place with the choice", async () => {
  expect(await installBases(target, [...two, styled(1, "gun", 100, "none")], { now: 1 })).toMatchObject({ created: 3 });
  const names = async (): Promise<string[]> => (await installed()).slice(2).map(({ name }) => name);
  expect(await names()).toEqual(["Hero 1 Base | Hexed", "Hero 1 Base | Hexed", "Hero 1 Match Gun | Hexed"]);
  const ids = (await installed()).map(({ id }) => id);
  const other = [...two, styled(1, "spirit", 200, "none")];
  expect(await installBases(target, other, { now: 2 })).toMatchObject({ created: 0, updated: 1, removed: 0 });
  expect((await names()).at(-1)).toBe("Hero 1 Match Spirit | Hexed");
  // The same ID: who had it selected stays on it.
  expect((await installed()).map(({ id }) => id)).toEqual(ids);
  expect(await installBases(target, other, { now: 3 })).toMatchObject({ status: "unchanged" });
  // The data of the chosen style is late today. The other one does not take its place.
  const late = [styled(1, "gun", 100), styled(1, "gun", 100, "none")];
  await installBases(target, late, { now: 4, incomplete: new Set([1]) });
  expect((await names()).at(-1)).toBe("Hero 1 Match Spirit | Hexed");
});

test("the match builds of every style, from the versions before this one, become the chosen one", async () => {
  const older = [
    pastedBuild(6, "Hero 1 Match Gun | Hexed", 300),
    pastedBuild(7, "Hero 1 Match Spirit | Hexed", 400),
    { ...styled(1, "gun", 100, "none"), id: 8, authorId: ACCOUNT, name: "Hero 1 Match Melee | Hexed" },
  ];
  for (const [style, kept] of [
    ["gun", 6],
    ["spirit", 7],
  ] as const) {
    const file = cache([mine, pretender, ...older].map(blob));
    // The player had the melee one selected.
    ((file.root.value as [string, Kv3Value][])[0]?.[1].value as [string, Kv3Value][])[0] = [
      "hero_one",
      { tag: 11, value: 8 },
    ];
    await writeFile(target.file, encodeKv3(file));
    const before = ((await section("Unpublished")).value as Kv3Value[]).slice(0, 2);
    const wanted = [...two, styled(1, style, 100, "none")];
    expect(await installBases(target, wanted, { now: 9 })).toMatchObject({ created: 2, updated: 0, removed: 2 });
    expect(((await section("Unpublished")).value as Kv3Value[]).slice(0, 2)).toEqual(before);
    // The one that a match filled stays as it is, and takes the selection.
    expect((await installed())[2]).toEqual(older.find(({ id }) => id === kept));
    expect((await section("LastUsedBuilds")).value).toContainEqual(["hero_one", { tag: 11, value: kept }]);
    expect(await installBases(target, wanted, { now: 10 })).toMatchObject({ status: "unchanged" });
  }
});

test("a match build that the game changed is still ours: no copy stays, and the new language replaces it", async () => {
  const pasted = (id: number, name: string, item: number, more: Partial<HeroBuild> = {}): HeroBuild => {
    return { ...base(1, item), id, authorId: ACCOUNT, name, originId: 1, description: "", updatedAt: id, ...more };
  };
  const seeds = [styled(1, "gun", 100), styled(1, "gun", 100, "none")];
  const old = { ...styled(1, "gun", 100, "none"), id: 5, authorId: ACCOUNT, name: "Herói 1 Match Gun | Hexed" };
  const users = { ...pasted(7, "Hero 1 Match Gun | Hexed", 1), originId: 700 };
  // The mod filled build 6, and the one of the old language stayed empty.
  await writeFile(target.file, encodeKv3(cache([old, pasted(6, "Hero 1 Match Gun | Hexed", 300), users].map(blob))));
  expect(await installBases(target, seeds, { now: 1 })).toMatchObject({ created: 1, updated: 0, removed: 1 });
  expect((await installed()).map(({ id }) => id)).toEqual([6, 7, 1]);
  // A build of a match stays until the language changes, and keeps its ID, so that it stays selected.
  expect(await installBases(target, seeds, { now: 2 })).toMatchObject({ status: "unchanged" });
  const other = seeds.map((build) => ({ ...build, name: build.name.replace("Hero", "Held") }));
  expect(await installBases(target, other, { now: 3 })).toMatchObject({ created: 0, updated: 2, removed: 0 });
  expect((await installed()).map(({ id, name }) => [id, name])).toEqual([
    [6, "Held 1 Match Gun | Hexed"],
    [7, "Hero 1 Match Gun | Hexed"],
    [1, "Held 1 Base | Hexed"],
  ]);
  // A hero with the same name in both languages.
  await writeFile(target.file, encodeKv3(cache([blob(pasted(6, "Hero 1 Match Gun | Hexed", 300))])));
  await installBases(target, seeds, { now: 4 });
  expect(await installBases(target, seeds, { now: 5, renew: true })).toMatchObject({ created: 0, updated: 1 });
  await removeBuilds(target);
  expect(await installed()).toEqual([]);
});

test("of two pasted match builds of one style, the one of the chosen ability stays", async () => {
  const names = ["✦ One Hero ❖ SPIRIT", "✧ Two Hero ❖ SPIRIT"] as const;
  const bases = names.map((name, index) => ({
    ...base(1),
    name: `${name} | Hexed`,
    description: `Text\n${baseMarker(1, `spirit:${101 + index}`)}`,
  }));
  const seed = {
    ...base(1),
    name: `${names[1]} · Match | Hexed`,
    description: `Text\n${matchMarker("spirit:102", "none")}`,
  };
  // The game keeps the name of a pasted build, and can lose its description.
  const pasted = names.map((name, index) => pastedBuild(6 + index, `${name} · Match | Hexed`, 300));
  await writeFile(target.file, encodeKv3(cache(pasted.map(blob))));
  const builds = [...bases, seed];
  expect(await installBases(target, builds, { now: 1 })).toMatchObject({ created: 2, updated: 0, removed: 1 });
  expect((await installed())[0]).toEqual(pasted[1]);
  expect(await installBases(target, builds, { now: 2 })).toMatchObject({ status: "unchanged" });
});

test("a style that turns into two abilities leaves no build of the older version, pasted or not", async () => {
  const older = [
    { ...base(1), id: 6, authorId: ACCOUNT, name: "« HERO 1 » Base Gun | Hexed" },
    { ...base(1), id: 7, authorId: ACCOUNT, originId: 1, name: "« HERO 1 » Match Gun | Hexed", description: "" },
  ];
  await writeFile(target.file, encodeKv3(cache([mine, ...older].map(blob))));
  const names = ["✦ One Hero ◎ GUN", "✧ Two Hero ◎ GUN"] as const;
  const bases = names.map((name, index) => ({
    ...base(1),
    name: `${name} | Hexed`,
    description: `Text\n${baseMarker(1, `gun:${101 + index}`)}`,
  }));
  const seed = {
    ...base(1),
    name: `${names[0]} · Match | Hexed`,
    description: `Text\n${matchMarker("gun:101", "none")}`,
  };
  const builds = [...bases, seed];
  expect(await installBases(target, builds, { now: 1 })).toMatchObject({ created: 2, updated: 1, removed: 1 });
  expect((await installed()).map(({ name }) => name).sort()).toEqual(
    ["My own build", ...builds.map(({ name }) => name)].sort(),
  );
});

test("builds with the names of an older version get the new ones in their place, and undo removes both", async () => {
  const older = [styled(1, "gun", 100), styled(1, "gun", 100, "none")];
  const renamed = older.map((build) => ({ ...build, name: build.name.replace("Hero 1", "« HERO 1 »") }));
  await installBases(target, older, { now: 1, keepSelected: new Map([[1, "hero_one"]]) });
  const [ids, selected] = [(await installed()).map(({ id }) => id), await section("LastUsedBuilds")];
  expect(await installBases(target, renamed, { now: 2 })).toMatchObject({ created: 0, updated: 2, removed: 0 });
  expect((await installed()).slice(2).map(({ name }) => name)).toEqual([
    "« HERO 1 » Base | Hexed",
    "« HERO 1 » Match Gun | Hexed",
  ]);
  expect((await installed()).map(({ id }) => id)).toEqual(ids);
  expect(await section("LastUsedBuilds")).toEqual(selected);
  expect(await installBases(target, renamed, { now: 3 })).toMatchObject({ status: "unchanged" });
  await removeBuilds(target);
  expect((await installed()).map(({ name }) => name)).toEqual(["My own build", "Copied text of Hexed"]);
});

test("a build that the player chose stays selected, whoever made it", async () => {
  await installBases(target, [base(1), base(2)], {
    now: 1,
    keepSelected: new Map([
      [1, "hero_one"],
      [2, "hero_two"],
    ]),
  });
  expect((await section("LastUsedBuilds")).value).toEqual([
    ["hero_one", { tag: 11, value: 3 }],
    ["hero_two", { tag: 11, value: 5 }],
  ]);
});

test("Valve default builds and orphaned Hexed SavedLastUsed builds yield to keepSelected, while community builds with matching IDs stay", async () => {
  const valveKv3 = `<!-- kv3 encoding:text -->
{
  hero_chrono =
  [
    [
      "Default Paradox Build",
      1008,
      #[ 08 F0 07 ],
    ],
  ]
  hero_atlas =
  [
    [
      "Default Abrams Build",
      1005,
      #[ 08 ED 07 ],
    ],
    [
      "Beginner Abrams Build",
      1026,
      #[ 08 82 08 ],
    ],
  ]
  hero_artist =
  [
    [
      "Default Violet Build",
      1041,
      #[ 08 91 08 ],
    ],
  ]
}`;
  const defaultBuilds = parseDefaultBuilds(valveKv3);
  expect([...(defaultBuilds.get("hero_atlas") ?? [])]).toEqual([1005, 1026]);
  expect([...(defaultBuilds.get("hero_chrono") ?? [])]).toEqual([1008]);

  // Also test reading cfg/valve_builds.kv3 straight from a pak01_dir.vpk archive.
  const citadel = join(folder, "citadel");
  await mkdir(citadel, { recursive: true });
  await writeFile(
    join(citadel, "pak01_dir.vpk"),
    encodeVpk([{ path: "cfg/valve_builds.kv3", data: Buffer.from(valveKv3) }]),
  );
  expect(await readDefaultBuilds(citadel)).toEqual(defaultBuilds);
  expect(await readDefaultBuilds(join(folder, "missing"))).toEqual(new Map());

  const oldHexed: HeroBuild = { ...base(1), id: 1, authorId: ACCOUNT };
  const file: Kv3Document = {
    format: Buffer.alloc(16, 5),
    root: {
      tag: TAG.object,
      value: [
        [
          "LastUsedBuilds",
          {
            tag: TAG.object,
            value: [
              ["hero_inferno", { tag: 16, value: 1n }],
              ["hero_chrono", { tag: 11, value: 1008 }],
              ["hero_atlas", { tag: 11, value: 1026 }],
              ["hero_yamato", { tag: 11, value: 1041 }],
              ["hero_priest", { tag: 11, value: 1076661 }],
            ],
          },
        ],
        ["Favorites", { tag: TAG.array, value: [] }],
        ["Unpublished", short([blob({ ...base(1), id: 33, authorId: ACCOUNT })])],
        ["SavedLastUsed", short([blob(oldHexed)])],
      ],
    },
  };
  await writeFile(target.file, encodeKv3(file));
  const keepSelected = new Map([
    [1, "hero_inferno"],
    [6, "hero_atlas"],
    [10, "hero_chrono"],
    [27, "hero_yamato"],
    [65, "hero_priest"],
  ]);
  await installBases(target, [base(1), base(6), base(10), base(27), base(65)], {
    now: 2,
    keepSelected,
    defaultBuilds,
  });
  const selected = new Map(
    ((await section("LastUsedBuilds")).value as [string, Kv3Value][]).map(([key, { value }]) => [key, Number(value)]),
  );
  // Orphaned Hexed build 1 from SavedLastUsed moves to Infernus's surviving Hexed base 33.
  expect(selected.get("hero_inferno")).toBe(33);
  // Valve default builds for Paradox (1008) and Abrams (1026) get Hexed bases.
  expect(selected.get("hero_chrono")).not.toBe(1008);
  expect(selected.get("hero_atlas")).not.toBe(1026);
  // Published community build 1041 on Yamato stays even though 1041 is Violet's Valve default; Priest's stays too.
  expect(selected.get("hero_yamato")).toBe(1041);
  expect(selected.get("hero_priest")).toBe(1076661);
  // SavedLastUsed itself stays untouched.
  expect(((await section("SavedLastUsed")).value as Kv3Value[]).length).toBe(1);
});

test("a style the hero no longer has takes its base and its match build, and nothing else", async () => {
  await installBases(target, [styled(1, "gun", 100), styled(1, "gun", 100, "none")], { now: 1 });
  const result = await installBases(target, [styled(1, "spirit", 200)], { now: 2 });
  expect(result).toMatchObject({ created: 1, removed: 2 });
  const after = await installed();
  expect(after.slice(0, 2)).toEqual([mine, pretender]);
  expect(after.slice(2).map(({ description }) => description)).toEqual([`Text\n${baseMarker(1, "spirit")}`]);
});

test("an old other base and match build are replaced by the new spirit and melee ones, and the player's build stays byte for byte", async () => {
  // Versions up to 1.5 wrote "other" for every style without guns, in the markers of the builds that Hexed made.
  const oldBase: HeroBuild = { ...base(1, 100), id: 6, authorId: ACCOUNT, description: "Text\n[mf:base:1:other:1]" };
  const oldMatch: HeroBuild = {
    ...match(1, "none", 100),
    id: 7,
    authorId: ACCOUNT,
    description: "Text\n[mf:match:other:none]",
  };
  await writeFile(target.file, encodeKv3(cache([blob(mine), blob(pretender), blob(oldBase), blob(oldMatch)])));
  const before = ((await section("Unpublished")).value as Kv3Value[]).map(({ value }) => value as Buffer);

  const result = await installBases(
    target,
    [styled(1, "spirit", 200), styled(1, "melee", 300), styled(1, "melee", 300, "none")],
    { now: 5 },
  );
  // The match build changes in its place, so it stays selected.
  expect(result).toMatchObject({ created: 2, updated: 1, removed: 1 });

  const after = ((await section("Unpublished")).value as Kv3Value[]).map(({ value }) => value as Buffer);
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toEqual(before[1]);
  const descriptions = (await installed()).map(({ description }) => description);
  expect(descriptions.slice(0, 2)).toEqual([mine.description, pretender.description]);
  expect(descriptions.slice(2).sort()).toEqual(
    [
      `Text\n${baseMarker(1, "spirit")}`,
      `Text\n${baseMarker(1, "melee")}`,
      `Text\n${matchMarker("melee", "none")}`,
    ].sort(),
  );
});

test("a base that the mod pasted is written again in its place, and a copy of the player never changes", async () => {
  const styled = (slot: string, name: string): HeroBuild => ({
    ...base(1, 500),
    name,
    description: `Text\n${baseMarker(1, slot)}`,
  });
  const wanted = [styled("gun", "✦ Hero 1 ◎ GUN | Hexed"), styled("spirit:101", "✧ One Hero 1 ❖ SPIRIT | Hexed")];
  // The mod wrote over both, with the star of another rank. The player pasted a copy by hand, and changed it.
  const pasted = [
    pastedBuild(5, "✧ Shot Hero 1 ◎ GUN | Hexed", 300),
    pastedBuild(6, "✧ One Hero 1 ❖ SPIRIT | Hexed", 300),
  ];
  const copy = pastedBuild(9, "✦ Hero 1 ◎ GUN | Hexed", 77);
  const known = { ...target, pasted: new Set(["1:gun", "1:spirit"]) };
  await writeFile(target.file, encodeKv3(cache([...pasted, copy].map(blob))));
  expect(await installBases(known, wanted, { now: 1 })).toMatchObject({ created: 0, updated: 2, removed: 0 });
  expect((await installed()).map(({ id, name }) => [id, name])).toEqual([
    [5, wanted[0]?.name],
    [6, wanted[1]?.name],
    [9, copy.name],
  ]);
  // The style leaves, comes back, and everything of Hexed is removed: the copy stays through all of it.
  for (const builds of [[wanted[1] as HeroBuild], wanted]) await installBases(target, builds, { now: 2 });
  expect((await installed()).find(({ id }) => id === 9)).toEqual(copy);
  expect(await removeBuilds(known)).toMatchObject({ removed: 2 });
  expect(await installed()).toEqual([copy]);
  await installBases(target, wanted, { now: 3 });
  expect((await installed())[0]).toEqual(copy);
});
