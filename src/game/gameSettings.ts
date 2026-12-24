/** Launch options and gameinfo.gi: reads, and changes them with a backup and the program that owns the file closed. */
import { execFile, spawn } from "node:child_process";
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
} from "../core/gameConfig.ts";
import { type Backups, replaceFile, restoreBackup } from "./files.ts";
import { APP_ID, type Installation, launchOptionsFile, type Processes } from "./steam.ts";

export interface SettingsContext {
  installation: Installation;
  backups: Backups;
  processes: Processes;
}

const gameinfoFile = ({ citadel }: Installation): string => join(citadel, "gameinfo.gi");
/** One character per byte: whatever is in the file comes back identical. */
const RAW = "latin1";

async function edit(
  context: SettingsContext,
  file: string,
  kind: string,
  programs: readonly ("deadlock.exe" | "steam.exe")[],
  change: (text: string) => string,
): Promise<boolean> {
  const expected = await readFile(file);
  const next = Buffer.from(change(expected.toString(RAW)), RAW);
  if (next.equals(expected)) return false;
  await replaceFile({
    file,
    expected,
    next,
    backups: context.backups,
    kind,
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

export async function condebugEnabled({ installation }: SettingsContext): Promise<boolean> {
  return hasCondebug(launchOptions(await readFile(launchOptionsFile(installation), RAW), APP_ID));
}

/** Requires Steam closed: Steam writes this file again when it exits. */
export function enableCondebug(context: SettingsContext): Promise<boolean> {
  const { installation } = context;
  const kind = `launch-${installation.accountId}`;
  const change = (text: string): string => addCondebug(text, APP_ID);
  return edit(context, launchOptionsFile(installation), kind, ["deadlock.exe", "steam.exe"], change);
}

export async function addonsEnabled({ installation }: SettingsContext): Promise<boolean> {
  return hasAddons(await readFile(gameinfoFile(installation), RAW));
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

export function restoreSettings(context: SettingsContext, kind: string, id: string): Promise<void> {
  const { installation, backups, processes } = context;
  const isLaunch = kind === `launch-${installation.accountId}`;
  if (!isLaunch && kind !== "gameinfo") throw new Error("Unknown backup");
  return restoreBackup({
    file: isLaunch ? launchOptionsFile(installation) : gameinfoFile(installation),
    id,
    backups,
    kind,
    blockedBy: () => openProgram(processes, isLaunch ? ["deadlock.exe", "steam.exe"] : ["deadlock.exe"]),
  });
}

/** Asks Steam to close with its own command and waits for it. */
export async function closeSteam({ installation, processes }: SettingsContext, timeoutMs = 60_000): Promise<boolean> {
  if (!(await processes.isRunning("steam.exe"))) return true;
  await promisify(execFile)(join(installation.steam, "steam.exe"), ["-shutdown"], { windowsHide: true });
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
  const child = spawn(join(installation.steam, "steam.exe"), [], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined); // The user can open Steam by hand; the setup screen says so.
  child.unref();
}
