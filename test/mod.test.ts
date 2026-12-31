import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  type BrokerLabels,
  buildModPackage,
  encodeVpk,
  fitsScript,
  LAYOUT as SHOP_PAGE,
  type ModPackage,
  type ModSource,
  NEEDED,
  readVpkTree,
  vpkSizes,
} from "../src/core/modPackage.ts";
import { createBackups } from "../src/game/files.ts";
import type { SettingsContext } from "../src/game/gameSettings.ts";
import { layoutText } from "../src/core/shopLayout.ts";
import { installMod, listMods, modStatus, removeMod, repairMod } from "../src/game/mod.ts";
import { attribute, compiled, LAYOUT, NEW_SHOP, PAGE, SHOP, shopOf } from "./shopPage.ts";

const layout = LAYOUT;
const script = await readFile("mod/match_build.js", "utf8");
const source = { script, version: "1.2.3" };
const pack = buildModPackage({ ...source, layout });
/** The shop of the small game of the tests. */
const install = (into: SettingsContext, mod: ModSource = source) => installMod(into, mod);
const repair = (into: SettingsContext, mod: ModSource = source) => repairMod(into, mod);

/** Reads a package back, independent of the code that wrote it. */
function files({ bytes }: Pick<ModPackage, "bytes">): Map<string, Buffer> {
  const { header, tree } = vpkSizes(bytes);
  const data = header + tree;
  return new Map(
    readVpkTree(bytes.subarray(header, data)).map(({ path, crc, offset, length }) => {
      const content = bytes.subarray(data + offset, data + offset + length);
      expect(crc32(content)).toBe(crc);
      return [path, content];
    }),
  );
}

test("the package has the layout with our script, and the script with the version", () => {
  const content = files(pack);
  expect([...content.keys()]).toEqual([
    "panorama/layout/citadel_shop_mods_build.vxml_c",
    "panorama/scripts/hexed/match_build.vts_c",
  ]);
  for (const [path, bytes] of content) {
    expect(bytes.readUInt32LE(0)).toBe(bytes.length);
    expect(bytes.toString("latin1", 16, 20)).toBe("DATA");
    const data = bytes.subarray(32);
    expect(bytes.readUInt32LE(24)).toBe(data.length);
    if (path.endsWith(".vxml_c")) {
      const xml = data.subarray(6);
      expect(data.readUInt32LE(0)).toBe(crc32(xml));
      const text = xml.toString();
      expect(text).toContain('<include src="s2r://panorama/scripts/hexed/match_build.vts" />');
      expect(text.replace(/\t<scripts>[^]*<\/scripts>\n/, "")).toBe(layout.replaceAll("\r\n", "\n"));
    } else expect(data.toString()).toContain("v1.2.3 loaded");
  }
});

test("the page comes from the game of the player, and one with something new is refused", async () => {
  expect(layoutText(SHOP.page)).toBe(LAYOUT);
  expect(() => layoutText(compiled({ eType: "ROOT", children: [{ eType: "SCRIPT_BODY" }] }))).toThrow("unknown part");
  const strange = { eType: "PANEL", name: "Panel", children: [attribute('a="b" c', "d")] };
  expect(() => layoutText(compiled({ eType: "ROOT", children: [strange] }))).toThrow("unknown name");
  expect(() => layoutText(compiled({ ...PAGE, eType: "ROOT" }).subarray(0, 60))).toThrow();
  // The list still has the number of the page, but the data is another.
  const damaged = Buffer.from(SHOP.bytes);
  damaged[damaged.length - 1] = 1 + (damaged.at(-1) ?? 0);
  await writeFile(join(citadel, "pak01_dir.vpk"), damaged);
  await expect(install(context)).rejects.toThrow("damaged");
  expect(await info()).toContain("citadel");
  expect(await listMods(context)).toEqual([]);
});

test("the page is found in a numbered package, with its first bytes in the list", async () => {
  const [start, rest] = [SHOP.page.subarray(0, 10), SHOP.page.subarray(10)];
  const entry = Buffer.alloc(18);
  entry.writeUInt32LE(crc32(SHOP.page), 0);
  entry.writeUInt16LE(start.length, 4);
  entry.writeUInt16LE(7, 6);
  entry.writeUInt32LE(33, 8);
  entry.writeUInt32LE(rest.length, 12);
  entry.writeUInt16LE(0xffff, 16);
  const name = Buffer.from("vxml_c\0panorama/layout\0citadel_shop_mods_build\0");
  const tree = Buffer.concat([name, entry, start, Buffer.alloc(3)]);
  const header = Buffer.alloc(28);
  [0x55aa1234, 2, tree.length].forEach((value, index) => header.writeUInt32LE(value, index * 4));
  await writeFile(join(citadel, "pak01_dir.vpk"), Buffer.concat([header, tree]));
  await writeFile(join(citadel, "pak01_007.vpk"), Buffer.concat([Buffer.alloc(33, 9), rest, Buffer.alloc(5, 9)]));
  const { file } = await install(context);
  expect((await readFile(join(addons, file))).equals(pack.bytes)).toBe(true);
});

