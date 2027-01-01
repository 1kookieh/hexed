import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { cpus, release, tmpdir, totalmem, userInfo, version } from "node:os";
import { dirname, join } from "node:path";
import { app, clipboard, ClipboardItem, dialog, Notification, protocol, safeStorage, session, shell } from "electron";
import { API_DAILY_SHARE, API_SHARE, DAILY_SPREAD_MIN } from "../core/config.ts";
import type { Action, BackupRow, SetupStep } from "../core/contract.ts";
import { isActive } from "../core/matchState.ts";
import { insightsOf } from "../core/insights.ts";
import { itemText, withGameWords } from "../core/itemText.ts";
import { matchHeroBuild } from "../core/present.ts";
import { type Mark, markOf } from "../core/rising.ts";
import { basesOf, mainSlotOf, slotKey } from "../core/style.ts";
import type { BaseBuild, BaseResult, MatchBuild } from "../core/types.ts";
import { buildView, heroPage } from "../core/view.ts";
import { createApi } from "../data/api.ts";
import { computeBases } from "../data/bases.ts";
import { openBudget } from "../data/budget.ts";
import { createClient, type Memory } from "../data/client.ts";
import { liveMode, liveRoster } from "../data/live.ts";
import { computeMatch } from "../data/matchups.ts";
import { cleanCache } from "../data/cleanup.ts";
import type { Pool } from "../core/pool.ts";
import { PUBLISHED_VERSION } from "../core/saved.ts";
import { readPool, writePool } from "../data/pool.ts";
import { openPublished } from "../data/published.ts";
import { createFeedback, sendUsage } from "../data/feedback.ts";
import { loadBrawl, loadBrawlTiers, loadBroker, loadCommunity, loadMeta, loadSpans, loadTiers } from "../data/meta.ts";
import { createBackups } from "../game/files.ts";
import { hasLog, restoreSettings, shrinkLaunchCopies } from "../game/gameSettings.ts";
import { loadHeroNames } from "../game/heroNames.ts";
import { loadGameWords } from "../game/offerNames.ts";
import { listMods, ModOutdatedError, removeMod, repairMod } from "../game/mod.ts";
import {
  APP_ID,
  buildCacheFile,
  findCitadel,
  type Installation,
  isPackage,
  launchOptionsFile,
  locate,
  loginStamp,
  openFromDesktop,
  type Processes,
  windowsProcesses,
} from "../game/steam.ts";
import modScript from "../../mod/match_build.js?raw";
import { createLease } from "./clipboard.ts";
import { type AppEnv, assertSandboxed, resolveEnv } from "./env.ts";
import {
  editionOf,
  hasOtherCopy,
  packageData,
  portableFile,
  repairShortcut,
  shutSteam,
  uninstaller,
  WINDOWS_ID,
} from "./edition.ts";
import { DIAGNOSIS_LINES, diagnosisOf } from "./diagnosis.ts";
import { registerIpc } from "./ipc.ts";
import { openLog } from "./log.ts";
import { PAGES_SCHEME, servePage } from "./pages.ts";
import { createOrchestrator } from "./orchestrator.ts";
import { historyRows, ONE_BUILD, screenState, styleAnswer, viewOf } from "./screen.ts";
import { runSetup } from "./setup.ts";
import { openHistory, openSettings, readBases, wantsHardwareAcceleration, withoutTexts, writeBases } from "./store.ts";
import { hasChanges, undoAll } from "./undo.ts";
import { uninstall } from "./uninstall.ts";
import { createUpdates, forgetInstallers } from "./updates.ts";
import { wipeData } from "./wipe.ts";
import { createAnnouncer } from "./announce.ts";
import { createDiscord } from "./discord.ts";
import { createTeller } from "./presence.ts";
import { createLookups } from "./lookups.ts";
import { createSupport, SUPPORT } from "../core/support.ts";
import { daysBetween, USAGE_OPTIONS, type UsageOption } from "../core/usage.ts";
import { openShopMod } from "./shopMod.ts";
import { createWindows, openSample, type Windows } from "./windows.ts";
import { type LanguageCode, languageFor, plural, speak, spoken, t } from "../core/text.ts";

/** The app speaks a new language only after it starts again, and then the mod gets the new names. */
const MOD_OPTIONS = ["brokerLabels", "brawlSkills", "objectiveTimers", "ultTimers"] as const;
const TICK_MS = 500;
/** With the game closed there is no log to follow. */
const IDLE_TICK_MS = 2000;
const copied = (): string => t("Copied. In the shop, edit any build of the hero, paste and save.");
const STOP_LIMIT_MS = 10_000;
/** The opening stays at least this long, so that it does not only flash. */
const OPENING_MS = 1500;
/** The game reads the builds only when it opens, so "Play" waits this long for a write to end. */
const PLAY_LIMIT_MS = 25_000;
/** The built pages. */
const BOOT_MS = performance.now();
const USAGE_SETTLE_MS = 30_000;
const PAGES = join(import.meta.dirname, "../renderer");
const CLEAN_EVERY_MS = 24 * 3_600_000;
/** It only sends when the day changed. */
const USAGE_EVERY_MS = 6 * 3_600_000;
const LINKS = {
  privacy: "https://github.com/1kookieh/hexed/blob/main/PRIVACY.md",
  "api-privacy": "https://deadlock-api.com/data-privacy",
  "mod-manager": "https://deadlockmods.app",
  changes: "https://github.com/1kookieh/hexed/blob/main/CHANGELOG.md",
  "game-news": "https://store.steampowered.com/news/app/1422450",
  discord: "https://discord.gg/GpcumERwKB",
} as const;
/** As on the website: Pix is only for Brazil. */
const supportLink = (): string =>
  spoken().code === "pt-BR" ? "https://livepix.gg/1kookieh" : "https://ko-fi.com/1kookieh";
