/** Takes out of Steam and of the game what Hexed put there, and nothing else. It can be repeated until it all worked. */
import type { InstallResult } from "../game/baseInstaller.ts";
import { removeBuilds } from "../game/baseInstaller.ts";
import type { Backups } from "../game/files.ts";
import { closeSteam, disableCondebug, openSteam, type SettingsContext } from "../game/gameSettings.ts";
import { modStatus, removeMod } from "../game/mod.ts";
import { buildCacheFile, type Installation, type Processes } from "../game/steam.ts";
import type { ModPackage } from "../core/modPackage.ts";
import { t } from "../core/text.ts";
import type { Settings, SettingsStore } from "./store.ts";

export interface UndoDeps {
  installation: Installation;
  settings: SettingsStore;
  backups: Backups;
  processes: Processes;
  mod: ModPackage;
  setStartup(on: boolean): void;
}

/** Hexed still has something in Steam or in the game, or still wants to put it there. */
export const hasChanges = ({ autoInstall, installedCount, modWanted, addonsLineAdded, condebugAdded }: Settings) =>
  autoInstall || installedCount > 0 || modWanted || addonsLineAdded || condebugAdded.length > 0;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Returns what did not work, in words. The settings keep only what is still there, for the next try. */
export async function undoAll(deps: UndoDeps): Promise<string[]> {
  const { installation, settings, backups, processes } = deps;
  if (await processes.isRunning("deadlock.exe")) return [t("Close Deadlock first")];
  const problems: string[] = [];
  const step = async (name: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      problems.push(`${name}: ${messageOf(error)}`);
    }
  };
  const context: SettingsContext = { installation, backups, processes };

  deps.setStartup(false);
  await settings.update({ startWithWindows: false, autoInstall: false, setupSteps: [] });
  await step(t("Builds"), async () => {
    // The player may have chosen another account since.
    for (const accountId of new Set([installation.accountId, ...installation.accounts])) {
      const file = buildCacheFile({ ...installation, accountId });
      const { status }: InstallResult = await removeBuilds({ file, accountId, backups, processes });
      if (status === "deferred") throw new Error(t("Close Deadlock first"));
    }
    await settings.update({ installedCount: 0, installedAt: null, cloudStrikes: 0 });
  });
  await step(t("Shop mod"), async () => {
    const { modWanted, addonsLineAdded } = settings.value;
    // Without anything of ours, the line of another mod is not ours to look at.
    if (modWanted || addonsLineAdded || (await modStatus(context, deps.mod)).file)
      await removeMod(context, { undoLine: addonsLineAdded });
    await settings.update({ modWanted: false, addonsLineAdded: false });
  });
  await step(t("Steam launch options"), async () => {
    if (settings.value.condebugAdded.length === 0) return;
    const wasOpen = await processes.isRunning("steam.exe");
    try {
      if (!(await closeSteam(context))) throw new Error(t("Steam did not close. Close it yourself, then try again."));
      for (const accountId of settings.value.condebugAdded) {
        await disableCondebug({ ...context, installation: { ...installation, accountId } }).catch((error: unknown) => {
          // Steam forgot this account, and its options with it.
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        });
        await settings.update({ condebugAdded: settings.value.condebugAdded.filter((id) => id !== accountId) });
      }
    } finally {
      if (wasOpen) openSteam(context);
    }
  });
  return problems;
}
