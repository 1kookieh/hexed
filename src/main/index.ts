import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { app, clipboard, ClipboardItem, dialog, Notification, protocol, safeStorage, session, shell } from "electron";
import { API_DAILY_SHARE, API_SHARE, DAILY_SPREAD_MIN } from "../core/config.ts";
import type { Action, BackupRow } from "../core/contract.ts";
import type { BrokerLabels, ModSource } from "../core/modPackage.ts";
import { isActive } from "../core/matchState.ts";
import { boardOf } from "../core/board.ts";
import { lobbyOf } from "../core/lobby.ts";
import { namedLike, playersOf } from "../core/players.ts";
import { profileOf } from "../core/profile.ts";
import { insightsOf } from "../core/insights.ts";
import { itemText, withGameWords } from "../core/itemText.ts";
import { matchHeroBuild } from "../core/present.ts";
import { type Mark, markOf } from "../core/rising.ts";
import { basesOf } from "../core/style.ts";
import type { Assets, BaseBuild, BaseResult, MatchBuild } from "../core/types.ts";
import { buildView, heroPage } from "../core/view.ts";
import { createApi } from "../data/api.ts";
import { computeBases } from "../data/bases.ts";
import { openBudget } from "../data/budget.ts";
import { ApiError, createClient, type Memory } from "../data/client.ts";
import { liveMode, liveRoster } from "../data/live.ts";
import { computeMatch } from "../data/matchups.ts";
import { cleanCache } from "../data/cleanup.ts";
import type { Crowd } from "../core/crowd.ts";
import crowdSample from "../core/crowd.json";
import type { Pool } from "../core/pool.ts";
import { PUBLISHED_VERSION } from "../core/saved.ts";
import { readPool, writePool } from "../data/pool.ts";
import { openPublished } from "../data/published.ts";
import { readLabels, writeLabels } from "../data/brokerLabels.ts";
import { loadBroker, loadCommunity, loadMarks, loadMeta, loadSpans, loadTiers } from "../data/meta.ts";
import { createBackups } from "../game/files.ts";
import { restoreSettings, type SettingsContext, shrinkLaunchCopies } from "../game/gameSettings.ts";
import { loadHeroNames, readHeroNames } from "../game/heroNames.ts";
import { labelsOf, labelWords, loadGameWords, loadOfferNames, type OfferNames, withNames } from "../game/offerNames.ts";
import { installMod, listMods, ModOutdatedError, removeMod, repairMod } from "../game/mod.ts";
import {
  APP_ID,
  buildCacheFile,
  findCitadel,
  type Installation,
  launchOptionsFile,
  locate,
  type Processes,
  windowsProcesses,
} from "../game/steam.ts";
import modScript from "../../mod/match_build.js?raw";
import { createLease } from "./clipboard.ts";
import { type AppEnv, assertSandboxed, resolveEnv } from "./env.ts";
import { DIAGNOSIS_LINES, diagnosisOf } from "./diagnosis.ts";
import { registerIpc } from "./ipc.ts";
import { openLog } from "./log.ts";
import { loadRecord } from "../data/player.ts";
import { PAGES_SCHEME, servePage } from "./pages.ts";
import { createOrchestrator } from "./orchestrator.ts";
import { historyRows, screenState, viewOf } from "./screen.ts";
import { runSetup } from "./setup.ts";
import { openHistory, openSettings, readBases, wantsHardwareAcceleration, withoutTexts, writeBases } from "./store.ts";
import { hasChanges, undoAll } from "./undo.ts";
import { uninstall } from "./uninstall.ts";
import { createUpdates, isInstalled } from "./updates.ts";
import { wipeData } from "./wipe.ts";
import { createAnnouncer } from "./announce.ts";
import { createDiscord } from "./discord.ts";
import { createTeller } from "./presence.ts";
import { createWindows, openSample, type Windows } from "./windows.ts";
import { type LanguageCode, languageFor, plural, speak, spoken, t } from "../core/text.ts";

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
const PAGES = join(import.meta.dirname, "../renderer");
const CLEAN_EVERY_MS = 24 * 3_600_000;
const LINKS = {
  privacy: "https://github.com/1kookieh/hexed/blob/main/PRIVACY.md",
  "api-privacy": "https://deadlock-api.com/data-privacy",
} as const;
/** The "Hexed" application of Discord. It is public, as in every app with Rich Presence. Empty, nothing is sent. */
const DISCORD_ID = "";
/** The name of the entry in the Run key of Windows, since the first version. The uninstaller deletes it too. */
const STARTUP_NAME = "electron.app.Hexed";