/** The "Hexed" application of Discord. The ID is public, as in every app with Rich Presence. */
const DISCORD_ID = "1586149864956366951";
/** The name of the entry in the Run key of Windows, since the first version. The uninstaller deletes it too. */
const STARTUP_NAME = "electron.app.Hexed";

/** Outside the installed app, the file "<steam>/deadlock.exe.running" stands for the program. */
const processesOf = (env: AppEnv): Processes =>
  env.real
    ? { ...windowsProcesses, ...(isPackage() && { shutSteam: (steam) => shutSteam(steam, env.dataDir) }) }
    : {
        isRunning: (name) =>
          readFile(join(env.steamRoot ?? "", `${name}.running`)).then(
            () => true,
            () => false,
          ),
      };

async function findIn(env: AppEnv, chosenDir: string | null, { withoutGame = false } = {}): Promise<Installation> {
  const gameDir = env.gameDir ?? chosenDir;
  const installation = await locate({
    ...(env.steamRoot ? { steamRoot: env.steamRoot } : {}),
    ...(gameDir ? { gameDir } : {}),
    withoutGame,
  });
  // A sandbox can still point to the real library through libraryfolders.vdf or a link.
  if (!env.real) {
    const { steam, citadel } = installation;
    assertSandboxed(steam, citadel, buildCacheFile(installation), launchOptionsFile(installation));
  }
  return installation;
}

const envNow = (): AppEnv =>
  resolveEnv(process.env, {
    packaged: app.isPackaged,
    appData: isPackage()
      ? packageData(process.execPath, process.env.LOCALAPPDATA || join(app.getPath("home"), "AppData", "Local"))
      : app.getPath("appData"),
  });

const program = portableFile ?? process.execPath;
/** It never stops the app from opening or from closing. */
const forgetPictures = (): Promise<void> =>
  session.defaultSession
    .clearData({ dataTypes: ["cache"], origins: ["https://avatars.steamstatic.com"] })
    .catch(() => undefined);

function startupOf(env: AppEnv): (on: boolean) => void {
  return (on) => {
    // For a package, Windows keeps the Run key private and reads another list.
    if (env.real && !isPackage())
      app.setLoginItemSettings({ name: STARTUP_NAME, openAtLogin: on, path: program, args: ["--hidden"] });
  };
}

const firstLanguage = (): { language: LanguageCode; installer: string } => ({
  language: languageFor(app.getPreferredSystemLanguages()),
  installer: join(dirname(process.execPath), "language.txt"),
});

/** The questions of the uninstaller. Nothing else of the app runs. */
async function runUninstall(env: AppEnv): Promise<void> {
  const settings = await openSettings(env.dataDir, undefined, firstLanguage());
  await speak(settings.value.language).catch(() => undefined);
  const { gameDir } = settings.value;
  await uninstall({
    hasChanges: hasChanges(settings.value),
    dataDir: env.dataDir,
    async ask({ message, detail, yes, no }) {
      const buttons = { buttons: [yes, no], defaultId: 0, cancelId: 1, noLink: true };
      return (
        (await dialog.showMessageBox({ type: "question", title: "Hexed", message, detail, ...buttons })).response === 0
      );
    },
    undo: async () => {
      const { problems } = await undoAll({
        installation: await findIn(env, gameDir, { withoutGame: true }),
        settings,
        backups: createBackups(join(env.dataDir, "backups"), env.now),
        processes: processesOf(env),
        setStartup: startupOf(env),
      });
      return problems;
    },
    async wipe() {
      await settings.settled();
      await wipeData(env.dataDir, { browser: true });
    },
  });
  app.exit(0);
}

