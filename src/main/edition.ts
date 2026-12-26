/** How this copy came to the computer: from the installer, as a file of its own, or from the Microsoft Store. */
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { app, shell } from "electron";
import type { Edition } from "../core/contract.ts";
import { t } from "../core/text.ts";
import { isPackage, openFromDesktop, registry } from "../game/steam.ts";

/** Where the installer writes its folder. The number comes from the "appId" of electron-builder.yml, by its rule. */
const INSTALLED_KEY = "HKCU\\Software\\d4544c53-779e-560d-8890-5f4db09a0ecf";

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

/** The copy of the installer is here too. Both would write the same files of the game. */
export async function hasOtherCopy(): Promise<boolean> {
  if (!isPackage()) return false;
  const folder = await registry(INSTALLED_KEY, "InstallLocation");
  return folder !== null && existsSync(join(folder, "Hexed.exe"));
}