/** Outside the installed app, the file "<steam>/deadlock.exe.running" stands for the program. */
const processesOf = (env: AppEnv): Processes =>
  env.real
    ? windowsProcesses
    : {
        isRunning: (name) =>
          readFile(join(env.steamRoot ?? "", `${name}.running`)).then(
            () => true,
            () => false,
          ),
      };

async function findIn(env: AppEnv, chosenDir: string | null, accountId: number | null): Promise<Installation> {
  const gameDir = env.gameDir ?? chosenDir;
  const installation = await locate({
    ...(env.steamRoot ? { steamRoot: env.steamRoot } : {}),
    ...(gameDir ? { gameDir } : {}),
    ...(accountId ? { accountId } : {}),
  });
  // A sandbox can still point to the real library through libraryfolders.vdf or a link.
  if (!env.real) {
    const { steam, citadel } = installation;
    assertSandboxed(steam, citadel, buildCacheFile(installation), launchOptionsFile(installation));
  }
  return installation;
}

// The portable copy unpacks itself into a folder that goes away when it closes.
const program = process.env.PORTABLE_EXECUTABLE_FILE ?? process.execPath;
/** It never stops the app from opening or from closing. */
const forgetPictures = (): Promise<void> =>
  session.defaultSession
    .clearData({ dataTypes: ["cache"], origins: ["https://avatars.steamstatic.com"] })
    .catch(() => undefined);

function startupOf(env: AppEnv): (on: boolean) => void {
  return (on) => {
    if (env.real) app.setLoginItemSettings({ name: STARTUP_NAME, openAtLogin: on, path: program, args: ["--hidden"] });
  };
}
const modWith = (labels: BrokerLabels | null): ModSource => ({
  script: modScript,
  version: app.getVersion(),
  labels,
});

const firstLanguage = (): { language: LanguageCode; installer: string } => ({
  language: languageFor(app.getPreferredSystemLanguages()),
  installer: join(dirname(process.execPath), "language.txt"),
});