test("the same sources give the same package on any computer", () => {
  const windows = (text: string): string => text.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n");
  const again = buildModPackage({ layout: windows(layout), script: windows(script), version: "1.2.3" });
  expect(again.bytes.equals(pack.bytes)).toBe(true);
  expect(() => buildModPackage({ layout: "<root/>", script, version: "1" })).toThrow("no place");
  expect(() => vpkSizes(Buffer.alloc(12))).toThrow("not a VPK");
  expect(() => readVpkTree(Buffer.from("txt\0folder\0name\0"))).toThrow("cut");
});

const gameinfo = `"GameInfo"\r\n{\r\n\tFileSystem\r\n\t{\r\n\t\tSearchPaths\r\n\t\t{\r\n\t\t\tGame\t\t\t\tcitadel\r\n\t\t}\r\n\t}\r\n}\r\n`;
/** The index of a game package (VPK version 2) with one file. */
function gamePackage(path: string, crc: number): Buffer {
  const [, folder = "", name = "", extension = ""] = /^(.*)\/([^/]+)\.(\w+)$/.exec(path) ?? [];
  const entry = Buffer.alloc(18);
  entry.writeUInt32LE(crc, 0);
  entry.writeUInt16LE(0xffff, 16);
  const tree = Buffer.concat([Buffer.from(`${extension}\0${folder}\0${name}\0`), entry, Buffer.alloc(3)]);
  const header = Buffer.alloc(28);
  header.writeUInt32LE(0x55aa1234, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(tree.length, 8);
  return Buffer.concat([header, tree]);
}

let folder: string;
let citadel: string;
let addons: string;
let isOpen: boolean;
let context: SettingsContext;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed é mod "));
  [citadel, isOpen] = [join(folder, "citadel"), false];
  addons = join(citadel, "addons");
  await mkdir(citadel);
  await writeFile(join(citadel, "gameinfo.gi"), gameinfo);
  await writeFile(join(citadel, "pak01_dir.vpk"), SHOP.bytes);
  context = {
    installation: { citadel, steam: folder, accountId: 1 } as SettingsContext["installation"],
    backups: createBackups(join(folder, "backups")),
    processes: { isRunning: () => Promise.resolve(isOpen) },
  };
});
afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }));
const info = (): Promise<string> => readFile(join(citadel, "gameinfo.gi"), "latin1");

test("installs beside the other mods, updates in place, and removing gives every byte back", async () => {
  await mkdir(addons);
  await writeFile(join(addons, "pak22_dir.vpk"), gamePackage("models/other.vmdl_c", 1));
  await writeFile(join(addons, "pak23_dir.vpk.disabled"), "off");
  const other = await readFile(join(addons, "pak22_dir.vpk"));

  // A mod that is turned off keeps its number.
  expect(await install(context)).toEqual({ file: "pak24_dir.vpk", lineAdded: true, others: 1 });
  expect(await modStatus(context)).toEqual({ file: "pak24_dir.vpk", isLoaded: true });
  expect((await readFile(join(addons, "pak24_dir.vpk"))).equals(pack.bytes)).toBe(true);
  expect(await install(context)).toEqual({ file: "pak24_dir.vpk", lineAdded: false, others: 1 });

  const next = buildModPackage({ layout, script, version: "2.0.0" });
  await repair(context, { script, version: "2.0.0" });
  expect((await readFile(join(addons, "pak24_dir.vpk"))).equals(next.bytes)).toBe(true);

  // Another mod is there, so the line stays.
  await removeMod(context, { undoLine: true });
  expect(await readdir(addons)).toEqual(["pak22_dir.vpk", "pak23_dir.vpk.disabled"]);
  expect((await readFile(join(addons, "pak22_dir.vpk"))).equals(other)).toBe(true);
  expect(await info()).toContain("citadel/addons");
  // One that is only turned off needs the line too, as soon as its owner turns it on again.
  await rm(join(addons, "pak22_dir.vpk"));
  await removeMod(context, { undoLine: true });
  expect(await info()).toContain("citadel/addons");
  await rm(join(addons, "pak23_dir.vpk.disabled"));
  await removeMod(context, { undoLine: true });
  expect(await info()).toBe(gameinfo);
});

