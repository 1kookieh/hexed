/** How this copy came to the computer: from the installer, as a file of its own, or from the Microsoft Store. */
import { existsSync, unlinkSync } from "node:fs";
import { basename, dirname, join, parse } from "node:path";
import { app, shell, type ShortcutDetails } from "electron";
import type { Edition } from "../core/contract.ts";
import { t } from "../core/text.ts";
import { isPackage, openFromDesktop, registry } from "../game/steam.ts";

/** Where the installer writes its folder. The number comes from the "appId" of electron-builder.yml, by its rule. */
const INSTALLED_KEY = "HKCU\\Software\\d4544c53-779e-560d-8890-5f4db09a0ecf";

/** The "appId" of electron-builder.yml. The shortcuts of the installer have it too. */
export const WINDOWS_ID = "io.github.1kookieh.hexed";

/** The file of the portable version. It unpacks itself into a folder that goes away when it closes. */
export const portableFile = process.env.PORTABLE_EXECUTABLE_FILE ?? null;

/** The uninstaller sits next to the program only when the installer put it there. */
export const uninstaller = (): string => join(dirname(app.getPath("exe")), `Uninstall ${app.getName()}.exe`);
export const isInstalled = (): boolean => existsSync(uninstaller());

export const editionOf = (): Edition => (isPackage() ? "store" : isInstalled() ? "setup" : "portable");

/**
 * The folder that Windows keeps for a package, from the folder of its program:
 * "WindowsApps\Name_1.2.3.0_x64__publisher\app\Hexed.exe" has its data in "Packages\Name_publisher". What a package
 * writes to AppData lands there anyway, but other programs, such as Explorer, would not find it.
 */
export function packageData(program: string, localAppData: string): string {
  const [name, , , , publisher] = basename(dirname(dirname(program))).split("_");
  if (!name || !publisher) throw new Error("This package is not in the folder of the Microsoft Store apps");
  return join(localAppData, "Packages", `${name}_${publisher}`, "LocalCache", "Roaming");
}

/** Explorer takes no arguments for a program, so they go in a shortcut. */
export function shutSteam(program: string, dataDir: string): void {
  const file = join(dataDir, "close-steam.lnk");
  if (!shell.writeShortcutLink(file, { target: program, args: "-shutdown" }))
    throw new Error(t("Steam did not close. Close it yourself, then try again."));
  openFromDesktop(file);
}

/** The program that the installer put on this computer, or null. */
async function installedProgram(): Promise<string | null> {
  if (isInstalled()) return app.getPath("exe");
  const folder = await registry(INSTALLED_KEY, "InstallLocation");
  const file = folder && join(folder, "Hexed.exe");
  return file && existsSync(file) ? file : null;
}

/** The copy of the installer is here too. Both would write the same files of the game. */
export const hasOtherCopy = async (): Promise<boolean> => isPackage() && (await installedProgram()) !== null;

/** Our shortcut leads to a program that is gone, or that goes away when it closes ("unpacked"). */
export function isDeadShortcut(
  { target, appUserModelId }: Pick<ShortcutDetails, "target" | "appUserModelId">,
  unpacked: string | null,
  exists: (file: string) => boolean = existsSync,
): boolean {
  if (appUserModelId !== WINDOWS_ID) return false;
  if (target.toLowerCase() === unpacked?.toLowerCase()) return true;
  // A drive that is not connected comes back.
  return !exists(target) && exists(parse(target).root);
}

/**
 * Up to 2.0.3, a notification of the portable version left a shortcut to its temporary folder in the Start menu, also
 * in the place of the one of the installer. It leads to the installed program again, or goes away without one.
 */
export async function repairShortcut(file: string, installed = installedProgram): Promise<void> {
  if (!existsSync(file)) return;
  if (!isDeadShortcut(shell.readShortcutLink(file), portableFile && process.execPath)) return;
  const target = await installed();
  if (!target) unlinkSync(file);
  else if (!shell.writeShortcutLink(file, "update", { target, cwd: dirname(target) }))
    throw new Error("The shortcut in the Start menu could not be written");
}