/** The questions of the uninstaller. Nothing else of the app runs. */
async function runUninstall(env: AppEnv): Promise<void> {
  const settings = await openSettings(env.dataDir, undefined, firstLanguage());
  await speak(settings.value.language).catch(() => undefined);
  const { gameDir, accountId } = settings.value;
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
        installation: await findIn(env, gameDir, accountId),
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
  const env = resolveEnv(process.env, { packaged: app.isPackaged, appData: app.getPath("appData") });
  /** What only this computer knows and no text may show. It grows as the app starts. */
  let known = (): readonly string[] => [];
  const words = (): string[] => [userInfo().username, ...known()];
  const log = openLog(join(env.dataDir, "logs"), env.now, words);

  // Without these, one forgotten error closes the app or opens a dialog of Electron over the game.
  process.on("uncaughtException", (error) => log(`uncaught: ${error.stack ?? String(error)}`));
  process.on("unhandledRejection", (reason) => log(`unhandled: ${String(reason)}`));

  const processes = processesOf(env);
  const find = (accountId: number | null): Promise<Installation> => findIn(env, settings.value.gameDir, accountId);

  const [settings, history, savedBases] = await Promise.all([
    openSettings(env.dataDir, log, firstLanguage()),
    openHistory(env.dataDir),
    readBases(env.dataDir),
  ]);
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
  if (settings.value.startWithWindows && isInstalled() && !opensThis()) setStartup(true);
  /** What versions up to 1.5.0 left, one time, and then each day what is over its time. */
  async function cleanUp(): Promise<void> {
    const isFirst = !settings.value.cleaned;
    if (isFirst) {
      const accounts = await shrinkLaunchCopies(backups);
      await settings.update({ condebugAdded: [...new Set([...settings.value.condebugAdded, ...accounts])] });
    }
    await backups.prune();
    await cleanCache(cacheDir, env.now(), isFirst);
    if (isFirst) await settings.update({ cleaned: true });
  }
  const quietlyClean = (): void => void cleanUp().catch((error: unknown) => log(`cleanup: ${String(error)}`));
  // Before the setup can make a copy of its own.
  await cleanUp().catch((error: unknown) => log(`cleanup: ${String(error)}`));
  setInterval(quietlyClean, CLEAN_EVERY_MS).unref();

  const labelsFile = join(env.dataDir, "broker.json");
  const savedLabels = await readLabels(labelsFile);
  // The names and the numbers are the same in every language.
  let mod = modWith(savedLabels && { ...savedLabels, words: labelWords() });
  let offerNames: { offers: Assets["offers"]; names: OfferNames } | null = null;
  /** The items of the event with the names that the game gives them. */
  async function eventAssets(): Promise<Assets | null> {
    const { assets } = orchestrator.state;
    const citadel = orchestrator.installation?.citadel;
    if (!assets?.offers || !citadel) return assets;
    if (offerNames?.offers !== assets.offers)
      offerNames = { offers: assets.offers, names: await loadOfferNames(citadel, assets.offers, spoken().game) };
    return withNames(assets, offerNames.names);
  }
  /** What the mod shows in the window of the Broker. It changes with the daily run, and ends with the event. */
  async function refreshLabels(request: { minBadge: number; now: number }): Promise<void> {
    const assets = await eventAssets();
    const citadel = orchestrator.installation?.citadel;
    if (!assets || !citadel || !settings.value.modWanted) return;
    const isOn = settings.value.brokerLabels;
    const marks = isOn ? await loadMarks(daily, assets, request) : null;
    if (isOn && !marks && assets.offers) return; // An event without picks yet. The labels only leave when the event ends.
    const labels = marks && offerNames ? labelsOf(assets, offerNames.names, await readHeroNames(citadel), marks) : null;
    if (useMod(modWith(labels))) await writeLabels(labelsFile, labels);
  }
  /** False when the mod is already like this. A new one goes in when the game is closed. */
  function useMod(next: ModSource): boolean {
    if (isDeepStrictEqual(next, mod)) return false;
    mod = next;
    orchestrator.modChanged();
    return true;
  }
  /** Call it inside "exclusive". */
  async function putMod(context: SettingsContext): Promise<string> {
    const { file, lineAdded, others } = await installMod(context, mod);
    // The first installation is the one that knows: later ones find the line already there.
    if (lineAdded) await settings.update({ addonsLineAdded: true });
    const placed = t("The mod is in the game as {file}, a name that was free.", { file });
    if (others === 0) return placed;
    return `${placed} ${plural(others, "It does not touch your other mod.", "It does not touch your other {n} mods.")}`;
  }

  let windows: Windows | null = null;
  const announce = createAnnouncer({
    now: () => env.now(),
    settings: () => settings.value,
    reveal: () => windows?.reveal(),
    notify({ silent }) {
      if (!Notification.isSupported()) return;
      const { match, status } = screen();
      const note = new Notification({ title: match?.build?.title ?? "Hexed", body: status, silent });
      note.on("click", () => windows?.open());
      note.show();
    },
  });
  const discord = createDiscord({
    // A test never speaks to the Discord of who runs it.
    clientId: env.real ? DISCORD_ID : "",
    icon: { url: "https://raw.githubusercontent.com/1kookieh/hexed/main/docs/images/icon.png", text: "Hexed" },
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
        await refreshLabels(request).catch((error: unknown) => log(`broker labels: ${String(error)}`));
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
    async repairMod(installation) {
      try {
        const { lineAdded } = await repairMod({ installation, backups, processes }, mod);
        if (lineAdded) await settings.update({ addonsLineAdded: true });
      } catch (error) {
        if (!(error instanceof ModOutdatedError)) throw error;
        orchestrator.notify({ id: "mod-outdated", tone: "warning", text: error.message });
      }
    },
    onState({ match, startedAt }) {
      windows?.apply(screen());
      announce(match, startedAt);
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

  async function act(action: Action): Promise<string> {
    switch (action.type) {
      case "setup": {
        const context = { orchestrator, settings, processes, backups, locate: find, installMod: putMod, setStartup };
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
      case "account":
        await settings.update({ accountId: action.accountId });
        orchestrator.settingsChanged();
        return t("Account chosen.");
      case "settings":
        await settings.update(action.settings);
        if (action.settings.startWithWindows !== undefined) setStartup(action.settings.startWithWindows);
        if (action.settings.language !== undefined)
          await settings.update({ setupSteps: withoutTexts(settings.value.setupSteps) });
        teller.update(orchestrator.state);
        orchestrator.settingsChanged();
        if (action.settings.brokerLabels !== undefined) {
          const { minBadge } = orchestrator.state.bases ?? settings.value;
          const request = { minBadge, now: Math.floor(env.now() / 1000) };
          void refreshLabels(request).catch((error: unknown) => log(`broker labels: ${String(error)}`));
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
        await orchestrator.copyMatch(action.style);
        return copied();
      case "copy-base":
        await orchestrator.copyBase(action.heroId, action.style);
        return copied();
      case "copy-plan": {
        const { assets } = orchestrator.state;
        if (!planned || !assets) throw new Error(t("Choose a hero and a team first."));
        const all = [planned, ...(planned.others ?? [])];
        const wanted = all.find(({ base }) => base.style.key === action.style) ?? planned;
        await orchestrator.copyBuild(matchHeroBuild(wanted, assets));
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
        await shell.openExternal(`steam://rungameid/${APP_ID}`);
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
        return t("Saved. Your next match uses this build.");
      case "rebuild":
        orchestrator.rebuildMatch();
        return t("Calculating again.");
      case "update-bases":
        orchestrator.updateBases();
        return t("Updating the builds.");
      case "mod": {
        const { installation } = orchestrator;
        if (!installation) throw new Error(t("Deadlock was not found yet."));
        const context = { installation, backups, processes };
        return orchestrator.exclusive(async () => {
          if (action.install) {
            const text = await putMod(context);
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
          if (!gameDir) return t("Deadlock is not in that folder, so nothing changed. Choose the one named Deadlock.");
          if (!env.real) assertSandboxed(gameDir);
        }
        const answer = gameDir ? t("This is the game folder now.") : t("Finding the folder through Steam.");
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
        return t("Everything that Hexed changed in the game is undone.");
      }
      case "delete-data":
        if (hasChanges(settings.value)) throw new Error(t("Hexed is still in the game. Undo everything first."));
        setStartup(false);
        isWiping = true;
        app.quit();
        return "";
      case "save-diagnosis": {
        const { canceled, filePath } = await dialog.showSaveDialog(shown.main, {
          title: t("Save the report"),
          defaultPath: join(app.getPath("documents"), "hexed-report.txt"),
        });
        if (canceled || !filePath) return "";
        await writeFile(filePath, report);
        return t("The report is saved.");
      }
      case "open-link":
        await shell.openExternal(LINKS[action.to]);
        return t("The page is open in your browser.");
      case "pause":
        await orchestrator.setPaused(action.paused);
        return action.paused ? t("Paused.") : t("Working again.");
      case "window":
        shown.control(action.step);
        return "";
      case "open":
        shown.open(action.place);
        return "";
      case "quit":
        app.quit();
        return "";
      case "dismiss":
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
    },
  );
  windows = shown;
  app.on("second-instance", () => shown.open());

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
        const community = await loadCommunity(api, request).catch((error: unknown) => {
          log(`community: ${String(error)}`);
          return [];
        });
        // The list above already asked for the builds.
        spans ??= await loadSpans(api, request.now).catch(() => null);
        const now = marksNow();
        const marks = builds.map((build) => now.get(build) ?? null);
        const views = builds.map((build) => viewOf(build, assets));
        return heroPage(heroId, { assets, meta, community, bases: views, marks });
      },
      async broker(request) {
        const assets = await eventAssets();
        if (!assets) return null;
        return loadBroker(api, assets, { ...request, now: Math.floor(env.now() / 1000) }).catch((error: unknown) => {
          log(`broker: ${String(error)}`);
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
      async tiers({ heroId, patch }) {
        const { assets, bases } = orchestrator.state;
        if (!assets) return null;
        const { minBadge } = bases ?? settings.value;
        return loadTiers(api, assets, { heroId, minBadge, patch, now: Math.floor(env.now() / 1000) }).catch(
          (error: unknown) => {
            log(`tiers: ${String(error)}`);
            return null;
          },
        );
      },
      insights() {
        const { assets, bases, meta, metaKey } = orchestrator.state;
        if (!assets) return { items: [], duels: [], scope: null };
        const key = `${bases?.updatedAt} ${metaKey}`;
        if (insights?.key !== key)
          insights = { key, value: insightsOf(assets, { meta, bases: bases?.results ?? [], pool }) };
        return insights.value;
      },
      async profile({ accountId: other, refresh = false }) {
        const { assets } = orchestrator.state;
        const me = orchestrator.installation?.accountId;
        const accountId = other ?? me;
        if (!assets || !accountId) return null;
        const source = accountId === me ? api : others;
        // Without the matches there is no profile. The rank and the name are extras.
        const missing = (error: unknown): null => {
          log(`profile: ${error instanceof ApiError ? error.kind : "failed"}`);
          return null;
        };
        const isMe = accountId === me;
        const [record, seasons, people, crowd] = await Promise.all([
          loadRecord(source, accountId, { isMe, refresh, onError: missing }),
          api.seasons().catch(missing),
          // Steam knows a new picture at once, and the service only when somebody asks it to look again.
          source
            .profiles([accountId], { live: isMe, fresh: isMe && refresh })
            .catch(() => source.profiles([accountId]))
            .catch(missing),
          published.crowd(),
        ]);
        const person = record?.isHidden ? null : people?.get(accountId);
        return (
          record &&
          profileOf(assets, {
            ...{ person: person ? { name: person.name, image: person.image } : null, seasons: seasons ?? [] },
            crowd: crowd ?? (crowdSample as Crowd),
            ...record,
          })
        );
      },
      async board({ matchId, accountId = orchestrator.installation?.accountId ?? 0 }) {
        const { assets } = orchestrator.state;
        if (!assets) return null;
        const missing = (error: unknown): null => {
          log(`board: ${error instanceof ApiError ? error.kind : "failed"}`);
          return null;
        };
        const match = await others.endedMatch(matchId).catch(missing);
        if (!match) return null;
        const ids = match.players.flatMap((player) => player.accountId ?? []);
        // Names and ranks are extras: the numbers show up without them.
        const [people, badges] = await Promise.all([
          others.profiles(ids).catch(missing),
          others.badges(ids).catch(missing),
        ]);
        return boardOf(assets, match, { accountId, people, badges });
      },
      async players(text) {
        const { assets } = orchestrator.state;
        if (!assets) return null;
        // The text of the search stays out of the log.
        const missing = (error: unknown): null => {
          log(`players: ${error instanceof ApiError ? error.kind : "failed"}`);
          return null;
        };
        const found = await others.findPlayers(text).catch(missing);
        if (!found) return null;
        const named = namedLike(text, found);
        // Without the ranks there is no order, so the search did not work.
        const badges = await others.badges(named.map(({ accountId }) => accountId)).catch(missing);
        return badges && playersOf(assets, named, badges);
      },
      async lobby() {
        const { assets, players, party, allies } = orchestrator.state;
        const me = orchestrator.installation?.accountId;
        if (!assets || !me || (!players && party.length === 0)) return null;
        const ids = players ? players.flatMap(({ accountId }) => accountId ?? []) : [...party, ...allies];
        // Names and ranks are extras: the heroes show up without them.
        const missing = (error: unknown): null => {
          log(`lobby: ${error instanceof ApiError ? error.kind : "failed"}`);
          return null;
        };
        const [people, badges] = await Promise.all([
          others.profiles(ids).catch(missing),
          others.badges(ids).catch(missing),
        ]);
        return lobbyOf(assets, { me, players, party, allies, people, badges });
      },
      async plan({ heroId, enemies }) {
        const { assets } = orchestrator.state;
        const others = [...new Set(enemies)].filter((id) => id !== heroId);
        const turn = ++plans;
        const build = await orchestrator.plan({ heroId, enemies: others, laneEnemies: [] });
        if (!assets) throw new Error(t("The heroes are not loaded yet."));
        // A slow answer for a team that is no longer on the screen must not be the one to copy.
        if (turn === plans) planned = build;
        return buildView(build, assets);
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
  const env = resolveEnv(process.env, { packaged: app.isPackaged, appData: app.getPath("appData") });
  // With it, any program of this computer could drive the window. The copies for tests keep it.
  if (env.real) app.commandLine.removeSwitch("remote-debugging-port");
  if (env.real) app.commandLine.removeSwitch("remote-debugging-pipe");
  const isUninstall = process.argv.includes("--uninstall");
  // The folder of the app has to stay free, so that it can be deleted.
  const dataDir = isUninstall ? join(tmpdir(), "hexed-uninstall") : env.dataDir;
  mkdirSync(join(dataDir, "browser"), { recursive: true });
  app.setPath("userData", dataDir);
  app.setPath("sessionData", join(dataDir, "browser"));
  // The same as the "appId" of the installer: with it, the taskbar shows the icon of this program, and not a saved one.
  app.setAppUserModelId("io.github.1kookieh.hexed");
  if (isUninstall) start(() => runUninstall(env));
  else if (app.requestSingleInstanceLock()) {
    app.on("window-all-closed", () => undefined); // The app lives in the tray.
    const hardwareAcceleration = wantsHardwareAcceleration(dataDir);
    if (!hardwareAcceleration) app.disableHardwareAcceleration();
    start(() => run(hardwareAcceleration));
  } else app.quit();
}
