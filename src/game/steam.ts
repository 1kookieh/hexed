/** Finds Steam, the game and the local account, and tells which programs are running. */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { findVdf, parseVdf } from "../core/vdf.ts";
import { t } from "../core/text.ts";

export const APP_ID = "1422450";
const STEAM_ID_BASE = 76561197960265728n;
/** By the whole path: a program with the same name next to the app, or in the folder it started from, never runs. */
export const windowsTool = (name: "reg.exe" | "tasklist.exe"): string =>
  join(process.env.SystemRoot ?? "C:\\Windows", "System32", name);
const run = promisify(execFile);

/** The copy of the Microsoft Store. Windows keeps a private copy of what it writes to AppData and to the registry. */
export const isPackage = (): boolean => "windowsStore" in process && process.windowsStore === true;

/**
 * Opens a program or an address from the desktop, and not from this app. What a package starts would share its private
 * registry and AppData, and Steam would write its accounts there.
 */
export function openFromDesktop(target: string): void {
  const explorer = join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
  const child = spawn(explorer, [target], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

export interface Installation {
  /** Folder of Steam. */
  steam: string;
  /** Folder "game/citadel" of Deadlock. */
  citadel: string;
  accountId: number;
  /** Every account that has used Steam here, most recent first. */
  accounts: number[];
  /** Name shown by Steam for each account. */
  names: Record<number, string>;
}

export const buildCacheFile = ({ steam, accountId }: Installation): string =>
  join(steam, "userdata", String(accountId), APP_ID, "remote", "cfg", "cached_hero_builds.kv3");
export const launchOptionsFile = ({ steam, accountId }: Installation): string =>
  join(steam, "userdata", String(accountId), "config", "localconfig.vdf");
export const consoleLogFile = ({ citadel }: Installation): string => join(citadel, "console.log");

export async function registry(key: string, name: string): Promise<string | null> {
  try {
    const { stdout } = await run(windowsTool("reg.exe"), ["query", key, "/v", name], { windowsHide: true });
    return /REG_\w+\s+(.+?)\s*$/m.exec(stdout)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function readVdf(file: string): Promise<ReturnType<typeof parseVdf>> {
  try {
    return parseVdf(await readFile(file, "utf8"));
  } catch {
    return [];
  }
}

const loginsFile = (steam: string): string => join(steam, "config", "loginusers.vdf");
/** A number that changes when somebody signs in to Steam, or null when it is not known. */
export const loginStamp = (steam: string): Promise<number | null> =>
  stat(loginsFile(steam)).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );

/** Accounts of loginusers.vdf, most recent first. */
async function loginAccounts(steam: string): Promise<{ id: number; name: string }[]> {
  const users = findVdf(await readVdf(loginsFile(steam)), "users")?.children ?? [];
  return users
    .filter(({ key }) => /^\d{17}$/.test(key))
    .map((user) => ({
      id: Number(BigInt(user.key) - STEAM_ID_BASE),
      name: findVdf(user.children ?? [], "PersonaName")?.value ?? "Unnamed account",
      recent: findVdf(user.children ?? [], "MostRecent")?.value === "1",
      at: Number(findVdf(user.children ?? [], "Timestamp")?.value ?? 0),
    }))
    .sort((a, b) => Number(b.recent) - Number(a.recent) || b.at - a.at || a.id - b.id)
    .map(({ id, name }) => ({ id, name }));
}

/** Where Steam is: the registry first, and then the usual folder. */
async function findSteam(): Promise<string | null> {
  const usual = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Steam");
  const places = [
    await registry("HKCU\\Software\\Valve\\Steam", "SteamPath"),
    await registry("HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam", "InstallPath"),
    usual,
  ];
  return places.find((place) => place && existsSync(join(place, "steamapps"))) ?? places.find(Boolean) ?? null;
}

/** Library folders under their usual names, for a list of libraries that is missing or old. */
const usualLibraries = (): string[] =>
  [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].flatMap((drive) =>
    ["SteamLibrary", "Steam", "Games\\SteamLibrary", "Games\\Steam"].map((name) => `${drive}:\\${name}`),
  );

async function findGame(steam: string, more: () => string[]): Promise<string | null> {
  const folders = findVdf(await readVdf(join(steam, "steamapps", "libraryfolders.vdf")), "libraryfolders");
  const libraries = (folders?.children ?? []).flatMap((entry) => findVdf(entry.children ?? [], "path")?.value ?? []);
  let leftover: string | null = null;
  for (const library of [steam, ...libraries, ...more()]) {
    const manifest = await readVdf(join(library, "steamapps", `appmanifest_${APP_ID}.acf`));
    const named = findVdf(manifest, "AppState", "installdir")?.value ?? "Deadlock";
    // Only the name of a folder: a path would leave the library.
    const folder = /^[^\\/:]+$/.test(named) && !/^\.+$/.test(named) ? named : "Deadlock";
    const citadel = join(library, "steamapps", "common", folder, "game", "citadel");
    if (!existsSync(citadel)) continue;
    if (manifest.length > 0) return resolve(citadel);
    leftover ??= resolve(citadel); // Moving the game to another library can leave a folder behind.
  }
  return leftover;
}

/**
 * The folder "game/citadel" for a folder that the player pointed at: the one of the game, any folder inside it, or
 * the Steam library that holds it. Null when Deadlock is not there.
 */
export function findCitadel(folder: string): string | null {
  const isCitadel = (path: string): boolean =>
    /^citadel$/i.test(basename(path)) && ["gameinfo.gi", "pak01_dir.vpk"].every((file) => existsSync(join(path, file)));
  const below = ["steamapps/common/Deadlock", "common/Deadlock", "Deadlock"].map((path) => join(folder, path));
  const above = [folder];
  for (let path = folder; above.length < 6 && dirname(path) !== path; path = dirname(path)) above.push(dirname(path));
  for (const start of [...above, ...below]) {
    const found = [start, join(start, "citadel"), join(start, "game", "citadel")].find(isCitadel);
    if (found) return resolve(found);
  }
  return null;
}

export interface LocateOptions {
  /** Steam folder to use instead of the installed one: tests and the sample-data mode. */
  steamRoot?: string;
  /** Folder "game/citadel" to use instead of the one in the Steam libraries. */
  gameDir?: string;
  /** Goes on without the game: the builds and the launch options are in Steam, and outlive it. */
  withoutGame?: boolean;
}

/** Steam, the game and the account that is signed in. With Steam closed, it is the last one that was. */
export async function locate(options: LocateOptions = {}): Promise<Installation> {
  const steam = options.steamRoot ?? (await findSteam());
  if (!steam || !existsSync(steam)) throw new Error(t("Steam was not found. Install Steam and sign in once."));
  if (options.gameDir && !existsSync(options.gameDir) && !options.withoutGame)
    throw new Error(t("Deadlock is not in the chosen folder anymore. Choose the game folder again."));
  const citadel =
    options.gameDir ??
    (await findGame(steam, options.steamRoot ? () => [] : usualLibraries)) ??
    (options.withoutGame ? join(steam, "steamapps", "common", "Deadlock", "game", "citadel") : null);
  if (!citadel) throw new Error(t("Deadlock was not found in any Steam library. Choose the game folder."));
  const logins = await loginAccounts(steam);
  const accounts = logins.map(({ id }) => id);
  const names = Object.fromEntries(logins.map(({ id, name }) => [id, name]));
  const active = options.steamRoot
    ? 0
    : Number(await registry("HKCU\\Software\\Valve\\Steam\\ActiveProcess", "ActiveUser"));
  const wanted = accounts.includes(active) ? active : accounts[0];
  if (!wanted) throw new Error(t("No Steam account was found. Sign in to Steam once."));
  return { steam: resolve(steam), citadel, accountId: wanted, accounts, names };
}

export interface Processes {
  isRunning(name: "deadlock.exe" | "steam.exe"): Promise<boolean>;
  /** Another way to run "steam.exe -shutdown", for a copy that may not start Steam itself. */
  shutSteam?(program: string): void;
}

/** Answers from the Windows process list. A failure counts as "running", which blocks writes. */
export const windowsProcesses: Processes = {
  async isRunning(name) {
    try {
      const { stdout } = await run(windowsTool("tasklist.exe"), ["/FI", `IMAGENAME eq ${name}`, "/FO", "CSV", "/NH"], {
        windowsHide: true,
      });
      return stdout.toLowerCase().includes(`"${name}"`);
    } catch {
      return true;
    }
  },
};
