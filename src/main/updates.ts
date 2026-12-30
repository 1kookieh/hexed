/**
 * New versions of the app, from the releases of the repository. The installed app downloads them, installs them while
 * Deadlock is closed and opens again. A copy that came as a zip or as one file waits for a click, and then runs the same
 * installer: from there on it is installed.
 */
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { app, shell } from "electron";
import electronUpdater, { type UpdateInfo } from "electron-updater";
import type { UpdateView } from "../core/contract.ts";
import { t } from "../core/text.ts";
import { readBody } from "../data/body.ts";
import { editionOf } from "./edition.ts";
import { RELEASE_KEYS } from "./updateKeys.ts";
import {
  assertSigned,
  installerOf,
  isNewer,
  isVersion,
  MAX_PROOF_BYTES,
  PROOF_FILE,
  readProof,
  type SignedFile,
} from "./updateProof.ts";

const FIRST_CHECK_MS = 8000; // After the window and the first reading of the log.
/** GitHub has this long to say if there is a new version. After it, the app opens and the check goes on behind it. */
const START_LIMIT_MS = 6000;
/** How often the opening looks if Deadlock was opened during the download. */
const LOOK_AGAIN_MS = 3000;
/** How often the app asks only for the number of the newest version: one request without a body. */
const LOOK_EVERY_MS = 2 * 60_000;
/** A version whose check or download failed gets another try after this many looks: half an hour. */
const LOOKS_BEFORE_RETRY = 15;
/** The whole check, also without a new number. */
const CHECK_EVERY_MS = 6 * 3_600_000;
const FORCE_EVERY_MS = 30_000;
const REPOSITORY = "https://github.com/1kookieh/hexed";
const PAGE = `${REPOSITORY}/releases/latest`;
/** GitHub, and where it keeps the files of a release. */
const HOSTS = ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"];
const MAX_REDIRECTS = 4;
const PROOF_TIMEOUT_MS = 30_000;
const LOOK_TIMEOUT_MS = 10_000;

export interface Updates {
  readonly view: UpdateView;
  check(): Promise<string>;
  /**
   * Looks for a new version while the app opens, and installs it before the player is in. False when the app can open:
   * also when GitHub does not answer, when the version was already tried and while Deadlock is open.
   */
  start(): Promise<boolean>;
  /** Restarts into the new version, or downloads it. Without a key there is no proof, and only the page opens. */
  apply(): Promise<string>;
  /** Installs a version that is ready. Called when the app has stopped its work and is about to close. */
  finish(): Promise<void>;
}

/** The proof of a release. A redirect only goes to the hosts of GitHub. */
async function downloadProof(version: string): Promise<Buffer> {
  const signal = AbortSignal.timeout(PROOF_TIMEOUT_MS);
  let url = new URL(`${REPOSITORY}/releases/download/v${version}/${PROOF_FILE}`);
  for (let step = 0; step <= MAX_REDIRECTS; step++) {
    if (url.protocol !== "https:" || !HOSTS.includes(url.host)) throw new Error("The signature is on another site");
    const response = await fetch(url, { redirect: "manual", signal });
    const next = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (!response.ok) throw new Error(`The signature answered ${response.status}`);
    return readBody(response, MAX_PROOF_BYTES);
  }
  throw new Error("The signature has too many redirects");
}

/** The number of the newest release, from the address that its page redirects to. It proves nothing. */
async function newestVersion(): Promise<string | null> {
  const signal = AbortSignal.timeout(LOOK_TIMEOUT_MS);
  const { headers } = await fetch(PAGE, { method: "HEAD", redirect: "manual", signal });
  return /\/releases\/tag\/v([\d.]+)$/.exec(headers.get("location") ?? "")?.[1] ?? null;
}

/**
 * Deletes the installers of this version and of older ones from where the updater downloads them. The updater keeps
 * another copy one folder above, and only that one makes the next download small.
 */
export async function forgetInstallers(folder: string, current: string): Promise<void> {
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    const version = /^Hexed-([\d.]+)-setup\.exe$/.exec(name)?.[1];
    if (!version || !isVersion(version) || isNewer(version, current)) continue;
    // The one that just installed this version can still be running: the next day tries again.
    await rm(join(folder, name), { force: true }).catch(() => undefined);
  }
}