async function run(hardwareAcceleration: boolean): Promise<void> {
  const env = envNow();
  /** What only this computer knows and no text may show. It grows as the app starts. */
  let known = (): readonly string[] => [];
  const words = (): string[] => [userInfo().username, ...known()];
  const log = openLog(join(env.dataDir, "logs"), env.now, words);

  // Without these, one forgotten error closes the app or opens a dialog of Electron over the game.
  process.on("uncaughtException", (error) => log(`uncaught: ${error.stack ?? String(error)}`));
  process.on("unhandledRejection", (reason) => log(`unhandled: ${String(reason)}`));

  const processes = processesOf(env);
  const find = (): Promise<Installation> => findIn(env, settings.value.gameDir);

  const [settings, history, savedBases] = await Promise.all([
    openSettings(env.dataDir, log, firstLanguage()),
    openHistory(env.dataDir),
    readBases(env.dataDir),
  ]);
  // Only who had Hexed before has something to unlearn.
  if (!settings.value.setupClosed && settings.value.installedCount === 0)
    await settings.update({ knowsOneBuild: true });
  if (settings.value.dailyDelay === null) await settings.update({ dailyDelay: randomInt(DAILY_SPREAD_MIN + 1) });
  // Until the app closes. Another choice in Settings counts from the next start on.
  await speak(settings.value.language).catch((error: unknown) => log(`language: ${String(error)}`));
  let apiKey: string | undefined;
  if (settings.value.apiKey) {
    try {
      apiKey = (await safeStorage.decryptStringAsync(Buffer.from(settings.value.apiKey, "base64"))).result;
    } catch {
      log("The API key could not be read");
      await settings.update({ apiKey: null });
    }
  }
  const keyOf = (): string | undefined => apiKey;

  // One count of what this computer spent, and two shares: the daily run always leaves room for a match.
  const cacheDir = join(env.dataDir, "cache");
  /** The data goes away after the last write. */
  let isWiping = false;
  let isLeaving = false;
  const edition = editionOf();
  const canUninstall = env.real && edition === "setup";
  const isTwice = await hasOtherCopy();
  const budget = openBudget(join(cacheDir, "budget.json"), env.now, () => isWiping);
  const memory: Memory = new Map();
  const published = openPublished({ version: PUBLISHED_VERSION, now: env.now });
  const apiWith = (share: number, folder: string | null = cacheDir) =>
    createApi(
      createClient({
        cacheDir: folder,
        isClosed: () => isWiping,
        memory,
        budget,
        published,
        share,
        now: env.now,
        apiKey: keyOf,
        onError: ({ message }) => log(message),
      }),
    );
  const api = apiWith(API_SHARE);
  const daily = apiWith(API_DAILY_SHARE);
  /** For what the player looks up about other people. */
  const others = apiWith(API_SHARE, null);

  const backups = createBackups(join(env.dataDir, "backups"), env.now);
  const setStartup = startupOf(env);
  // A zip or portable copy that became this installed one is still what Windows would open. An entry that is right
  // stays as it is, because writing it again would turn it on for who turned it off in the Task Manager.
  const opensThis = (): boolean => app.getLoginItemSettings({ path: program }).launchItems.length > 0;
  if (settings.value.startWithWindows && edition === "setup" && !opensThis()) setStartup(true);
  if (env.real && !isPackage())
    void repairShortcut(join(app.getPath("appData"), "Microsoft/Windows/Start Menu/Programs/Hexed.lnk")).catch(
      (error: unknown) => log(`shortcut: ${String(error)}`),
    );
  /** What versions up to 1.5.0 left, one time, and then each day what is over its time. */
  async function cleanUp(): Promise<void> {
    const isFirst = !settings.value.cleaned;
    if (isFirst) {
      const accounts = await shrinkLaunchCopies(backups);
      await settings.update({ condebugAdded: [...new Set([...settings.value.condebugAdded, ...accounts])] });
    }
    await backups.prune();
    await cleanCache(cacheDir, env.now(), isFirst);
    // The folder of electron-updater, which belongs to the app of the player and never to a test.
    const local = env.real && edition !== "store" && process.env.LOCALAPPDATA;
    if (local) await forgetInstallers(join(local, "hexed-updater", "pending"), app.getVersion());
    if (isFirst) await settings.update({ cleaned: true });
  }
  const quietlyClean = (): void => void cleanUp().catch((error: unknown) => log(`cleanup: ${String(error)}`));
  // Before the setup can make a copy of its own.
  await cleanUp().catch((error: unknown) => log(`cleanup: ${String(error)}`));
  setInterval(quietlyClean, CLEAN_EVERY_MS).unref();

  const shopMod = await openShopMod({
    dataDir: env.dataDir,
    script: modScript,
    version: app.getVersion(),
    settings,
    daily,
    orchestrator: () => orchestrator,
  });
  let windows: Windows | null = null;
  const support = createSupport();
  const announce = createAnnouncer({
    now: () => env.now(),
    settings: () => settings.value,
    reveal: () => windows?.reveal(),
    notify({ silent }) {
      // For a notification, Electron puts a shortcut of this program in the Start menu, also when it is only a test.
      if (!env.real) return;
      const { match, status } = screen();
      const text = { title: match?.build?.title ?? "Hexed", body: status, silent };
      // The shortcut of the portable version would lead to its temporary folder.
      if (portableFile) return windows?.notify(text);
      if (!Notification.isSupported()) return;
      const note = new Notification(text);
      note.on("click", () => windows?.open());
      note.show();
    },
  });
  // Vite writes the value in when the app is built. A build without it says that the message was not sent.
  const sendFeedback = createFeedback(String(import.meta.env.MAIN_VITE_FEEDBACK_WEBHOOK ?? "").trim());
  // A test never sends anything, and neither does a build without this address.
  const usageHook = env.real ? String(import.meta.env.MAIN_VITE_USAGE_WEBHOOK ?? "").trim() : "";
  let startMs: number | null = null;
  let crashes = 0;
  app.on("render-process-gone", () => {
    crashes += 1;
  });
  let isSharing = false;
  async function shareUsage(): Promise<void> {
    const day = new Date(env.now()).toISOString().slice(0, 10);
    const { value } = settings;
    if (!usageHook || !value.usage || value.usageDay === day || isSharing) return;
    isSharing = true;
    try {
      const names = Object.keys(USAGE_OPTIONS) as UsageOption[];
      const memoryMb = Math.round(
        app.getAppMetrics().reduce((sum, entry) => sum + entry.memory.workingSetSize, 0) / 1024,
      );
      const facts = {
        version: app.getVersion(),
        edition,
        windows: release(),
        language: spoken().code,
        minBadge: value.minBadge,
        daysSince: daysBetween(value.usageDay, day),
        options: Object.fromEntries(names.map((name) => [name, value[name]])),
        performance: {
          startMs,
          memoryMb,
          ramGb: Math.round(totalmem() / 1024 ** 3),
          cpuThreads: cpus().length,
          crashes,
        },
      };
      if (await sendUsage(usageHook, facts)) await settings.update({ usageDay: day });
    } finally {
      isSharing = false;
    }
  }
  const quietlyShare = (): void => void shareUsage().catch((error: unknown) => log(`usage: ${String(error)}`));
  // Waits briefly so the main window and renderer memory settle before the daily card goes out.
  setTimeout(quietlyShare, USAGE_SETTLE_MS).unref();
  setInterval(quietlyShare, USAGE_EVERY_MS).unref();
  const discord = createDiscord({
    // A test never speaks to the Discord of who runs it.
    clientId: env.real ? DISCORD_ID : "",
    icon: {
      url: "https://raw.githubusercontent.com/1kookieh/hexed/main/docs/images/icon.png",
      text: "Hexed",
      link: "https://hexedcompanion.vercel.app",
    },
    button: { label: t("Get Hexed"), url: "https://github.com/1kookieh/hexed" },
    log,
  });
  const teller = createTeller({
    discord,
    now: env.now,
    isOn: () => settings.value.discord,
    modeOf: (matchId) => liveMode(matchId, { signal: AbortSignal.timeout(60_000), apiKey: keyOf }),
  });
  /** The last build made in the Planner. */
  let planned: MatchBuild | null = null;
  let plans = 0;
  /** What players did in the last days, for the marks on the builds. */
  type Recent = Awaited<ReturnType<typeof loadSpans>> | null;
  let spans: Recent = null;
  let marked: { spans: Recent; results: readonly BaseResult[]; marks: Map<BaseBuild, Mark> } | null = null;
  function marksNow(): Map<BaseBuild, Mark> {
    const results = orchestrator.state.bases?.results ?? [];
    if (!marked || marked.spans !== spans || marked.results !== results) {
      const pairs = results.flatMap((result) =>
        basesOf(result).flatMap((base): [BaseBuild, Mark][] => {
          const mark = markOf(result.heroId, base, results, spans);
          return mark ? [[base, mark]] : [];
        }),
      );
      marked = { spans, results, marks: new Map(pairs) };
    }
    return marked.marks;
  }
  let insights: { key: string; value: ReturnType<typeof insightsOf> } | null = null;
  const poolFile = join(env.dataDir, "pool.json");
  let pool = await readPool(poolFile);
  if (!pool) log("pool.json: missing or damaged. The next daily run writes it again.");
  async function usePool(next: Pool): Promise<void> {
    pool = next;
    insights = null;
    // Without the file, the next start only loses these numbers until the next run.
    await writePool(poolFile, next).catch((error: unknown) => log(`pool.json: ${String(error)}`));
  }
  const orchestrator = createOrchestrator({
    now: env.now,
    locate: find,
    processes,
    settings,
    history,
    backups,
    log,
    data: {
      assets: (fresh) => api.assets(fresh),
      // A match that finds no base cannot wait for the daily share.
      async bases(assets, request) {
        const run = await computeBases(request.fresh ? daily : api, assets, request);
        if (run.pool) await usePool(run.pool);
        return run.results;
      },
      async published(minBadge) {
        const ready = await published.bases(minBadge);
        if (ready) await usePool(ready.pool);
        return ready;
      },
      async meta(request) {
        const meta = await loadMeta(daily, request);
        await shopMod.refreshLabels(request).catch((error: unknown) => log(`broker labels: ${String(error)}`));
        // Nothing waits for them.
        void loadSpans(daily, request.now).then(
          (next) => {
            spans = next;
            windows?.apply(screen());
          },
          (error: unknown) => log(`marks: ${String(error)}`),
        );
        return meta;
      },
      match: (assets, request) => computeMatch(api, assets, { ...request, pool }),
      roster: (matchId, accountId, signal) => liveRoster(matchId, accountId, { signal, apiKey: keyOf }),
    },
    bases: { initial: savedBases, save: (bases) => writeBases(env.dataDir, bases) },
    clipboard: createLease({ clipboard, createItem: (parts) => new ClipboardItem(parts) }),
    loadHeroNames,
    gameStamp: (citadel) =>
      stat(join(citadel, "pak01_dir.vpk")).then(
        ({ mtimeMs }) => mtimeMs,
        () => null,
      ),
    loginStamp,
    hasLog,
    async repairMod(installation) {
      try {
        const { lineAdded } = await repairMod({ installation, backups, processes }, shopMod.source);
        if (lineAdded) await settings.update({ addonsLineAdded: true });
      } catch (error) {
        if (!(error instanceof ModOutdatedError)) throw error;
        orchestrator.notify({ id: "mod-outdated", tone: "warning", text: error.message });
      }
    },
    onState({ match, startedAt }) {
      support.follow(isActive(match));
      windows?.apply(screen());
      announce(match, startedAt);
      if (isActive(match)) return;
      const { minBadge } = orchestrator.state.bases ?? settings.value;
      void shopMod
        .firstLabels({ minBadge, now: Math.floor(env.now() / 1000) })
        .catch((error: unknown) => log(`broker labels: ${String(error)}`));
    },
    onLine: (line, at) =>
      line === null ? teller.restarted() : teller.line(line, at, orchestrator.installation?.accountId ?? null),
  });
  known = () => [apiKey ?? "", ...Object.values(orchestrator.installation?.names ?? {})];
  async function canClose(): Promise<void> {
    if (isActive(orchestrator.state.match)) throw new Error(t("A match is running. Try again after it."));
    await orchestrator.exclusive(() => Promise.resolve()); // A write that has started ends first.
  }
  /** The state of the engine does not know the game before its first round, so this asks Windows. */
  const canClaim = async (version: string): Promise<boolean> =>
    settings.value.forced?.version !== version && !(await processes.isRunning("deadlock.exe"));
  const updates = createUpdates({
    isOn: () => settings.value.autoUpdate && !isActive(orchestrator.state.match),
    // Who chose "Open now" keeps the app open: the new version goes in when the window closes.
    isFree: () =>
      !isStopped &&
      !orchestrator.state.gameRunning &&
      !orchestrator.state.setup.running &&
      !(windows?.hasSkipped() && !windows.isHidden()),
    canClaim,
    async claim(version) {
      if (!(await canClaim(version))) return false;
      await settings.update({ forced: { version, hidden: windows?.isHidden() ?? true } });
      return true;
    },
    release: canClose,
    onChange: () => windows?.apply(screen()),
    log,
  });
  /** After a click the window comes back, also when an earlier try of the app itself was made with the window closed. */
  async function applyUpdate(): Promise<string> {
    const { forced } = settings.value;
    if (forced?.hidden) await settings.update({ forced: { ...forced, hidden: false } });
    return updates.apply();
  }
  const screen = () =>
    screenState(orchestrator.state, {
      settings: settings.value,
      history: history.list(),
      dataDir: env.dataDir,
      update: updates.view,
      needsRestart: settings.value.hardwareAcceleration !== hardwareAcceleration,
      edition: canUninstall || edition === "store" ? edition : "portable",
      hasOtherCopy: isTwice,
      asksSupport: support.isAsking(),
      hasUsage: usageHook !== "",
      marks: marksNow(),
    });

  async function setKey(key: string): Promise<string> {
    if (key && !(await safeStorage.isAsyncEncryptionAvailable()))
      throw new Error(t("Windows could not encrypt the key, so it was not saved."));
    await settings.update({ apiKey: key ? (await safeStorage.encryptStringAsync(key)).toString("base64") : null });
    apiKey = key || undefined;
    orchestrator.settingsChanged();
    return key ? t("Key saved.") : t("Key removed.");
  }

  const labelOf = (kind: string): string =>
    kind.startsWith("builds")
      ? t("Builds")
      : kind.startsWith("launch")
        ? t("Steam launch options")
        : t("Game search paths");

  /** Another folder: what went wrong with the one before says nothing about it. */
  const forgetFailure = async (): Promise<void> => {
    const again = (steps: SetupStep[]): SetupStep[] =>
      steps.map((step) =>
        step.id === "account" && step.state === "failed" ? { ...step, state: "pending", text: "" } : step,
      );
    await settings.update({ setupSteps: again(settings.value.setupSteps) });
    const { setup } = orchestrator.state;
    orchestrator.setSetup({ ...setup, steps: again(setup.steps) });
  };

  async function act(action: Action): Promise<string> {
    switch (action.type) {
      case "setup": {
        const context = {
          orchestrator,
          settings,
          processes,
          backups,
          locate: find,
          installMod: shopMod.putMod,
          setStartup,
        };
        await runSetup(context, action.steps);
        // An older failure of a step that was not chosen now is not the answer.
        const failed = orchestrator.state.setup.steps.filter(
          ({ id, state }) => state === "failed" && (action.steps.includes(id) || id === "account"),
        ).length;
        if (failed > 0) throw new Error(plural(failed, "One step needs you.", "{n} steps need you."));
        return t("Done.");
      }
      case "setup-close":
        await settings.update({ setupClosed: action.done });
        orchestrator.settingsChanged();
        return "";
      case "settings":
        await settings.update(action.settings);
        if (action.settings.startWithWindows !== undefined) setStartup(action.settings.startWithWindows);
        if (action.settings.language !== undefined)
          await settings.update({ setupSteps: withoutTexts(settings.value.setupSteps) });
        if (action.settings.usage) quietlyShare();
        teller.update(orchestrator.state);
        orchestrator.settingsChanged();
        if (MOD_OPTIONS.some((name) => action.settings[name] !== undefined)) {
          const { minBadge } = orchestrator.state.bases ?? settings.value;
          const request = { minBadge, now: Math.floor(env.now() / 1000) };
          void shopMod.refreshLabels(request).catch((error: unknown) => log(`broker labels: ${String(error)}`));
        }
        return t("Saved.");
      case "restart":
        // Both at once would start the old program while the installer replaces it.
        if (updates.view.status === "ready") return applyUpdate();
        await canClose();
        app.relaunch({
          args: process.argv.slice(1).filter((arg) => arg !== "--hidden" && arg !== "--updated"),
          execPath: program,
        });
        app.quit();
        return "";
      case "api-key":
        return setKey(action.key);
      case "copy":
        await orchestrator.copyMatch();
        return copied();
      case "copy-base":
        await orchestrator.copyBase(action.heroId, action.style);
        return copied();
      case "copy-plan": {
        const { assets } = orchestrator.state;
        if (!planned || !assets) throw new Error(t("Choose a hero and a team first."));
        const all = [planned, ...(planned.others ?? [])];
        const wanted =
          all.find(({ base }) => slotKey(base) === action.style || base.style.key === action.style) ?? planned;
        const main = mainSlotOf(orchestrator.state.bases?.results, planned.heroId) ?? slotKey(planned.base);
        await orchestrator.copyBuild(matchHeroBuild(wanted, assets, slotKey(wanted.base) === main));
        return copied();
      }
      case "play": {
        if (orchestrator.state.gameRunning) throw new Error(t("Deadlock is already open."));
        if (!env.real) throw new Error(t("This copy of the app runs on test files, so it does not open the game."));
        const limit = Date.now() + PLAY_LIMIT_MS;
        const isWriting = (): boolean => {
          const { install, updating, bases, installation } = orchestrator.state;
          return install === "pending" && installation !== null && bases !== null && !updating;
        };
        while (isWriting() && Date.now() < limit) await new Promise((done) => setTimeout(done, TICK_MS));
        const address = `steam://rungameid/${APP_ID}`;
        if (isPackage()) openFromDesktop(address);
        else await shell.openExternal(address);
        return t("Deadlock is opening.");
      }
      case "update":
        return action.step === "check" ? updates.check() : applyUpdate();
      case "copy-community": {
        const build = await api.wholeBuild(action.buildId);
        if (!build) throw new Error(t("This build was deleted by its author."));
        await orchestrator.copyBuild(build);
        return copied();
      }
      case "style":
        await orchestrator.setStyle(action.heroId, action.style);
        return styleAnswer(orchestrator.state, action.heroId);
      case "rebuild":
        orchestrator.rebuildMatch();
        return t("Calculating again.");
      case "mod": {
        const { installation } = orchestrator;
        if (!installation) throw new Error(t("Deadlock was not found yet."));
        const context = { installation, backups, processes };
        return orchestrator.exclusive(async () => {
          if (action.install) {
            const text = await shopMod.putMod(context);
            await settings.update({ modWanted: true });
            return text;
          }
          await removeMod(context, { undoLine: settings.value.addonsLineAdded });
          await settings.update({ modWanted: false, addonsLineAdded: false });
          return t("Mod removed.");
        });
      }
      case "remove-builds":
        await orchestrator.removeBuilds();
        return t("Hexed builds removed.");
      case "restore": {
        const kind = action.id.split("_")[1] ?? "";
        const { installation } = orchestrator;
        if (!installation) throw new Error(t("Steam was not found yet."));
        if (kind.startsWith("builds")) await orchestrator.restoreBackup(action.id);
        else {
          const context = { installation, backups, processes };
          await orchestrator.exclusive(() => restoreSettings(context, kind, action.id));
        }
        return t("Backup restored.");
      }
      case "game-folder": {
        if (orchestrator.state.gameRunning) throw new Error(t("Close Deadlock first."));
        let gameDir: string | null = null;
        if (action.choose) {
          const start = orchestrator.installation?.citadel;
          const { canceled, filePaths } = await dialog.showOpenDialog(shown.main, {
            title: t("Choose the folder of Deadlock"),
            properties: ["openDirectory"],
            ...(start ? { defaultPath: start } : {}),
          });
          if (canceled || !filePaths[0]) return "";
          gameDir = findCitadel(filePaths[0]);
          if (!gameDir)
            throw new Error(t("Deadlock is not in that folder, so nothing changed. Choose the one named Deadlock."));
          if (!env.real) assertSandboxed(gameDir);
        }
        const answer = gameDir ? t("Game folder updated.") : t("Detecting the folder through Steam.");
        if (gameDir === settings.value.gameDir) return answer;
        const before = orchestrator.installation;
        const { modWanted, addonsLineAdded } = settings.value;
        const isSame = gameDir !== null && gameDir === before?.citadel;
        // The mod and the line in gameinfo.gi would stay in the folder before this one, without anybody to take them out.
        if (before && !isSame && existsSync(before.citadel) && (modWanted || addonsLineAdded))
          await orchestrator.exclusive(() =>
            removeMod({ installation: before, backups, processes }, { undoLine: addonsLineAdded }),
          );
        await settings.update({ gameDir, addonsLineAdded: isSame && addonsLineAdded });
        await forgetFailure();
        orchestrator.settingsChanged();
        return answer;
      }
      case "open-folder": {
        const { citadel } = orchestrator.installation ?? {};
        const path = { game: citadel, backups: join(env.dataDir, "backups"), data: env.dataDir }[action.folder];
        if (!path) throw new Error(t("The game was not found yet."));
        if (action.folder === "backups") await mkdir(path, { recursive: true });
        const error = await shell.openPath(path);
        if (error) throw new Error(t("This folder does not exist yet."));
        return t("Folder opened.");
      }
      case "undo": {
        const { installation } = orchestrator;
        if (!installation) throw new Error(t("Steam was not found yet."));
        const { problems, sharesAddons } = await orchestrator.exclusive(() =>
          undoAll({ installation, settings, backups, processes, setStartup }),
        );
        orchestrator.setSetup({ running: false, steps: [] });
        if (problems.length > 0) throw new Error(`${t("Not everything could be undone.")} ${problems.join(" ")}`);
        await orchestrator.removeBuilds(); // They are gone already: this tells the rest of the app.
        if (sharesAddons)
          return t(
            "Everything is undone, except the line in gameinfo.gi that loads the addons folder: your other mods need it.",
          );
        return t("All Hexed changes in the game were undone.");
      }
      case "delete-data":
        if (hasChanges(settings.value)) throw new Error(t("Hexed still has changes in the game. Undo them first."));
        setStartup(false);
        isWiping = true;
        app.quit();
        return "";
      case "uninstall":
        if (!canUninstall) throw new Error(t("This copy has no uninstaller. Delete its file."));
        isLeaving = true;
        app.quit();
        return "";
      case "save-diagnosis": {
        const { canceled, filePath } = await dialog.showSaveDialog(shown.main, {
          title: t("Save report"),
          defaultPath: join(app.getPath("documents"), "hexed-report.txt"),
        });
        if (canceled || !filePath) return "";
        await writeFile(filePath, report);
        return t("Report saved.");
      }
      case "startup-apps":
        await shell.openExternal("ms-settings:startupapps");
        return "";
      case "open-link":
        await shell.openExternal(action.to === "support" ? supportLink() : LINKS[action.to]);
        if (action.to === "support") {
          support.close();
          orchestrator.dismiss(SUPPORT);
        }
        return t("The page is open in your browser.");
      case "feedback": {
        if (!env.real) throw new Error(t("This copy of the app runs on test files, so it sends nothing."));
        const { kind, text, contact, withReport } = action;
        const facts = { version: app.getVersion(), windows: `${version()} (${release()})`, language: spoken().code };
        await sendFeedback({ kind, text, contact, ...facts, ...(withReport && { report }) });
        return t("Sent. Thank you!");
      }
      case "pause":
        await orchestrator.setPaused(action.paused);
        return action.paused ? t("Paused.") : t("Resumed.");
      case "window":
        shown.control(action.step);
        return "";
      case "open":
        shown.open(action.place);
        return "";
      case "quit":
        app.quit();
        return "";
      case "support-later":
        support.later();
        orchestrator.dismiss(SUPPORT);
        return "";
      case "dismiss":
        if (action.id === SUPPORT) support.close();
        if (action.id === ONE_BUILD) await settings.update({ knowsOneBuild: true });
        orchestrator.dismiss(action.id);
        return "";
    }
  }

  let isStopped = false;
  /** The report as the player saw it: the file has the same text. */
  let report = "";
  const shown = createWindows(
    {
      staysOpen: () => settings.value.closeToTray,
    },
    {
      // The installer opens the app with "--updated". A window that was closed before stays closed.
      hidden:
        process.argv.includes("--hidden") ||
        (process.argv.includes("--updated") && settings.value.forced?.hidden === true),
      setup: !settings.value.setupClosed,
      portable: env.real ? portableFile : null,
    },
  );
  windows = shown;
  shown.main.once("ready-to-show", () => {
    startMs ??= Math.round(performance.now() - BOOT_MS);
  });
  app.on("second-instance", () => shown.open());

  const lookups = createLookups({
    api,
    others,
    crowd: () => published.crowd(),
    state: () => orchestrator.state,
    myAccount: () => orchestrator.installation?.accountId,
    log,
  });
  registerIpc(
    {
      state: screen,
      async hero(heroId) {
        const { assets, bases, meta } = orchestrator.state;
        if (!assets?.heroes.some(({ id }) => id === heroId)) return null;
        const builds = basesOf(bases?.results.find((result) => result.heroId === heroId));
        const { minBadge } = orchestrator.state.bases ?? settings.value;
        const used = builds.flatMap(({ source }) => source.buildId ?? []);
        const request = { heroId, minBadge, now: Math.floor(env.now() / 1000), bases: used };
        const [community, patches] = await Promise.all([
          loadCommunity(api, request).catch((error: unknown) => {
            log(`community: ${String(error)}`);
            return [];
          }),
          api.heroPatches(heroId).catch((error: unknown) => {
            log(`patch notes: ${String(error)}`);
            return [];
          }),
        ]);
        // The list above already asked for the builds.
        spans ??= await loadSpans(api, request.now).catch(() => null);
        const now = marksNow();
        const marks = builds.map((build) => now.get(build) ?? null);
        const shown = orchestrator.state.shownRank;
        const views = builds.map((build) => viewOf(build, assets, shown, mainSlotOf(bases?.results, heroId)));
        return heroPage(heroId, { assets, meta, community, patches, bases: views, marks, shown });
      },
      async broker(request) {
        const assets = await shopMod.eventAssets();
        if (!assets) return null;
        return loadBroker(api, assets, { ...request, now: Math.floor(env.now() / 1000) }).catch((error: unknown) => {
          log(`broker: ${String(error)}`);
          return null;
        });
      },
      async brawl(heroId) {
        const { assets } = orchestrator.state;
        if (!assets) return null;
        return loadBrawl(api, assets, { heroId, now: Math.floor(env.now() / 1000) }).catch((error: unknown) => {
          log(`street brawl: ${String(error)}`);
          return null;
        });
      },
      async patches() {
        return api.patches().catch(() => []);
      },
      async itemTexts() {
        const raw = await api.itemWords();
        const { assets } = orchestrator.state;
        const citadel = orchestrator.installation?.citadel;
        const offers = new Set(assets?.offers?.map(({ id }) => id));
        const words =
          assets?.offers && citadel
            ? await loadGameWords(citadel, assets.offers, spoken().game)
            : new Map<string, string>();
        return Object.fromEntries(
          raw.map((entry) => [
            entry.id,
            itemText(offers.has(entry.id) ? withGameWords(entry, entry.class_name, words) : entry),
          ]),
        );
      },
      async tiers({ heroId, patch, brawl }) {
        const { assets, bases } = orchestrator.state;
        if (!assets) return null;
        const { minBadge } = bases ?? settings.value;
        const shown = orchestrator.state.shownRank;
        const now = Math.floor(env.now() / 1000);
        const list = brawl
          ? loadBrawlTiers(api, assets, now)
          : loadTiers(api, assets, { heroId, minBadge, patch, shown, now });
        return list.catch((error: unknown) => {
          log(`tiers: ${String(error)}`);
          return null;
        });
      },
      insights() {
        const { assets, bases, meta, metaKey } = orchestrator.state;
        if (!assets) return { items: [], duels: [] };
        const key = `${bases?.updatedAt} ${metaKey}`;
        if (insights?.key !== key)
          insights = { key, value: insightsOf(assets, { meta, bases: bases?.results ?? [], pool }) };
        return insights.value;
      },
      ...lookups,
      async plan({ heroId, enemies }) {
        const { assets } = orchestrator.state;
        const others = [...new Set(enemies)].filter((id) => id !== heroId);
        const turn = ++plans;
        const build = await orchestrator.plan({ heroId, enemies: others, laneEnemies: [] });
        if (!assets) throw new Error(t("The heroes are not loaded yet."));
        // A slow answer for a team that is no longer on the screen must not be the one to copy.
        if (turn === plans) planned = build;
        const { bases, shownRank } = orchestrator.state;
        return buildView(build, assets, shownRank, mainSlotOf(bases?.results, heroId));
      },
      history: () => historyRows(history.list(), orchestrator.state.assets),
      past(matchId) {
        const { assets } = orchestrator.state;
        const record = history.get(matchId);
        return record && assets ? viewOf(record.build, assets) : null;
      },
      backups: async () =>
        (await backups.list()).map(({ id, at, kind }): BackupRow => ({ id, at, label: labelOf(kind) })),
      diagnosis() {
        const { state } = orchestrator;
        const facts = { settings: settings.value, core: state, version: app.getVersion() };
        return (report = diagnosisOf({ ...facts, log: log.tail(DIAGNOSIS_LINES) }, words()));
      },
      async mods() {
        const { installation } = orchestrator;
        return installation ? listMods({ installation, backups, processes }) : [];
      },
      // The next round of the engine can be two seconds away, and a switch cannot wait for it.
      act: (action) =>
        act(action).finally(() => {
          if (!isStopped) shown.apply(screen());
        }),
    },
    (page, name) => shown.isAllowed(page, name),
  );

  let loop: Promise<void> = Promise.resolve();
  const next = (): void => {
    if (isStopped) return;
    loop = orchestrator
      .tick()
      .then(() => teller.update(orchestrator.state))
      .catch((error: unknown) => log(`tick: ${String(error)}`));
    // After the end of the last one: two rounds never overlap.
    void loop.then(() => setTimeout(next, orchestrator.state.gameRunning ? TICK_MS : IDLE_TICK_MS));
  };
  next();
  const started = updates.start().catch((error: unknown) => {
    log(`update: ${String(error)}`);
    return false;
  });
  const opened = new Promise((done) => setTimeout(done, OPENING_MS));
  void Promise.all([started, opened]).then(([isClosing]) => isClosing || shown.enter());

  // The pictures of other players do not stay on the disk. Here too, for an app that did not close well.
  await forgetPictures();
  app.on("before-quit", (event) => {
    if (isStopped) return;
    event.preventDefault(); // A write that has started ends first, and the clipboard goes back.
    isStopped = true;
    const limit = new Promise((done) => setTimeout(done, STOP_LIMIT_MS));
    const stopped = loop
      .then(() => Promise.all([orchestrator.stop(), discord.stop()]))
      .catch((error: unknown) => log(`stop: ${String(error)}`));
    // The settings have a limit of their own, so a slow answer of the API cannot cost the last choice.
    void Promise.race([stopped, limit])
      .then(() => settings.settled())
      .then(async () => {
        await forgetPictures();
        if (isLeaving) {
          // Last of all: from here on, the uninstaller is the one that writes the settings. An update would bring the app back.
          const problem = await shell.openPath(uninstaller());
          if (!problem) return;
          log(`uninstall: ${problem}`);
          app.relaunch();
          return;
        }
        if (!isWiping) return updates.finish();
        log.close();
        await session.defaultSession.clearStorageData();
        await session.defaultSession.clearCache();
        await wipeData(env.dataDir, { browser: false });
        // An answer that arrives now would write its file again.
        rmSync(join(env.dataDir, "cache"), { recursive: true, force: true });
        app.exit(0);
      })
      .finally(() => {
        shown.release();
        app.quit();
      });
  });
}

