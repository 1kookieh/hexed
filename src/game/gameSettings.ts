/** Launch options and gameinfo.gi: reads, and changes them with a backup and the program that owns the file closed. */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import {
  addAddons,
  addCondebug,
  hasAddons,
  hasCondebug,
  launchOptions,
  namesAddons,
  removeAddons,
  removeCondebug,
  setLaunchOptions,
} from "../core/gameConfig.ts";
import { z } from "zod";
import { type Backups, replaceFile, restoreBackup } from "./files.ts";
import { APP_ID, type Installation, isPackage, launchOptionsFile, openFromDesktop, type Processes } from "./steam.ts";

export interface SettingsContext {
  installation: Installation;
  backups: Backups;
  processes: Processes;
}

const gameinfoFile = ({ citadel }: Installation): string => join(citadel, "gameinfo.gi");
/** Steam takes the file away with the game, and leaves the folder when a mod is in it. */
export const hasGameinfo = ({ installation }: SettingsContext): boolean => existsSync(gameinfoFile(installation));
/** One character per byte: whatever is in the file comes back identical. */
const RAW = "latin1";

async function edit(
  context: SettingsContext,
  file: string,
  kind: string,
  programs: readonly ("deadlock.exe" | "steam.exe")[],
  change: (text: string) => string,
  /** What undoing needs. Without it, the copy is the whole file. */
  saved?: (text: string) => Buffer,
): Promise<boolean> {
  const expected = await readFile(file);
  const text = expected.toString(RAW);
  const next = Buffer.from(change(text), RAW);
  if (next.equals(expected)) return false;
  await replaceFile({
    file,
    expected,
    next,
    backups: context.backups,
    kind,
    ...(saved ? { saved: saved(text) } : {}),
    blockedBy: () => openProgram(context.processes, programs),
  });
  return true;
}

async function openProgram(
  processes: Processes,
  programs: readonly ("deadlock.exe" | "steam.exe")[],
): Promise<string | null> {
  for (const program of programs) {
    if (await processes.isRunning(program)) return program === "deadlock.exe" ? "Deadlock" : "Steam";
  }
  return null;
}

const launchKind = (accountId: number): string => `launch-${accountId}`;
/** The file of Steam also has friends and other games, so the copy only has the launch options of Deadlock. */
const launchCopySchema = z.strictObject({ launchOptions: z.string().nullable() });
const launchCopy = (text: string): Buffer =>
  Buffer.from(JSON.stringify({ launchOptions: launchOptions(text, APP_ID) }), RAW);
const readLaunchCopy = (data: Buffer): string | null =>
  launchCopySchema.parse(JSON.parse(data.toString(RAW))).launchOptions;

/** Requires Steam closed: Steam writes this file again when it exits. */
function editLaunch(context: SettingsContext, change: (text: string) => string): Promise<boolean> {
  const { installation } = context;
  const kind = launchKind(installation.accountId);
  return edit(context, launchOptionsFile(installation), kind, ["deadlock.exe", "steam.exe"], change, launchCopy);
}
/** Null when it cannot be told: this account has never started Deadlock. */
export const hasLog = (installation: Installation): Promise<boolean | null> =>
  readFile(launchOptionsFile(installation), RAW).then(
    (text) => hasCondebug(launchOptions(text, APP_ID) ?? ""),
    () => null,
  );
export const enableCondebug = (context: SettingsContext): Promise<boolean> =>
  editLaunch(context, (text) => addCondebug(text, APP_ID));
/** Call it only when enableCondebug returned true before: the player may have written the option. */
export const disableCondebug = (context: SettingsContext): Promise<boolean> =>
  editLaunch(context, (text) => removeCondebug(text, APP_ID));

/**
 * Versions up to 1.5.0 kept the whole file of Steam. Leaves only the launch options in those copies, and returns the
 * accounts where a copy shows that Hexed added -condebug: it was made right before.
 */
export async function shrinkLaunchCopies(backups: Backups): Promise<number[]> {
  const accounts = new Set<number>();
  for (const { kind } of await backups.list()) {
    const account = Number(/^launch-(\d+)$/.exec(kind)?.[1]);
    if (!account || accounts.has(account)) continue;
    await backups.shrink(kind, (data) => (data[0] === 0x7b ? data : launchCopy(data.toString(RAW))));
    const [newest] = await backups.list(kind);
    if (newest && !hasCondebug(readLaunchCopy(await backups.read(newest.id)) ?? "")) accounts.add(account);
  }
  return [...accounts];
}

export async function addonsEnabled(context: SettingsContext): Promise<boolean> {
  return hasGameinfo(context) && hasAddons(await readFile(gameinfoFile(context.installation), RAW));
}

/** Makes a file that already names the addons folder one that the game starts with. It does not add that line. */
export async function repairAddons(context: SettingsContext): Promise<void> {
  const change = (text: string): string => (namesAddons(text) ? addAddons(text) : text);
  await edit(context, gameinfoFile(context.installation), "gameinfo", ["deadlock.exe"], change);
}

/** Returns true when the addons line was added now, so that the removal knows it can undo it. */
export async function enableAddons(context: SettingsContext): Promise<boolean> {
  await repairAddons(context);
  return edit(context, gameinfoFile(context.installation), "gameinfo", ["deadlock.exe"], addAddons);
}

/** Call it only when enableAddons returned true before: the line may belong to another mod manager. */
export function disableAddons(context: SettingsContext): Promise<boolean> {
  return edit(context, gameinfoFile(context.installation), "gameinfo", ["deadlock.exe"], removeAddons);
}

export async function restoreSettings(context: SettingsContext, kind: string, id: string): Promise<void> {
  const { installation, backups, processes } = context;
  if (kind === launchKind(installation.accountId)) {
    const [copy] = (await backups.list(kind)).filter((backup) => backup.id === id);
    if (!copy) throw new Error("Unknown backup");
    const options = readLaunchCopy(await backups.read(id));
    await editLaunch(context, (text) => setLaunchOptions(text, APP_ID, options));
    return;
  }
  if (kind !== "gameinfo") throw new Error("Unknown backup");
  await restoreBackup({
    file: gameinfoFile(installation),
    id,
    backups,
    kind,
    blockedBy: () => openProgram(processes, ["deadlock.exe"]),
  });
}

/** Asks Steam to close with its own command and waits for it. */
export async function closeSteam({ installation, processes }: SettingsContext, timeoutMs = 60_000): Promise<boolean> {
  if (!(await processes.isRunning("steam.exe"))) return true;
  const program = join(installation.steam, "steam.exe");
  if (processes.shutSteam) processes.shutSteam(program);
  else await promisify(execFile)(program, ["-shutdown"], { windowsHide: true });
  for (let waited = 0; waited < timeoutMs; waited += 1000) {
    if (!(await processes.isRunning("steam.exe"))) {
      await wait(2000); // Steam still writes its settings right after the process leaves the list.
      return true;
    }
    await wait(1000);
  }
  return false;
}

export function openSteam({ installation }: SettingsContext): void {
  const program = join(installation.steam, "steam.exe");
  if (isPackage()) return openFromDesktop(program);
  const child = spawn(program, [], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined); // The user can open Steam by hand; the setup screen says so.
  child.unref();
}