test("takes the number after the last mod, and stays there when more mods come", async () => {
  await mkdir(addons);
  const pak = (number: number): string => `pak${String(number).padStart(2, "0")}_dir.vpk`;
  const put = (number: number): Promise<void> =>
    writeFile(join(addons, pak(number)), gamePackage("models/other.vmdl_c", 1));
  const place = async (): Promise<string> => (await install(context)).file;
  expect(await place()).toBe("pak01_dir.vpk");
  await removeMod(context, { undoLine: true });

  for (let number = 1; number <= 45; number++) await put(number);
  // Versions up to 2.0.0 took the high numbers.
  await writeFile(join(addons, pak(99)), pack.bytes);
  expect(await place()).toBe("pak46_dir.vpk");
  expect((await readdir(addons)).length).toBe(46);
  await put(47);
  expect(await place()).toBe("pak46_dir.vpk");

  // Its manager would turn this one on over ours.
  await writeFile(join(addons, `${pak(46)}.disabled`), "off");
  expect(await place()).toBe("pak48_dir.vpk");
  await rm(join(addons, `${pak(46)}.disabled`));
  await removeMod(context, { undoLine: true });
  await put(46);

  // After the last number, the first one that is free.
  await rm(join(addons, pak(46)));
  await rm(join(addons, pak(12)));
  await put(99);
  expect(await place()).toBe("pak12_dir.vpk");
  // It writes about a hundred files, which is slow beside a game.
}, 30_000);

test("without gameinfo.gi the mod comes out, does not go in, and the file is not made", async () => {
  const { file } = await install(context);
  await rm(join(citadel, "gameinfo.gi"));
  await removeMod(context, { undoLine: true });
  expect(await readdir(addons)).toEqual([]);
  expect(await modStatus(context)).toEqual({ file: null, isLoaded: false });
  await expect(install(context)).rejects.toThrow("Deadlock was not found");
  expect(await readdir(citadel)).not.toContain("gameinfo.gi");
  expect(file).toBe("pak01_dir.vpk");
});

test("reads the files after one at the root, with its folder written as a space or as nothing", () => {
  const entry = Buffer.concat([Buffer.alloc(16), Buffer.from([0xff, 0xff])]);
  for (const root of [" ", ""]) {
    const tree = Buffer.concat([
      Buffer.from(`sqlite3\0${root}\0cache\0`),
      entry,
      Buffer.from("second\0"),
      entry,
      Buffer.from("\0\0vxml_c\0panorama/layout\0citadel_shop_mods_build\0"),
      entry,
      Buffer.alloc(3),
    ]);
    expect(readVpkTree(tree).map(({ path }) => path)).toEqual(["cache.sqlite3", "second.sqlite3", SHOP_PAGE]);
  }
});

test("a copy of ours that a mod manager turned off does not stay behind", async () => {
  await mkdir(join(addons, ".disabled"), { recursive: true });
  const off = [join(addons, "abc_pak50_dir.vpk"), join(addons, ".disabled", "pak51_dir.vpk")];
  for (const file of off) await writeFile(file, pack.bytes);
  const { file } = await install(context);
  expect((await listMods(context)).map((mod) => mod.file)).toEqual([file]);

  for (const copy of off) await writeFile(copy, pack.bytes);
  await removeMod(context, { undoLine: true });
  expect(await listMods(context)).toEqual([]);
  expect(await info()).toBe(gameinfo);
});

/** What versions up to 1.1.0 left in the file: the game does not start with it. */
const broken = gameinfo.replace("\t\t\tGame\t", "\t\t\tGame\t\t\t\tcitadel/addons\r\n$&");

test("a file that an old version broke is repaired also when the mod cannot stay, and removing undoes it", async () => {
  const rival = join(addons, "pak10_dir.vpk");
  await mkdir(addons);
  for (const reason of ["shop", "rival"]) {
    await writeFile(join(citadel, "gameinfo.gi"), broken);
    if (reason === "shop") await writeFile(join(citadel, "pak01_dir.vpk"), NEW_SHOP);
    else {
      await writeFile(join(citadel, "pak01_dir.vpk"), SHOP.bytes);
      await writeFile(rival, gamePackage(SHOP_PAGE, 2));
    }
    await expect(repair(context)).rejects.toThrow(reason === "shop" ? "changed its shop" : "pak10_dir.vpk");
    expect(await info()).toMatch(/\tMod\t+citadel [^]*\tWrite\t+citadel /);
    await rm(rival, { force: true });
    await removeMod(context, { undoLine: true });
    expect(await info()).toBe(gameinfo);
  }
});

