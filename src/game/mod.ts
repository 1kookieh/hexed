/** Puts our VPK in the addons folder of the game and takes it out again. It never touches the file of another mod. */
import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { type DefaultBuilds, parseDefaultBuilds } from "../core/buildCache.ts";
import type { ModRow } from "../core/contract.ts";
import {
  buildModPackage,
  changesOf,
  changesShop,
  fitsScript,
  IN_INDEX,
  isOurs,
  LAYOUT,
  type ModSource,
  readVpkTree,
  type VpkEntry,
  vpkSizes,
} from "../core/modPackage.ts";
import { layoutText } from "../core/shopLayout.ts";
import { BusyError } from "./files.ts";
import {
  addonsEnabled,
  disableAddons,
  enableAddons,
  hasGameinfo,
  repairAddons,
  type SettingsContext,
} from "./gameSettings.ts";
import { t } from "../core/text.ts";

/** The game changed the page of the shop that the mod replaces. Only a new version of the app solves it. */
export class ModOutdatedError extends Error {
  override name = "ModOutdatedError";
}

const MAX_TREE_BYTES = 64 * 1024 * 1024;
const MAX_PAGE_BYTES = 1024 * 1024;
const LAST_SLOT = 99;
const VALVE_BUILDS = "cfg/valve_builds.kv3";
const addonsFolder = ({ installation }: SettingsContext): string => join(installation.citadel, "addons");

/** Reads only the list of files: the packages of the game have several GB. */
async function readIndex(file: string): Promise<{ entries: VpkEntry[]; dataAt: number }> {
  const handle = await open(file, "r");
  try {
    const start = Buffer.alloc(12);
    await handle.read(start, 0, 12, 0);
    const { header, tree } = vpkSizes(start);
    if (tree > MAX_TREE_BYTES || tree > (await handle.stat()).size) throw new Error("The VPK package is damaged");
    const bytes = Buffer.alloc(tree);
    const { bytesRead } = await handle.read(bytes, 0, tree, header);
    return { entries: readVpkTree(bytes.subarray(0, bytesRead)), dataAt: header + tree };
  } finally {
    await handle.close();
  }
}

const entriesOf = async (file: string): Promise<VpkEntry[]> => (await readIndex(file)).entries;

interface Addons {
  /** Every package, also the ones that a mod manager keeps in its own folders. */
  mods: ModRow[];
  /** Our file, if it is there. */
  ours: string | null;
  /** Every copy of our package, also one that a mod manager turned off. */
  copies: string[];
  /** Another mod that replaces the same page of the shop. */
  rival: string | null;
}

