/** New versions of the app, from the releases of the repository. Only the installed app can replace itself. */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, shell } from "electron";
import electronUpdater from "electron-updater";
import type { UpdateView } from "../core/contract.ts";

const FIRST_CHECK_MS = 8000; // After the window and the first reading of the log.
const CHECK_EVERY_MS = 6 * 3_600_000;
const PAGE = "https://github.com/1kookieh/hexed/releases/latest";

export interface Updates {
  readonly view: UpdateView;
  check(): Promise<string>;
  /** Restarts into the new version, or opens the page of the release for a copy without an installer. */
  apply(): Promise<string>;
}

export function createUpdates(deps: {
  isOn(): boolean;
  /** Runs before the app closes for the update. */
  release(): Promise<void>;
  onChange(): void;
  log(message: string): void;
}): Updates {
  const { autoUpdater } = electronUpdater;
  let view: UpdateView = { version: app.getVersion(), status: "none", next: null };
  const set = (next: Partial<UpdateView>): void => {
    view = { ...view, ...next };
    deps.onChange();
  };
  // The uninstaller sits next to the program only when the installer put it there.
  const isInstalled = existsSync(join(dirname(app.getPath("exe")), `Uninstall ${app.getName()}.exe`));
  autoUpdater.autoDownload = isInstalled;
  autoUpdater.logger = null;
  autoUpdater.on("update-available", ({ version }) =>
    set({ status: isInstalled ? "downloading" : "available", next: version }),
  );
  autoUpdater.on("update-downloaded", ({ version }) => set({ status: "ready", next: version }));
  // Without this, an error in the background would stop the app.
  let failure = "";
  autoUpdater.on("error", ({ message }) => {
    failure = message;
    deps.log(`update: ${message.split("\n")[0]}`);
    if (view.status === "downloading") set({ status: "none", next: null });
  });

  async function check(): Promise<string> {
    if (!app.isPackaged) return "Only the installed app looks for new versions.";
    if (view.status === "ready" || view.status === "downloading") return "A new version is already on its way.";
    try {
      const result = await autoUpdater.checkForUpdates();
      // The "error" event tells about a download that fails.
      result?.downloadPromise?.catch(() => undefined);
      return result?.isUpdateAvailable ? `Version ${result.updateInfo.version} is out.` : "This is the newest version.";
    } catch {
      throw new Error("The list of versions did not answer. Try again later.");
    }
  }
  const quietly = (): void => {
    if (deps.isOn()) void check().catch(() => undefined);
  };
  if (app.isPackaged) {
    setTimeout(quietly, FIRST_CHECK_MS);
    setInterval(quietly, CHECK_EVERY_MS);
  }

  return {
    get view() {
      return view;
    },
    check,
    async apply() {
      if (view.status === "available") {
        await shell.openExternal(PAGE);
        return "The page with the new version is open in your browser.";
      }
      if (view.status !== "ready") throw new Error("There is no new version to install yet.");
      await deps.release();
      failure = "";
      // Silent, and back on the screen when it ends.
      autoUpdater.quitAndInstall(true, true);
      if (failure) {
        set({ status: "none", next: null });
        throw new Error("The new version did not install. Look for it again.");
      }
      return "Hexed closes and comes back in the new version.";
    },
  };
}