test("removing repairs the line that has to stay for another mod", async () => {
  await mkdir(addons);
  await writeFile(join(citadel, "gameinfo.gi"), broken);
  await writeFile(join(addons, "pak10_dir.vpk"), gamePackage("models/other.vmdl_c", 1));
  await removeMod(context, { undoLine: true });
  expect((await modStatus(context)).isLoaded).toBe(true);
});

test("the line of another program is repaired, but it does not count as ours", async () => {
  await writeFile(join(citadel, "gameinfo.gi"), broken);
  expect((await install(context)).lineAdded).toBe(false);
  const repaired = await info();
  expect((await modStatus(context)).isLoaded).toBe(true);
  await removeMod(context, { undoLine: false });
  expect(await info()).toBe(repaired);
});

test("a package that joins ours with other mods is not ours to remove", async () => {
  const merged = encodeVpk([
    { path: "models/other.vmdl_c", data: Buffer.from("other") },
    ...[...files(pack)].map(([path, data]) => ({ path, data })),
  ]);
  await mkdir(addons);
  await writeFile(join(addons, "pak20_dir.vpk"), merged);
  await expect(install(context)).rejects.toThrow("pak20_dir.vpk");
  await rename(join(addons, "pak20_dir.vpk"), join(addons, "off_pak20_dir.vpk"));
  await writeFile(join(addons, "off_pak01_dir.vpk"), gamePackage("models/other.vmdl_c", 1));
  expect((await install(context)).file).toBe("pak02_dir.vpk");
  await removeMod(context, { undoLine: true });
  expect((await readFile(join(addons, "off_pak20_dir.vpk"))).equals(merged)).toBe(true);
});

test("an update of the game that removed the line gets it back", async () => {
  await install(context);
  await writeFile(join(citadel, "gameinfo.gi"), gameinfo);
  expect((await modStatus(context)).isLoaded).toBe(false);
  expect(await repair(context)).toMatchObject({ lineAdded: true });
  expect((await modStatus(context)).isLoaded).toBe(true);
});

test("a new shop from Valve takes the mod out, and never gets the old one", async () => {
  await install(context);
  await writeFile(join(citadel, "pak01_dir.vpk"), NEW_SHOP);
  await expect(repair(context)).rejects.toThrow("Update Hexed");
  expect(await readdir(addons)).toEqual([]);
  await expect(install(context)).rejects.toThrow("Update Hexed");
  expect(await readdir(addons)).toEqual([]);
});

test("a change of Valve somewhere else in the shop keeps the mod, made again from the new page", async () => {
  await install(context);
  const page = structuredClone(PAGE);
  // As in the game of 2026-12-24 (6959).
  page.children?.at(-1)?.children?.at(-1)?.children?.push(attribute("trusted", "false"));
  await writeFile(join(citadel, "pak01_dir.vpk"), shopOf(compiled(page)));
  const { lineAdded } = await repair(context);
  expect(lineAdded).toBe(false);
  const [file] = await readdir(addons);
  const [layoutFile] = [...files({ bytes: await readFile(join(addons, file ?? "")) }).values()];
  expect(layoutFile?.toString()).toContain('trusted="false"');
});

test("a page without any one of the parts that the script needs does not fit", () => {
  expect(fitsScript(LAYOUT)).toBe(true);
  for (const part of [...NEEDED.ids, ...NEEDED.classes, ...NEEDED.events])
    expect(fitsScript(LAYOUT.replace(new RegExp(`\\b${part}\\b`), "Other")), part).toBe(false);
});

test("a page that is half written stops the change, and the mod stays", async () => {
  await install(context);
  const damaged = Buffer.from(SHOP.bytes);
  damaged.writeUInt8(damaged.readUInt8(damaged.length - 1) ^ 1, damaged.length - 1);
  await writeFile(join(citadel, "pak01_dir.vpk"), damaged);
  await expect(repair(context)).rejects.toThrow("damaged");
  expect(await readdir(addons)).toHaveLength(1);
});

