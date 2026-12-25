/**
 * What the uninstaller asks, before it deletes the program: "Hexed.exe --uninstall". An update also runs the
 * uninstaller, and it never comes here (resources/installer.nsh).
 */
import { t } from "../core/text.ts";

export interface UninstallDeps {
  hasChanges: boolean;
  dataDir: string;
  /** Shows a question with two answers. True for the first one. */
  ask(question: { message: string; detail: string; yes: string; no: string }): Promise<boolean>;
  undo(): Promise<string[]>;
  wipe(): Promise<void>;
}

export async function uninstall({ hasChanges, dataDir, ask, undo, wipe }: UninstallDeps): Promise<void> {
  let question = {
    message: t("Undo what Hexed changed in Deadlock?"),
    detail: t(
      "Removes the Hexed builds, the mod and the launch option, and turns off Start with Windows. Changes made by you or other mods are kept. Steam restarts if it is open.",
    ),
    yes: t("Undo"),
    no: t("Leave it"),
  };
  let isUndone = !hasChanges;
  while (!isUndone && (await ask(question))) {
    const problems = await undo().catch((error: unknown) => [error instanceof Error ? error.message : String(error)]);
    isUndone = problems.length === 0;
    question = {
      message: t("Not everything could be undone."),
      detail: problems.join("\n"),
      yes: t("Try again"),
      no: t("Leave it"),
    };
  }
  // The data has the copies and the list of what to undo.
  if (!isUndone) return;
  const wantsWipe = await ask({
    message: t("Delete the data of Hexed too?"),
    detail: t("Settings, match builds, statistics, backups of game files and the log, in {folder}.", {
      folder: dataDir,
    }),
    yes: t("Delete"),
    no: t("Keep"),
  });
  if (wantsWipe) await wipe();
}