function start(work: () => Promise<void> | void): void {
  app
    .whenReady()
    .then(() => {
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      protocol.handle(PAGES_SCHEME, (request) => servePage(PAGES, request));
      return work();
    })
    .catch((error: unknown) => {
      dialog.showErrorBox("Hexed could not start", error instanceof Error ? error.message : String(error));
      app.exit(1);
    });
}

protocol.registerSchemesAsPrivileged([{ scheme: PAGES_SCHEME, privileges: { standard: true, secure: true } }]);
if (!app.isPackaged && process.argv.includes("--fixtures")) start(openSample);
else {
  // Before the lock and before "ready". Chromium has a "Cache" folder of its own, and Windows ignores case.
  const env = envNow();
  // With it, any program of this computer could drive the window. The copies for tests keep it.
  if (env.real) app.commandLine.removeSwitch("remote-debugging-port");
  if (env.real) app.commandLine.removeSwitch("remote-debugging-pipe");
  const isUninstall = process.argv.includes("--uninstall");
  // The folder of the app has to stay free, so that it can be deleted.
  const dataDir = isUninstall ? join(tmpdir(), "hexed-uninstall") : env.dataDir;
  mkdirSync(join(dataDir, "browser"), { recursive: true });
  app.setPath("userData", dataDir);
  app.setPath("sessionData", join(dataDir, "browser"));
  // A package has an ID of its own, and another one here would cost its icon and its notifications.
  // With the ID of the installer, the taskbar shows the icon of this program, and not a saved one.
  // A test has no part in it, or Windows could show the name and the icon of the test for the installed app.
  // The windows of the portable version have it by themselves (windows.ts). Its notifications come from the tray, and
  // without a shortcut for the ID, Windows takes their name from the program.
  if (env.real && !isPackage() && !portableFile) app.setAppUserModelId(WINDOWS_ID);
  if (isUninstall) start(() => runUninstall(env));
  else if (app.requestSingleInstanceLock()) {
    app.on("window-all-closed", () => undefined); // The app lives in the tray.
    const hardwareAcceleration = wantsHardwareAcceleration(dataDir);
    if (!hardwareAcceleration) app.disableHardwareAcceleration();
    start(() => run(hardwareAcceleration));
  } else app.quit();
}