test("the list of what the page needs has every part that the script asks for", () => {
  const ids = [...script.matchAll(/inStore\("(\w+)"\)|fire\("\w+", "(\w+)"\)/g)].map(([, a, b]) => a ?? b);
  expect(new Set(ids)).toEqual(new Set(NEEDED.ids));
  for (const name of [...NEEDED.classes, ...NEEDED.events]) expect(script).toContain(`"${name}"`);
});

test("writes nothing with the game open, with a rival mod, or without a free place", async () => {
  isOpen = true;
  await expect(install(context)).rejects.toThrow("Deadlock is open");
  await expect(removeMod(context, { undoLine: true })).rejects.toThrow("Deadlock is open");
  isOpen = false;
  await mkdir(addons);
  await writeFile(join(addons, "pak05_dir.vpk"), gamePackage(SHOP_PAGE, 1));
  await expect(install(context)).rejects.toThrow("pak05_dir.vpk");
  await rm(join(addons, "pak05_dir.vpk"));
  for (let slot = 1; slot <= 99; slot++)
    await writeFile(join(addons, `pak${String(slot).padStart(2, "0")}_dir.vpk`), "damaged");
  await expect(install(context)).rejects.toThrow("no free place");
  expect(await info()).toBe(gameinfo);
  expect(await readdir(addons)).toHaveLength(99);
});

/** Mods of every kind that the game can see, and the ones that a mod manager keeps aside. */
async function otherMods(): Promise<void> {
  await mkdir(join(addons, ".disabled"), { recursive: true });
  await mkdir(join(addons, "profile_1"));
  await writeFile(join(addons, "pak99_dir.vpk.disabled"), gamePackage("models/a.vmdl_c", 1));
  await writeFile(join(addons, ".disabled", "pak98_dir.vpk"), gamePackage("panorama/b.vxml_c", 1));
  await writeFile(join(addons, "profile_1", "pak97_dir.vpk"), gamePackage("sounds/c.vsnd_c", 1));
  await writeFile(join(addons, "pak95_dir.vpk"), gamePackage("particles/d.vpcf_c", 1));
  await writeFile(join(addons, "pak90_dir.vpk"), "damaged");
  await writeFile(join(addons, "pak05_000.vpk"), gamePackage("models/e.vmdl_c", 1));
}

test("the list names each mod by its state and by what it changes, and keeps the number of one that is off", async () => {
  await otherMods();
  await writeFile(join(addons, "pak94_dir.vpk"), gamePackage(SHOP_PAGE, 1));
  const rows = Object.fromEntries(
    (await listMods(context)).map(({ file, state, changes }) => [file, [state, changes]]),
  );
  expect(rows).toEqual({
    "pak99_dir.vpk.disabled": ["off", ["Looks"]],
    ".disabled/pak98_dir.vpk": ["off", ["Interface"]],
    "profile_1/pak97_dir.vpk": ["off", ["Sounds"]],
    "pak95_dir.vpk": ["on", ["Effects"]],
    "pak94_dir.vpk": ["rival", ["Interface"]],
    "pak90_dir.vpk": ["on", []],
  });
  await expect(install(context)).rejects.toThrow("pak94_dir.vpk");
});

test("ours takes the lowest number that no mod keeps, and a damaged package does not stop it", async () => {
  await otherMods();
  expect(await install(context)).toEqual({ file: "pak96_dir.vpk", lineAdded: true, others: 2 });
  const files = (await listMods(context)).map(({ file }) => file);
  expect(files).not.toContain("pak05_000.vpk");
  expect((await listMods(context)).find(({ file }) => file === "pak96_dir.vpk")).toEqual({
    file: "pak96_dir.vpk",
    changes: ["Interface"],
    state: "ours",
  });
});

test("labels in any alphabet reach the script as plain ASCII, and change the package", () => {
  const labels = {
    items: { "снежный день $&": 501 },
    heroes: {},
    marks: { 13: { 501: ["S", 12, 56] } },
    words: { picked: "picked", won: "won" },
  } satisfies BrokerLabels;
  const next = buildModPackage({ layout, script, version: "1.2.3", labels });
  const code = files(next).get("panorama/scripts/hexed/match_build.vts_c")?.subarray(32).toString("latin1") ?? "";
  const line = /const LABELS = (.*);/.exec(code)?.[1] ?? "";
  expect(line).toMatch(/^[\x20-\x7e]+$/);
  expect(JSON.parse(line)).toEqual(labels);
  expect(next.bytes.equals(pack.bytes)).toBe(false);
  expect(files(pack).get("panorama/scripts/hexed/match_build.vts_c")?.toString()).toContain("const LABELS = null;");
});