/** The game loads only the packages right in the folder. Mod managers keep the others in folders or renamed. */
async function readAddons(context: SettingsContext): Promise<Addons> {
  const folder = addonsFolder(context);
  const names = await readdir(folder, { recursive: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const found: Addons = { mods: [], ours: null, copies: [], rival: null };
  // The numbered files beside a "_dir" one hold its data.
  for (const file of names.filter((name) => /\.vpk/i.test(name) && !/_\d{3}\.vpk/i.test(name)).sort()) {
    // A damaged package of another mod is not our business.
    const entries = await entriesOf(join(folder, file)).catch(() => []);
    const isLoaded = /^pak\d+_dir\.vpk$/i.test(file);
    let state: ModRow["state"] = isLoaded ? "on" : "off";
    if (isOurs(entries)) found.copies.push(file);
    if (isLoaded && isOurs(entries)) {
      state = "ours";
      found.ours ??= file;
    } else if (isLoaded && changesShop(entries)) {
      state = "rival";
      found.rival ??= file;
    }
    found.mods.push({ file: file.replaceAll("\\", "/"), changes: changesOf(entries), state });
  }
  return found;
}

export const listMods = async (context: SettingsContext): Promise<ModRow[]> => (await readAddons(context)).mods;

async function ensureClosed({ processes }: SettingsContext): Promise<void> {
  if (await processes.isRunning("deadlock.exe")) throw new BusyError("Deadlock is open");
}

/** Reads one file from Deadlock's pak01_dir.vpk and verifies its CRC. */
async function readGameFile(citadel: string, vpkPath: string, damaged: string): Promise<Buffer | null> {
  const index = join(citadel, "pak01_dir.vpk");
  const { entries, dataAt } = await readIndex(index);
  const entry = entries.find(({ path }) => path === vpkPath);
  if (!entry || entry.length > MAX_PAGE_BYTES) return null;
  const isInside = entry.archive === IN_INDEX;
  const file = isInside ? index : index.replace(/dir\.vpk$/, `${String(entry.archive).padStart(3, "0")}.vpk`);
  let bytes: Buffer;
  const handle = await open(file, "r");
  try {
    const rest = Buffer.alloc(entry.length);
    await handle.read(rest, 0, entry.length, entry.offset + (isInside ? dataAt : 0));
    bytes = Buffer.concat([entry.preload, rest]);
  } finally {
    await handle.close();
  }
  // Also in the middle of an update by Steam. The mod stays, and this runs again later.
  if (crc32(bytes) !== entry.crc) throw new Error(damaged);
  return bytes;
}

/** Valve's built-in default build IDs per hero, or empty when the package cannot be read. */
export async function readDefaultBuilds(citadel: string): Promise<DefaultBuilds> {
  try {
    const bytes = await readGameFile(citadel, VALVE_BUILDS, "The default builds of the game are damaged");
    return bytes ? parseDefaultBuilds(bytes.toString("utf8")) : new Map();
  } catch {
    return new Map();
  }
}

/** The page of the shop from the game, or null when the script does not fit it. */
async function shopPage({ installation }: SettingsContext): Promise<string | null> {
  const bytes = await readGameFile(installation.citadel, LAYOUT, "The shop page of the game is damaged");
  if (!bytes) return null;
  try {
    const layout = layoutText(bytes);
    return fitsScript(layout) ? layout : null;
  } catch {
    return null; // Something in the page that this version cannot write again.
  }
}

const numberOf = (file: string): number => Number(/pak(\d+)(?:_dir)?\.vpk/i.exec(file)?.[1] ?? 0);

/**
 * The number after the last mod that the game loads, or the first free one when that was pak99. A mod that is turned
 * off keeps its number: its manager can turn it on again. Ours stays while its number
 * is not higher than that and nobody else has it, so more mods after it change nothing.
 */
function placeFor({ mods, ours, copies }: Addons): string {
  const mine = new Set(copies.map((file) => file.replaceAll("\\", "/")));
  const others = mods.filter(({ file }) => !mine.has(file));
  const taken = new Set(others.map(({ file }) => numberOf(file)));
  const loaded = others.filter(({ state }) => state !== "off").map(({ file }) => numberOf(file));
  let slot = Math.max(0, ...loaded) + 1;
  while (taken.has(slot)) slot++;
  if (ours && numberOf(ours) <= slot && !taken.has(numberOf(ours))) return ours;
  if (slot > LAST_SLOT) for (slot = 1; taken.has(slot);) slot++;
  if (slot > LAST_SLOT)
    throw new Error(t("There is no free place for the mod: pak01 to pak99 are all in use by other mods."));
  return `pak${String(slot).padStart(2, "0")}_dir.vpk`;
}

async function writePackage(context: SettingsContext, name: string, bytes: Buffer): Promise<void> {
  const folder = addonsFolder(context);
  await mkdir(folder, { recursive: true });
  const [file, temp] = [join(folder, name), join(folder, `.${randomUUID()}.hexed`)];
  try {
    const handle = await open(temp, "wx");
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (!(await readFile(temp)).equals(bytes)) throw new Error("The mod on disk is different from what was written");
    await ensureClosed(context);
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function removePackages(context: SettingsContext, keep?: string): Promise<void> {
  for (const file of (await readAddons(context)).copies) {
    if (file === keep) continue;
    await ensureClosed(context);
    await rm(join(addonsFolder(context), file));
  }
}

export interface ModStatus {
  /** Our file in the addons folder. */
  file: string | null;
  /** gameinfo.gi tells the game to load the addons folder. */
  isLoaded: boolean;
}

export async function modStatus(context: SettingsContext): Promise<ModStatus> {
  const { ours } = await readAddons(context);
  return { file: ours, isLoaded: await addonsEnabled(context) };
}

/** Installs or updates. "lineAdded" tells that the line in gameinfo.gi came from here, so that removing can undo it. */
export async function installMod(
  context: SettingsContext,
  source: ModSource,
): Promise<{ file: string; lineAdded: boolean; others: number }> {
  await ensureClosed(context);
  if (!hasGameinfo(context)) throw new Error(t("Deadlock was not found. Choose its folder."));
  // First of all: whatever stops the mod below, the game has to start.
  await repairAddons(context);
  const layout = await shopPage(context);
  if (layout === null)
    throw new ModOutdatedError(
      t(
        "Deadlock changed its shop, and this version of the mod does not fit it. Update Hexed. Until then, Copy to game does the same by hand.",
      ),
    );
  const addons = await readAddons(context);
  const { mods, ours, rival } = addons;
  if (rival)
    throw new Error(
      t(
        "Another mod ({rival}) already changes the builds page of the shop. Turn that one off first: the game can only use one.",
        { rival },
      ),
    );
  const pack = buildModPackage({ ...source, layout });
  const file = placeFor(addons);
  const isCurrent = ours === file && (await readFile(join(addonsFolder(context), ours))).equals(pack.bytes);
  if (!isCurrent) await writePackage(context, file, pack.bytes);
  // A mod manager could turn an old copy on again beside this one.
  await removePackages(context, file);
  return { file, lineAdded: await enableAddons(context), others: mods.filter(({ state }) => state === "on").length };
}

/** After an update of the game: puts the line back, or takes the mod out when the shop is a new one. */
export async function repairMod(context: SettingsContext, source: ModSource): Promise<{ lineAdded: boolean }> {
  try {
    return await installMod(context, source);
  } catch (error) {
    if (error instanceof ModOutdatedError) await removePackages(context);
    throw error;
  }
}

export async function removeMod(context: SettingsContext, { undoLine }: { undoLine: boolean }): Promise<void> {
  await ensureClosed(context);
  const isThere = hasGameinfo(context);
  // The line can stay for another mod, and the game has to start with it.
  if (isThere) await repairAddons(context);
  await removePackages(context);
  // Another mod may need the line by now.
  const others = (await readAddons(context)).mods.length > 0;
  if (isThere && undoLine && !others) await disableAddons(context);
}
