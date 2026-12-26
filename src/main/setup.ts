/** "Set up everything": steps that can be repeated, each with its own result. */
import { SETUP_STEPS, type SetupStep, type SetupStepId } from "../core/contract.ts";
import type { Backups } from "../game/files.ts";
import { closeSteam, enableCondebug, openSteam, type SettingsContext } from "../game/gameSettings.ts";
import type { Installation, Processes } from "../game/steam.ts";
import type { Orchestrator } from "./orchestrator.ts";
import type { SettingsStore } from "./store.ts";
import { t } from "../core/text.ts";

export interface SetupDeps {
  orchestrator: Orchestrator;
  settings: SettingsStore;
  processes: Processes;
  backups: Backups;
  locate(accountId: number | null): Promise<Installation>;
  /** Returns what it did, in words. */
  installMod(context: SettingsContext): Promise<string>;
  setStartup(on: boolean): void;
}

/** Runs the steps that the player chose. The account always comes first: the others depend on it. */
export async function runSetup(deps: SetupDeps, chosen: readonly SetupStepId[]): Promise<void> {
  const { orchestrator, settings, processes } = deps;
  if (orchestrator.state.setup.running) throw new Error(t("The setup is already running."));
  const runs = (id: SetupStepId): boolean => chosen.includes(id) || id === "account";
  const before = settings.value.setupSteps;
  const steps = SETUP_STEPS.map((id): SetupStep => {
    const old = before.find((step) => step.id === id);
    return runs(id) || !old ? { id, state: "pending", text: "" } : old;
  });
  const show = (running: boolean): void =>
    orchestrator.setSetup({ running, steps: steps.map((step) => ({ ...step })) });
  const step = async (id: SetupStepId, work: () => Promise<string>): Promise<void> => {
    const entry = steps.find((other) => other.id === id);
    if (!entry || !runs(id)) return;
    entry.state = "running";
    show(true);
    try {
      entry.text = await work();
      entry.state = "done";
    } catch (error) {
      entry.text = error instanceof Error ? error.message : String(error);
      entry.state = "failed";
    }
    show(true);
  };

  try {
    let context: SettingsContext | undefined;
    await step("account", async () => {
      const chosen = settings.value.accountId;
      const installation = await deps.locate(chosen);
      if (installation.accounts.length > 1 && !chosen) {
        throw new Error(t("There is more than one Steam account here. Choose the one that plays Deadlock."));
      }
      await settings.update({ accountId: installation.accountId });
      orchestrator.settingsChanged();
      context = { installation, backups: deps.backups, processes };
      const name = installation.names[installation.accountId];
      return name ? t("Deadlock found, playing as {name}.", { name }) : t("Deadlock found.");
    });
    if (!context) return;
    const found = context;
    const gameClosed = async (): Promise<void> => {
      if (await processes.isRunning("deadlock.exe")) throw new Error(t("Close Deadlock, then try this step again."));
    };
    // One turn for everything that changes Steam or game files: no other write gets in between.
    await orchestrator.exclusive(async () => {
      await step("log", async () => {
        await gameClosed(); // Closing Steam would also close the game.
        const steamWasOpen = await processes.isRunning("steam.exe");
        try {
          if (!(await closeSteam(found))) throw new Error(t("Steam did not close. Close it yourself, then try again."));
          if (!(await enableCondebug(found))) return t("The game log was already on.");
          const { accountId } = found.installation;
          await settings.update({ condebugAdded: [...new Set([...settings.value.condebugAdded, accountId])] });
          return t("The game log is on. Steam was restarted.");
        } finally {
          if (steamWasOpen) openSteam(found);
        }
      });
      await step("mod", async () => {
        await gameClosed();
        const text = await deps.installMod(found);
        await settings.update({ modWanted: true });
        return text;
      });
    });
    // The bases need neither the log nor the mod, so they go in even if a step above failed.
    await step("builds", async () => {
      await orchestrator.enableInstall();
      return t("Hexed updates the builds in My Builds while Deadlock is closed.");
    });
    await step("startup", async () => {
      deps.setStartup(true);
      await settings.update({ startWithWindows: true });
      return t("Hexed starts with Windows, in the tray.");
    });
  } finally {
    await settings.update({
      // The name of the player is in the text of a success, and stays on the screen only.
      setupSteps: steps.map((step) => (step.id === "account" && step.state === "done" ? { ...step, text: "" } : step)),
    });
    show(false);
  }
}
