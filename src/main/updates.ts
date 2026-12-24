/** New versions of the app, from the releases of the repository. Only the installed app can replace itself. */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, shell } from "electron";
import electronUpdater from "electron-updater";
import type { UpdateView } from "../core/contract.ts";
import { t } from "../core/text.ts";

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
  let view: UpdateView = { version: app.getVersion(), status: "none", next: null, reachable: app.isPackaged };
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
    if (!app.isPackaged) return t("Only the installed app looks for new versions.");
    if (view.status === "ready" || view.status === "downloading") return t("A new version is already on its way.");
    try {
      const result = await autoUpdater.checkForUpdates();
      set({ reachable: true });
      // The "error" event tells about a download that fails.
      result?.downloadPromise?.catch(() => undefined);
      return result?.isUpdateAvailable
        ? t("Version {version} is out.", { version: result.updateInfo.version })
        : t("This is the newest version.");
    } catch (error) {
      if (/\b404\b/.test(String(error))) set({ reachable: false });
      return t("No answer from GitHub. Hexed can look again later.");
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
        return t("The page with the new version is open in your browser.");
      }
      if (view.status !== "ready") return check();
      await deps.release();
      failure = "";
      // Silent, and back on the screen when it ends.
      autoUpdater.quitAndInstall(true, true);
      if (failure) {
        set({ status: "none", next: null });
        return t("The new version did not install. Check for updates to download it again.");
      }
      return t("Hexed closes and comes back in the new version.");
    },
  };
}