export function createUpdates(deps: {
  isOn(): boolean;
  /** Nothing is running that a restart would cut. */
  isFree(): boolean;
  /**
   * Remembers that this version is going in by itself, and is false when it was already tried: an installer that fails
   * must not restart the app again and again.
   */
  claim(version: string): Promise<boolean>;
  /** If "claim" would say yes. It changes nothing. */
  canClaim(version: string): Promise<boolean>;
  /** Runs before the app closes for the update. */
  release(): Promise<void>;
  onChange(): void;
  log(message: string): void;
  /** Tests bring their own. */
  keys?: readonly string[];
  proof?(version: string): Promise<Buffer>;
  newest?(): Promise<string | null>;
}): Updates {
  const { autoUpdater } = electronUpdater;
  const { keys = RELEASE_KEYS, proof = downloadProof, newest = newestVersion } = deps;
  const edition = editionOf();
  const installed = edition === "setup";
  /** The Store brings its own new versions, and does not allow others. */
  const looks = app.isPackaged && edition !== "store";
  let view: UpdateView = {
    version: app.getVersion(),
    status: "none",
    next: null,
    reachable: looks,
    automatic: installed && keys.length > 0,
    isChecking: false,
    percent: 0,
  };
  let downloading: Promise<void> = Promise.resolve();
  let hasAnswer = false;
  /** The installer that is ready, and what the owner signed about it. */
  let ready: { path: string; signed: SignedFile } | null = null;
  /** The app closes for the update, and has to open again. */
  let comesBack = false;
  /** What the owner signed about a version that waits for a click. */
  let offer: SignedFile | null = null;
  const set = (next: Partial<UpdateView>): void => {
    view = { ...view, ...next };
    deps.onChange();
  };
  // Nothing downloads or installs by itself: each step waits for its proof.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.logger = null;
  // The library gives each installation a number and sends it along. GitHub does not need it.
  autoUpdater.requestHeaders = { "x-user-staging-id": "0" };
  // Without this, an error in the background would stop the app.
  autoUpdater.on("download-progress", ({ percent }) => {
    if (Math.round(percent) !== view.percent) set({ percent: Math.round(percent) });
  });
  autoUpdater.on("error", ({ message }) => {
    deps.log(`update: ${message.split("\n")[0]}`);
  });

  const refuse = (version: string, error: unknown): string => {
    ready = null;
    offer = null;
    deps.log(`update ${version}: ${String(error)}`);
    set({ status: "refused", next: version });
    return t("Version {version} was rejected because it has no valid signature.", { version });
  };

  async function download(signed: SignedFile, version: string): Promise<void> {
    set({ status: "downloading", next: version, percent: 0 });
    try {
      const [path] = await autoUpdater.downloadUpdate();
      if (!path) throw new Error("There is no installer");
      try {
        await assertSigned(path, signed);
      } catch (error) {
        refuse(version, error);
        return;
      }
      ready = { path, signed };
      set({ status: "ready", next: version });
    } catch (error) {
      deps.log(`update: ${String(error).split("\n")[0]}`);
      set({ status: "none", next: null });
    }
  }

  async function check(): Promise<string> {
    if (!looks) return t("Only the installed app looks for new versions.");
    if (view.status === "ready" || view.status === "downloading") return t("An update is already in progress.");
    set({ isChecking: true });
    try {
      return await look();
    } finally {
      set({ isChecking: false });
    }
  }
  async function look(): Promise<string> {
    let info: UpdateInfo;
    try {
      const result = await autoUpdater.checkForUpdates();
      hasAnswer = true;
      set({ reachable: true });
      if (!result?.isUpdateAvailable) {
        set({ status: "none", next: null });
        return t("Up to date");
      }
      info = result.updateInfo;
    } catch (error) {
      if (/\b404\b/.test(String(error))) set({ reachable: false });
      return t("Could not reach GitHub. Try again later.");
    }
    const { version, files } = info;
    if (!isVersion(version) || !isNewer(version, app.getVersion())) return t("Up to date");
    if (keys.length > 0) {
      let file: Buffer;
      try {
        file = await proof(version);
      } catch (error) {
        // Without an answer nothing is known. An answer without a signature is a release that nobody vouches for.
        if (!/ 404$/.test(String(error))) return t("Could not reach GitHub. Try again later.");
        return refuse(version, error);
      }
      try {
        const sha512 = files.find(({ url }) => url === `Hexed-${version}-setup.exe`)?.sha512 ?? "";
        const signed = installerOf(readProof(file, keys), { current: app.getVersion(), version, sha512 });
        if (installed) {
          downloading = download(signed, version);
          return t("Version {version} is available.", { version });
        }
        offer = signed;
      } catch (error) {
        return refuse(version, error);
      }
    }
    set({ status: "available", next: version });
    return t("Version {version} is available.", { version });
  }
  const quietly = (): void => {
    if (deps.isOn()) void check().catch(() => undefined);
  };
  let tried = { version: "", looks: 0 };
  /** A version that the last check already dealt with is not checked again. */
  const lookForNew = async (): Promise<void> => {
    if (!deps.isOn() || view.isChecking || view.status === "downloading" || view.status === "ready") return;
    const version = await newest().catch(() => null);
    if (!version || version === view.next || !isNewer(version, app.getVersion())) return;
    tried = { version, looks: version === tried.version ? tried.looks + 1 : 0 };
    if (tried.looks % LOOKS_BEFORE_RETRY === 0) quietly();
  };
  let isForcing = false;
  const force = async (): Promise<void> => {
    const canForce = (): boolean => view.automatic && view.status === "ready" && deps.isOn() && deps.isFree();
    if (isForcing || !view.next || !canForce()) return;
    isForcing = true;
    try {
      if ((await deps.claim(view.next)) && canForce()) await updates.apply();
    } catch (error) {
      deps.log(`update: ${String(error)}`);
    } finally {
      isForcing = false;
    }
  };
  if (looks) {
    setTimeout(() => hasAnswer || quietly(), FIRST_CHECK_MS);
    setInterval(() => void lookForNew(), LOOK_EVERY_MS);
    setInterval(quietly, CHECK_EVERY_MS);
    setInterval(() => void force(), FORCE_EVERY_MS);
  }

  const updates: Updates = {
    get view() {
      return view;
    },
    check,
    async start() {
      if (!looks || !deps.isOn()) return false;
      const limit = new Promise((done) => setTimeout(done, START_LIMIT_MS));
      await Promise.race([check().catch(() => undefined), limit]);
      const version = view.next;
      if (view.status !== "downloading" || !version) return false;
      let isHere = false;
      void downloading.then(() => (isHere = true));
      do {
        if (!deps.isOn() || !(await deps.canClaim(version))) return false;
        await Promise.race([downloading, new Promise((done) => setTimeout(done, LOOK_AGAIN_MS))]);
      } while (!isHere);
      await force();
      return comesBack;
    },
    async apply() {
      if (view.status === "available" && view.next && offer) {
        void download(offer, view.next);
        return t("Downloading version {version}.", { version: view.next });
      }
      if (view.status === "available") {
        await shell.openExternal(PAGE);
        return t("The download page is open in your browser.");
      }
      if (view.status !== "ready" || !ready) return check();
      await deps.release();
      try {
        // Again, and right before it runs: the file waited on the disk, maybe for hours.
        await assertSigned(ready.path, ready.signed);
      } catch (error) {
        return refuse(view.next ?? "", error);
      }
      // The installer closes what still runs, so it starts in "finish", when nothing is being written any more.
      comesBack = true;
      app.quit();
      return t("Hexed is restarting to finish the update.");
    },
    async finish() {
      if (!ready || !(comesBack || deps.isOn())) return;
      const { path, signed } = ready;
      ready = null;
      let failure: unknown = null;
      autoUpdater.once("error", (error) => (failure = error));
      try {
        await assertSigned(path, signed);
        autoUpdater.quitAndInstall(true, comesBack);
      } catch (error) {
        failure = error;
        deps.log(`update: ${String(error)}`);
      }
      if (failure && comesBack) app.relaunch();
    },
  };
  return updates;
}
