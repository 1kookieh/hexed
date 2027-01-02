/**
 * Decides what is missing and starts it. It keeps no list of pending work: every tick compares the state
 * with what should exist, so a replayed log, a restart or a failure all end in the same place.
 * No Electron here, so tests drive it with a fake clock.
 */
import type { Notice, SetupStep } from "../core/contract.ts";
import type { LivePlayer } from "../core/lobby.ts";
import { BASE_RULES, BUILD_SHAPE } from "../core/saved.ts";
import { type LogEvent, lineTime, parseLogLine } from "../core/logParser.ts";
import {
  idle,
  isActive,
  isComplete,
  type MatchEvent,
  type MatchState,
  needsBuild,
  nextState,
  rosterDeadline,
  shouldPaste,
  STORE_CLOSED,
  laneKey,
} from "../core/matchState.ts";
import {
  BADGE_LOWEST,
  DAILY_HOUR,
  LANE_UNTIL_MS,
  LEASE_MS,
  UNSEEN_MS,
  LIVE_AFTER_CLOCK_MS,
  LIVE_AFTER_FOUND_MS,
  LIVE_STOP_MS,
  LOBBY_TO_CLOCK_MS,
  LOGIN_SETTLE_MS,
  MAX_BASE_TRIES,
  MAX_CLOUD_STRIKES,
  MAX_DATA_AGE_MS,
  PUBLISHED_CHECK_MS,
  PUBLISHED_KEEP_MS,
  PROCESS_CHECK_MS,
  RANK_QUIET_MS,
  RETRY_MS,
  SETTLE_MS,
  WANT_FRESH_MS,
} from "../core/config.ts";
import { encodeBuildCode } from "../core/buildCode.ts";
import type { HeroBuild } from "../core/heroBuild.ts";
import { hideoutHero, openPresence, presenceAfter } from "../core/presence.ts";
import { pastedKey } from "../core/buildCache.ts";
import { strongEnemies } from "../core/strong.ts";
import { baseHeroBuild, baseName, CODE_ID, matchHeroBuild, seedHeroBuild, styleInName } from "../core/present.ts";
import { allOf, basesOf, chosenBase, mainSlotOf, slotKey } from "../core/style.ts";
import {
  type Assets,
  type BaseBuild,
  type BaseResult,
  type Item,
  type MatchBuild,
  type Meta,
  PHASES,
  type Roster,
} from "../core/types.ts";
import type { BaseRequest } from "../data/bases.ts";
import type { LiveTeams } from "../data/live.ts";
import type { MatchRequest } from "../data/matchups.ts";
import { installBases, installedKeys, type InstallTarget, removeBuilds, restoreBuilds } from "../game/baseInstaller.ts";
import type { Backups } from "../game/files.ts";
import type { HeroIdOf } from "../game/heroNames.ts";
import { createLogTail, type LogTail } from "../game/logTail.ts";
import { readDefaultBuilds } from "../game/mod.ts";
import { buildCacheFile, consoleLogFile, type Installation, type Processes } from "../game/steam.ts";
import type { ClipboardLease } from "./clipboard.ts";
import {
  type BasesFile,
  FILL_VERSION,
  fillFromLowerRanks,
  type History,
  type MatchRecord,
  mergeBases,
  type SettingsStore,
} from "./store.ts";
import { spoken, spokenNames, t as say } from "../core/text.ts";

/** "off" until "Set up everything" ends once, and again after "Remove" or "Restore backup". */
export type InstallStatus = "off" | "pending" | "waiting-game" | "installed" | "missing-file" | "conflict" | "failed";

/** Everything the screens are drawn from. src/main/screen.ts turns it into texts and images. */
export interface CoreState {
  paused: boolean;
  gameRunning: boolean;
  installation: Installation | null;
  locateError: string | null;
  match: MatchState;
  startedAt: number;
  modVersion: string | null;
  /** Accounts in the party, the local player included. Only those that came in after the player are known. */
  party: readonly number[];
  /** Teammates of the last match of this party. Friends among them were in the party before the player. */
  allies: readonly number[];
  /** The 12 players of the match, or null while they are not known. */
  players: readonly LivePlayer[] | null;
  bases: BasesFile | null;
  /** Progress of the daily calculation while it runs. */
  updating: { done: number; total: number } | null;
  /** The last rank whose published builds were asked for. */
  checkedRank: number;
  /** The rank that the screens speak of: the chosen one, but the last one while the chosen one loads. */
  shownRank: number;
  /** The builds in the open game are still of the rank before. */
  oldRankInGame: boolean;
  assets: Assets | null;
  /** Numbers of every hero, for the screens. Null until they arrive. */
  meta: Meta | null;
  /** Changes with every new "meta". */
  metaKey: string;
  install: InstallStatus;
  setup: { running: boolean; steps: SetupStep[] };
  notices: Notice[];
}

export interface DataPort {
  /** fresh waits for new data instead of answering with an expired cache. */
  assets(fresh: boolean): Promise<{ assets: Assets; at: number; stale: boolean }>;
  bases(assets: Assets, request: BaseRequest): Promise<BaseResult[]>;
  /** The bases that the project calculated today for everybody. Null without recent ones for this rank. */
  published(minBadge: number): Promise<{ at: number; results: BaseResult[]; lower?: BaseResult[][] } | null>;
  meta(request: { minBadge: number; now: number }): Promise<Meta>;
  match(assets: Assets, request: MatchRequest): Promise<MatchBuild>;
  roster(matchId: string, accountId: number, signal: AbortSignal): Promise<LiveTeams>;
}

export interface OrchestratorDeps {
  now: () => number;
  locate(): Promise<Installation>;
  processes: Processes;
  data: DataPort;
  settings: SettingsStore;
  history: History;
  bases: { initial: BasesFile | null; save(bases: BasesFile): Promise<void> };
  backups: Backups;
  clipboard: ClipboardLease;
  /** Hero ID for the text that the mod wrote: an ID, or a name in the language of the client. */
  loadHeroNames(citadel: string): Promise<HeroIdOf>;
  /** Puts the gameinfo.gi line and the current VPK back. Runs only with the game closed. */
  repairMod(installation: Installation): Promise<void>;
  /** A number that changes when Steam updates the game, or null when it is not known. */
  gameStamp(citadel: string): Promise<number | null>;
  /** A number that changes when somebody signs in to Steam, or null when it is not known. */
  loginStamp(steam: string): Promise<number | null>;
  /** Whether the game writes its log for the account. Null when it is not known. */
  hasLog(installation: Installation): Promise<boolean | null>;
  onState(state: CoreState): void;
  /** Every line of the log with its time, and null when the game starts a new one. */
  onLine?(line: string | null, at: number): void;
  log(message: string): void;
}

export interface Orchestrator {
  readonly state: CoreState;
  readonly installation: Installation | null;
  /** One round: programs, new log lines, then the work that is missing. Never run two at once. */
  tick(): Promise<void>;
  /** Waits for the jobs that are running. Tests use it; so does the exit. */
  settle(): Promise<void>;
  /** Gives the clipboard back and lets a write that has started finish. */
  stop(): Promise<void>;
  /** Runs one write to Steam or game files at a time. Setup and mod removal go through here too. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  copyMatch(): Promise<void>;
  copyBase(heroId: number, style: string): Promise<void>;
  /** The build against any team, without a match. It changes nothing. */
  plan(roster: Roster): Promise<MatchBuild>;
  /** Puts any build in the clipboard, for the paste button of the game. */
  copyBuild(build: HeroBuild): Promise<void>;
  /** Style slot that the match build of the hero starts from. During a match with the hero, the build is made again. */
  setStyle(heroId: number, style: string): Promise<void>;
  rebuildMatch(): void;
  enableInstall(): Promise<void>;
  removeBuilds(): Promise<void>;
  restoreBackup(id: string): Promise<void>;
  setPaused(on: boolean): Promise<void>;
  setSetup(setup: CoreState["setup"]): void;
  /** Call it after settings change: finds Steam again when the account is another one. */
  settingsChanged(): void;
  /** The package of the mod is another one. It goes in when the game is closed. */
  modChanged(): void;
  notify(notice: Notice): void;
  dismiss(id: string): void;
}

/** The day whose bases should be in use, as "2026-12-23". It changes at DAILY_HOUR, local time. */
function basesDay(at: number): string {
  const date = new Date(at);
  date.setHours(date.getHours() - DAILY_HOUR);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

type Team = Extract<LogEvent, { type: "team" }>;
type Souls = Extract<LogEvent, { type: "souls" }>;
const teamKey = (team: Team | null): string => (team ? JSON.stringify([team.me, team.enemies, team.total]) : "");
const clockOf = ({ clockAt, foundAt }: MatchState): number => clockAt ?? foundAt + LOBBY_TO_CLOCK_MS;
/** What the player buys, in order, without the texts. */
const itemsOf = ({ path }: MatchBuild): number[][] => PHASES.map((phase) => path[phase].map(({ itemId }) => itemId));
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  const { now, settings, history, data, clipboard } = deps;
  let match: MatchState = idle;
  let startedAt = 0;
  let builtAt = 0;
  /** The player chose another build for the hero of this match, and it is not made yet. */
  /** The player chose another style, or another rank, whose build can have the same style. */
  let styleDue: boolean | "rank" = false;
  let bases = deps.bases.initial;
  let assets: Assets | null = null;
  let meta: Meta | null = null;
  let metaFor = "";
  let installation: Installation | null = null;
  let locateError: string | null = null;
  let tail: LogTail | null = null;
  let modVersion: string | null = null;
  let team: Team | null = null;
  /** The last reading of the souls in this match, and the build that has already seen it. */
  let souls: Souls | null = null;
  let soulsDone: readonly [Souls, MatchBuild] | null = null;
  /** The hero of this match is in the map, so the store of the game is of that hero. */
  let mapReady = false;
  /** The mod asked with the store closed at this time, and the build that was already offered that way. */
  let earlyAt = 0;
  let earlyBuild: MatchBuild | null = null;
  /** Lane of the live roster, for when the mod does not tell it. */
  let liveLane: readonly number[] = [];
  /** The teams whose lane the build in the game has already seen. */
  let laneDone: Roster | null = null;
  let party: readonly number[] = [];
  let allies: readonly number[] = [];
  let players: readonly LivePlayer[] | null = null;
  let heroIdOf: HeroIdOf | null = null;
  let unknownNames = "";
  /** Teams on the scoreboard before this match: it can still show them for a while, so they never count for it. */
  let oldTeam = "";
  let gameStamp: number | null = null;
  let loginStamp: number | null = null;
  let loginUntil = 0;
  /** Somebody else may be signed in to Steam now. */
  let accountDue = false;
  let gameRunning: boolean | null = null; // Unknown until the first check: nothing is written on a guess.
  let checkedAt = -Infinity;
  /** The game wrote to its log after the last check, so it was open. */
  let hasNewLines = false;
  let lastLineAt = 0;
  let settleUntil = 0;
  let playedSinceInstall = false;
  let installDue = true;
  let modDue = true;
  /** The chosen folder that the last search started from. */
  let usedGameDir = settings.value.gameDir;
  /** What the last call of settingsChanged saw. */
  let { keepSelected: usedKeep, minBadge: usedRank } = settings.value;
  /** Rank of the bases in the game, known since the player chose another one, and of the ones that went in since. */
  let rankInGame: number | null = null;
  const pastedRanks = new Map<string, number>();
  const baseFailures = new Map<string, number>();
  /** Where the player is, as the log tells it. */
  let presence = openPresence(0);
  /** The store is open in the Hideout, with this hero. */
  let baseAsked: { hero: string | null; at: number } | null = null;
  /** The clipboard has this base, and not a match build. */
  let baseLoan: { key: string; minBadge: number } | null = null;
  /** The last request for a base, and the one that the code in the clipboard answers. */
  let [lastBaseAsk, baseFor] = [0, 0];
  let installStatus: InstallStatus = "pending";
  let progress = { done: 0, total: 0 };
  let lentFor = 0;
  let lentAt = 0; // The last code of the loan.
  let loanAt = 0; // The first one.
  let isEarlyLoan = false;
  let codeAt = 0; // In the last code, in seconds. It only grows, so no two codes are the same.
  let stopping = false;
  let setup: CoreState["setup"] = { running: false, steps: settings.value.setupSteps };
  let notices: Notice[] = [];
  let dirty = true;
  let matchAbort = new AbortController();

  // ---- jobs: at most one per name, and a wait after a failure so that a tick never becomes a hot loop

  const jobs = new Map<string, Promise<void>>();
  const waitUntil = new Map<string, number>();
  /** The last failure of each job: one that repeats every minute is worth one line. */
  const failures = new Map<string, string>();
  function start(name: string, retryMs: number, work: () => Promise<void>): void {
    if (stopping || jobs.has(name) || now() < (waitUntil.get(name) ?? 0)) return;
    const job = work()
      .catch((error: unknown) => {
        waitUntil.set(name, now() + retryMs);
        if (failures.get(name) !== messageOf(error)) deps.log(`${name}: ${messageOf(error)}`);
        failures.set(name, messageOf(error));
      })
      .finally(() => {
        jobs.delete(name);
        dirty = true;
        // The numbers of a rank come right after its builds, and then the screens. A round can be two seconds away.
        if (stopping || (name !== "bases" && name !== "meta")) return;
        startNumbers(now());
        publish();
      });
    jobs.set(name, job);
    dirty = true;
  }

  let lastSave: Promise<void> = Promise.resolve();
  let lastWrite: Promise<unknown> = Promise.resolve();
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (stopping) return Promise.reject(new Error("Hexed is closing"));
    const next = lastWrite.then(work, work);
    lastWrite = next.catch(() => undefined);
    return next;
  }

  function notify(notice: Notice): void {
    notices = [...notices.filter(({ id }) => id !== notice.id), notice];
    dirty = true;
  }

  function dismiss(id: string): void {
    notices = notices.filter((notice) => notice.id !== id);
    dirty = true;
  }

  const itemsById = ({ items }: Assets): Map<number, Item> => new Map(items.map((item) => [item.id, item]));

  // ---- match

  function dispatch(event: MatchEvent, at: number): void {
    const before = match;
    match = nextState(match, event, at);
    if (match === before) return;
    dirty = true;
    if (match.matchId !== before.matchId) {
      styleDue = false;
      souls = null;
      startedAt = at;
      players = null;
      matchAbort.abort();
      matchAbort = new AbortController();
    }
    if (match.build !== before.build && event.type !== "restored") builtAt = at;
    if (!isActive(match)) matchAbort.abort();
    record(match.status === "ended" && before.status !== "ended" ? at : null);
  }

  /** The file exists from the moment there is a build, so a crash in the middle of a match loses nothing. */
  function record(endedAt: number | null): void {
    const { matchId, build, delivery } = match;
    if (!matchId || !build) return;
    const entry: MatchRecord = {
      matchId,
      startedAt,
      builtAt,
      endedAt: endedAt ?? (isActive(match) ? null : (history.get(matchId)?.endedAt ?? null)),
      delivery,
      build,
    };
    lastSave = history.save(entry).catch((error: unknown) => {
      notify({
        id: "history",
        tone: "warning",
        text: say("This match was not saved: {error}", { error: messageOf(error) }),
      });
    });
  }

  function applyLine(line: string, fallback: number): number {
    const event = parseLogLine(line);
    const at = lineTime(line, now()) ?? fallback;
    if (!event || event.type === "party-size") return at; // Only Discord needs the size.
    if (event.type === "mod-loaded") modVersion = event.version;
    else if (event.type === "team") team = event;
    else if (event.type === "souls") souls = event;
    else if (event.type === "map-ready") mapReady = true;
    else if (event.type === "want-early") earlyAt = at;
    else if (event.type === "early-failed") {
      earlyAt = 0;
      void clipboard.giveBack().catch((error: unknown) => deps.log(`clipboard: ${messageOf(error)}`));
      if (now() - at < WANT_FRESH_MS) deps.log(`import with the store closed: ${event.reason}`);
    } else if (event.type === "party-closed") party = allies = [];
    else if (event.type === "party") {
      const { joined, accountId } = event;
      const isMe = accountId === installation?.accountId;
      allies = isMe ? [] : allies.filter((id) => id !== accountId);
      if (isMe) party = joined ? [accountId] : [];
      else party = [...party.filter((id) => id !== accountId), ...(joined ? [accountId] : [])];
    } else if (event.type === "match-created" && event.matchId !== match.matchId) {
      oldTeam = teamKey(team);
      team = null;
      mapReady = false;
      earlyBuild = null;
      liveLane = [];
      laneDone = null;
      dispatch(event, at);
      const saved = history.get(event.matchId);
      if (saved) {
        ({ startedAt, builtAt } = saved);
        dispatch({ type: "restored", build: saved.build, delivery: saved.delivery }, at);
      }
    } else if (event.type === "chose") {
      // The log is read again from the start after a restart, and an old choice must not undo a newer one of the app.
      if (now() - at < WANT_FRESH_MS) chooseInGame(event.name);
    } else if (event.type === "want-base") {
      baseAsked = { hero: event.hero, at };
      lastBaseAsk = at;
    } else if (event.type === "base-done") {
      // Without a loan it is an old line, or an answer that came too late.
      // The clipboard can have a match build by then, and that one stays.
      if (baseLoan) {
        endBaseLoan(event.ok ? "" : event.reason);
        void clipboard.giveBack().catch((error: unknown) => deps.log(`clipboard: ${messageOf(error)}`));
      }
    } else if (event.type === "import-done") {
      void clipboard.giveBack().catch((error: unknown) => deps.log(`clipboard: ${messageOf(error)}`));
      // In a replay, an answer from before "Rebuild" speaks of the build that was replaced. The log has whole seconds.
      // An old failure says nothing about now: a new attempt is free after a restart.
      const isFresh = now() - at < WANT_FRESH_MS;
      if (at >= Math.floor(builtAt / 1000) * 1000 && (event.ok || isFresh)) dispatch(event, at);
      if (!event.ok && isFresh) deps.log(`import: ${event.reason}`);
    } else dispatch(event, at);
    dirty = true;
    return at;
  }

  /** The mod answered, or never did. */
  function endBaseLoan(failure: string): void {
    if (!baseLoan) return;
    const { key, minBadge } = baseLoan;
    baseLoan = baseAsked = null;
    if (!failure) pastedRanks.set(key, minBadge);
    else if (failure !== STORE_CLOSED) baseFailures.set(key, (baseFailures.get(key) ?? 0) + 1);
    deps.log(`base in the Hideout: ${failure || "saved"}`);
  }

  /**
   * After a change of rank, the next base of the hero in the open store that the game still has of the rank before. The
   * game only reads its file when it opens, so the mod pastes these, and the file gets all of them when the game closes.
   */
  function dueBase(t: number): { key: string; base: BaseBuild } | null {
    const { autoInstall, cloudStrikes } = settings.value;
    if (!baseAsked || t - baseAsked.at >= WANT_FRESH_MS || presence.place !== "hideout" || !gameRunning) return null;
    if (!autoInstall || cloudStrikes >= MAX_CLOUD_STRIKES || !assets || !bases || rankInGame === null) return null;
    const { minBadge, results } = bases;
    const heroId =
      baseAsked.hero === null ? hideoutHero(presence, assets.heroes)?.id : heroIdOf?.(baseAsked.hero, assets.heroes);
    const own = basesOf(results.find((entry) => entry.heroId === heroId));
    for (const base of own) {
      const key = `${base.heroId}:${slotKey(base)}`;
      const isOld = (pastedRanks.get(key) ?? rankInGame) !== minBadge;
      // The mod finds the base by its style, because the rest of the name can change with the rank.
      const isAlone = own.filter(({ style }) => style.key === base.style.key).length === 1;
      if (isOld && isAlone && (baseFailures.get(key) ?? 0) < MAX_BASE_TRIES) return { key, base };
    }
    return null;
  }

  async function copyBuild(build: HeroBuild): Promise<void> {
    if (clipboard.active) throw new Error(say("The game is taking the build right now"));
    await clipboard.copy(encodeBuildCode({ ...build, id: CODE_ID, updatedAt: Math.floor(now() / 1000) }));
  }

  async function readLog(t: number): Promise<void> {
    if (!tail) return;
    const { lines, restarted } = await tail.read();
    hasNewLines ||= lines.length > 0;
    if (restarted) {
      deps.onLine?.(null, t);
      presence = openPresence(t);
      baseAsked = null;
      oldTeam = "";
      modVersion = null;
      team = null;
      party = allies = [];
      dispatch({ type: "game-closed" }, lastLineAt || t); // The same match in the new file brings the build back.
    }
    for (const line of lines) {
      lastLineAt = applyLine(line, lastLineAt || t);
      presence = presenceAfter(presence, line, lastLineAt, installation?.accountId ?? null);
      deps.onLine?.(line, lastLineAt);
    }
  }

  function applyTeam(t: number): void {
    const { matchId } = match;
    // A new roster would throw away the build that the game is taking right now: it waits for the clipboard.
    if (!team || !assets || !heroIdOf || !isActive(match) || !matchId || clipboard.active) return;
    if (teamKey(team) === oldTeam) return;
    const [find, { heroes }] = [heroIdOf, assets];
    const unknown = [team.me, ...team.enemies].filter((name) => find(name, heroes) === null).join(", ");
    if (unknown && unknown !== unknownNames) deps.log(`Unknown heroes on the scoreboard: ${unknown}`);
    unknownNames = unknown;
    const heroId = find(team.me, heroes);
    if (heroId === null) return;
    const ids = (names: readonly string[]): number[] => names.flatMap((name) => find(name, heroes) ?? []);
    // Late in the match the first items are bought, so a lane that comes then changes nothing.
    const isLate = match.build !== null && t >= clockOf(match) + LANE_UNTIL_MS;
    const lane = ids(team.laneEnemies);
    const laneEnemies = isLate ? [] : lane.length > 0 ? lane : [...liveLane];
    const roster: Roster = { heroId, enemies: ids(team.enemies), laneEnemies };
    dispatch({ type: "roster", matchId, roster }, t);
  }

  /** Makes the build again with the style that the player chose, as soon as the game does not read the last one. */
  function applyStyle(t: number): void {
    if (!styleDue || !isActive(match) || !match.roster || clipboard.active) return;
    const isRank = styleDue === "rank";
    styleDue = false;
    const base = baseOf(match.roster.heroId);
    if (!base || (!isRank && match.build && slotKey(match.build.base) === slotKey(base))) return;
    waitUntil.delete(`match ${match.matchId}`);
    dispatch({ type: "rebuild" }, t);
  }

  async function choose(heroId: number, style: string): Promise<void> {
    if (!baseOf(heroId, style)) throw new Error(say("This hero has no base of that style"));
    const saved = settings.update({ styles: { ...settings.value.styles, [heroId]: style } });
    dirty = true;
    installDue = true; // The match build in the game is of the last style.
    if (match.roster?.heroId === heroId) styleDue ||= true;
    await saved;
    applyStyle(now());
  }

  /** A base selected in the store during a match counts as the choice of its style in the app. */
  function chooseInGame(name: string): void {
    const heroId = match.roster?.heroId;
    if (heroId === undefined || !isActive(match) || !assets) return;
    const hero = assets.heroes.find(({ id }) => id === heroId);
    if (!hero) return;
    const list = assets;
    const all = basesOf(bases?.results.find((entry) => entry.heroId === heroId));
    // The bases in the game can be of another day, when the ability and the star were others.
    const alike = all.filter(({ style }) => style.key === styleInName(name));
    const base =
      all.find((entry) => baseName(hero, entry, list, isMainBase(entry)) === name) ??
      (alike.length === 1 ? alike[0] : undefined);
    if (!base) return deps.log(`The build chosen in the game is not known: ${name}`);
    if (baseOf(heroId) === base) {
      // The same style, picked because the build did not come in: the game may take it again.
      const { build, delivery } = match;
      if (build && delivery !== "imported" && !clipboard.active) dispatch({ type: "adjusted", build }, now());
      return;
    }
    void choose(heroId, slotKey(base)).catch((error: unknown) => deps.log(`choice in the game: ${messageOf(error)}`));
  }

  /** The game tells the lane after the build went in. Only other items are worth another import. */
  function applyLane(list: Assets): void {
    const { build, roster, matchId } = match;
    if (!build || !roster || !matchId || roster === laneDone || clipboard.active) return;
    if (laneKey(roster) === laneKey(build)) return;
    start(`lane ${matchId}`, RETRY_MS.match, async () => {
      const { base, partial } = build;
      const next = await data.match(list, { matchId, roster, partial, now: Math.floor(now() / 1000), base });
      // Meanwhile the player can have asked for another build, or the lane can be another one.
      if (match.build !== build || match.roster !== roster || clipboard.active) return;
      laneDone = roster;
      const isSame = JSON.stringify(itemsOf(next)) === JSON.stringify(itemsOf(build));
      deps.log(`lane: ${isSame ? "the same items" : "other items"}`);
      if (!isSame) dispatch({ type: "adjusted", build: next }, now());
    });
  }

  /** An enemy far ahead in souls weighs more, so what the player has not bought yet can change. */
  function applySouls(list: Assets): void {
    const { build, matchId, status } = match;
    if (!souls || !build || !matchId || !heroIdOf || clipboard.active) return;
    if ((status !== "ready" && status !== "imported") || (soulsDone?.[0] === souls && soulsDone[1] === build)) return;
    const [read, find] = [souls, heroIdOf];
    const byHero = new Map<number, number>();
    const killsByHero = new Map<number, number>();
    for (const { hero, souls: own, kills } of read.players) {
      const id = find(hero, list.heroes);
      if (id === null) continue;
      byHero.set(id, own);
      if (kills !== undefined) killsByHero.set(id, kills);
    }
    const known = build.strong ?? [];
    const strong = [...new Set([...known, ...strongEnemies(byHero, build.enemies, killsByHero)])];
    const own = byHero.get(build.heroId);
    if (own === undefined || strong.length === known.length) return void (soulsDone = [read, build]);
    start(`souls ${matchId}`, RETRY_MS.match, async () => {
      const { heroId, enemies, laneEnemies, partial, base } = build;
      const next = await data.match(list, {
        matchId,
        roster: { heroId, enemies, laneEnemies },
        partial,
        now: Math.floor(now() / 1000),
        base,
        update: { from: build, strong, souls: own },
      });
      soulsDone = [read, build];
      // Meanwhile the player can have asked for another build, or the game can be taking this one.
      if (match.build !== build || clipboard.active || next.path === build.path) return;
      dispatch({ type: "adjusted", build: next }, now());
    });
  }

  async function calculate(matchId: string, roster: Roster, partial: boolean, list: Assets): Promise<void> {
    dispatch({ type: "calculating", matchId }, now());
    try {
      const seconds = Math.floor(now() / 1000);
      let result = bases?.results.find((entry) => entry.heroId === roster.heroId);
      if (!result || !("build" in result)) {
        const request = { minBadge: (bases ?? settings.value).minBadge, now: seconds, heroIds: [roster.heroId] };
        [result] = await data.bases(list, request);
        if (!result || !("build" in result)) throw new Error(result?.reason ?? say("This hero has no base"));
      }
      const base = pick(result, roster.heroId);
      if (!base) throw new Error(say("This hero has no build yet"));
      const build = await data.match(list, { matchId, roster, partial, now: seconds, base });
      dispatch({ type: "built", build }, now());
    } catch (error) {
      dispatch({ type: "failed", matchId, error: messageOf(error) }, now());
      throw error;
    }
  }

  /** The Planner compares every style of the hero against the same team, the chosen one first. A match only gets that one. */
  async function answers(
    list: Assets,
    result: BaseResult,
    request: Omit<Parameters<typeof data.match>[1], "base">,
  ): Promise<MatchBuild> {
    const base = pick(result, result.heroId);
    if (!base || !("build" in result)) throw new Error(say("This hero has no build yet"));
    const build = await data.match(list, { ...request, base });
    const others: MatchBuild[] = [];
    // They all read the same saved numbers. When another one fails, the first is still worth it.
    for (const other of allOf(result).filter((entry) => entry !== base)) {
      const own = await data.match(list, { ...request, base: other }).catch(() => null);
      if (own) others.push(own);
    }
    return others.length > 0 ? { ...build, others } : build;
  }

  const isMainBase = (base: BaseBuild): boolean =>
    (mainSlotOf(bases?.results, base.heroId) ?? slotKey(base)) === slotKey(base);
  const codeOf = (build: MatchBuild, list: Assets): string =>
    loanCode(matchHeroBuild(build, list, isMainBase(build.base)));
  const loanCode = (build: HeroBuild): string =>
    encodeBuildCode({
      ...build,
      id: CODE_ID,
      // Another code each time: the mod ignores the one that was already in the clipboard when the store opened.
      updatedAt: (codeAt = Math.max(codeAt + 1, Math.floor(now() / 1000))),
    });

  // ---- bases

  const pick = (result: BaseResult | undefined, heroId: number, style?: string): BaseBuild | null => {
    const all = basesOf(result);
    if (style) return all.find((base) => slotKey(base) === style || base.style.key === style) ?? null;
    return chosenBase(all, settings.value.styles[heroId]) ?? null;
  };
  const baseOf = (heroId: number, style?: string): BaseBuild | null =>
    pick(
      bases?.results.find((entry) => entry.heroId === heroId),
      heroId,
      style,
    );

  /** The day of the run on this computer. */
  const dayOf = (at: number): string => basesDay(at - (settings.value.dailyDelay ?? 0) * 60_000);
  let publishedCheck = { at: -Infinity, minBadge: -1 };
  function basesDue(t: number): boolean {
    if (!bases || bases.todo.length > 0) return true;
    const { minBadge } = settings.value;
    // The builds of another rank did not come. A failed download looks the same as a rank without builds.
    const wait = bases.minBadge === minBadge ? PUBLISHED_CHECK_MS : RETRY_MS.bases;
    if (t - publishedCheck.at > wait || publishedCheck.minBadge !== minBadge) return true;
    if (bases.published && bases.rules === BASE_RULES) return t - bases.updatedAt > PUBLISHED_KEEP_MS;
    return bases.rules !== BASE_RULES || bases.day !== dayOf(t);
  }

  /** Rounds in a row that brought nothing new. The API can be broken all day, and each round costs something. */
  let stalled = 0;

  /** When the heroes and items were asked for. */
  let assetsAt = -Infinity;
  async function freshAssets(): Promise<Assets> {
    const fresh = await data.assets(true);
    assetsAt = fresh.at;
    return (assets = fresh.assets);
  }

  /** Takes the bases of the project. False when this computer has to calculate its own. */
  async function takePublished(minBadge: number): Promise<boolean> {
    const ready = await data.published(minBadge);
    if (!ready || ready.results.every((entry) => !("build" in entry))) return false;
    const hasLower = (ready.lower?.length ?? 0) > 0;
    if (
      bases?.published &&
      bases.updatedAt === ready.at &&
      bases.minBadge === minBadge &&
      (!hasLower || bases.filled === FILL_VERSION)
    )
      return true;
    // Own bases of today are as good, unless some are missing.
    const isOwnNewer = bases && !bases.published && bases.day === dayOf(now()) && bases.updatedAt >= ready.at;
    const isDone = bases?.rules === BASE_RULES && bases.todo.length === 0 && bases.minBadge === minBadge;
    if (isOwnNewer && isDone) return true;
    // Another rank comes from the same run, so the heroes and items are here already.
    const list = assets && assetsAt >= ready.at ? assets : await freshAssets();
    const items = itemsById(list);
    const filled = ready.lower?.length ? fillFromLowerRanks(ready.results, ready.lower, items) : ready.results;
    const before = bases?.minBadge === minBadge ? bases.results : [];
    const results = mergeBases(before, filled, items, bases?.rules === BASE_RULES);
    const taken: BasesFile = {
      ...{ schema: BUILD_SHAPE, rules: BASE_RULES, published: true, todo: [] },
      ...(hasLower ? { filled: FILL_VERSION } : {}),
      ...{ day: dayOf(ready.at), updatedAt: ready.at, minBadge, results },
    };
    bases = taken;
    stalled = 0;
    waitUntil.delete("meta"); // The wait after a failure was for the numbers of the last ones.
    installDue = true;
    await deps.bases.save(taken);
    return true;
  }

  async function updateBases(): Promise<void> {
    const day = dayOf(now());
    const asked = settings.value.minBadge;
    const isTaken = await takePublished(asked);
    publishedCheck = { at: now(), minBadge: asked }; // Not after an error, which has to be tried again.
    if (isTaken) return;
    if (bases && bases.todo.length === 0 && bases.rules === BASE_RULES) {
      const isFresh = bases.published ? now() - bases.updatedAt <= PUBLISHED_KEEP_MS : bases.day === day;
      if (isFresh) return; // It only looked for newer ones.
    }
    // The hourly limit or the network stopped today's run halfway: only what is missing.
    const sameRun = bases?.rules === BASE_RULES && bases.day === day;
    // A rank below these was a choice up to 1.6.0. Nothing more is asked about it.
    const resumes = bases !== null && sameRun && bases.todo.length > 0 && bases.minBadge >= BADGE_LOWEST;
    // Another rank costs the statistics of every hero, so it waits for the next run, and a run keeps its rank to the end.
    const minBadge = resumes && bases ? bases.minBadge : settings.value.minBadge;
    const sameRank = bases?.minBadge === minBadge;
    // New heroes and items arrive here: the app can stay open for weeks.
    const list = resumes && assets ? assets : await freshAssets();
    // The limit of the API can end halfway: the heroes that the player used last come first.
    const played = deps.history.list().map(({ build }) => build.heroId);
    const place = (id: number): number => (played.includes(id) ? played.indexOf(id) : Infinity);
    const heroIds = (resumes ? (bases?.todo ?? []) : list.heroes.map(({ id }) => id)).toSorted(
      (a, b) => Math.min(place(a), 1e9) - Math.min(place(b), 1e9),
    );
    progress = { done: 0, total: heroIds.length };
    const results = await data.bases(list, {
      minBadge,
      now: Math.floor(now() / 1000),
      heroIds,
      fresh: true,
      onHero() {
        progress.done++;
        dirty = true;
      },
    });
    const t = now();
    const isOld = (entry: BaseResult): boolean =>
      entry.temporary === true || ("build" in entry && entry.build.sample.until * 1000 < t - MAX_DATA_AGE_MS);
    const todo = results.filter(isOld).map(({ heroId }) => heroId);
    stalled = resumes && todo.length === heroIds.length ? stalled + 1 : 0;
    const before = sameRank ? (bases?.results ?? []) : [];
    const others = resumes ? before.filter(({ heroId }) => !heroIds.includes(heroId)) : [];
    const merged = [...others, ...mergeBases(before, results, itemsById(list), bases?.rules === BASE_RULES)];
    // The first run of a new installation without network: there is nothing to keep.
    if (!merged.some((entry) => "build" in entry)) throw new Error(say("No base could be calculated"));
    bases = { schema: BUILD_SHAPE, rules: BASE_RULES, day, updatedAt: t, minBadge, todo, results: merged };
    installDue = true;
    await deps.bases.save(bases);
    if (todo.length > 0) throw new Error(`${todo.length} heroes are waiting for new data`);
  }

  /** The rank of the builds on the screen, after each run, which left these numbers in the cache. */
  const metaKeyNow = (): string => `${bases?.updatedAt ?? 0} ${(bases ?? settings.value).minBadge}`;

  /** The builds of the chosen rank, and then the numbers of the heroes. */
  function startNumbers(t: number): void {
    if (!assets || settings.value.paused) return;
    const active = isActive(match) && match.matchId !== null;
    if (!active && basesDue(t)) start("bases", RETRY_MS.bases * 2 ** Math.min(stalled, 2), updateBases);
    // During a match only another rank, and only when it is ready to download.
    if (active && bases?.todo.length === 0 && bases.minBadge !== settings.value.minBadge && basesDue(t))
      start("bases", RETRY_MS.bases, async () => {
        const asked = settings.value.minBadge;
        const isTaken = await takePublished(asked);
        publishedCheck = { at: now(), minBadge: asked };
        if (isTaken) styleDue = "rank";
      });
    const metaKey = metaKeyNow();
    const { minBadge } = bases ?? settings.value;
    // During a match only when there is nothing to show of this rank.
    if (metaFor === metaKey || (active && meta && metaFor?.endsWith(` ${minBadge}`))) return;
    start("meta", RETRY_MS.meta, async () => {
      meta = await data.meta({ minBadge, now: Math.floor(now() / 1000) });
      metaFor = metaKey;
    });
  }

  const targetOf = (place: Installation): InstallTarget => ({
    file: buildCacheFile(place),
    accountId: place.accountId,
    pasted: new Set(settings.value.pastedBases),
    backups: deps.backups,
    processes: deps.processes,
  });

  async function install(place: Installation, list: Assets, current: BasesFile): Promise<void> {
    const target = targetOf(place);
    const { installedCount, installedLanguage, installedNamesLanguage, cloudStrikes, keepSelected } = settings.value;
    const { code: language } = spoken();
    const namesCode = spokenNames().code;
    const activeNames = namesCode === language ? null : namesCode;
    const present = (await installedKeys(target))?.filter((key) => key.startsWith("base:")).length ?? null;
    // The account changed meanwhile: what this file says does not count for the new one.
    const moved = (): boolean => installation !== place && (installDue = true);
    if (moved()) return;
    if (present === null) return setInstall("missing-file", false);
    const lost = installedCount > 0 && present === 0;
    if (lost && cloudStrikes + 1 >= MAX_CLOUD_STRIKES) {
      await settings.update({ cloudStrikes: MAX_CLOUD_STRIKES });
      return setInstall("conflict", false);
    }
    const playable = new Map(list.heroes.map((hero) => [hero.id, hero.className]));
    const builds = current.results.flatMap((entry) => {
      if (!("build" in entry) || !playable.has(entry.heroId)) return [];
      const own = allOf(entry);
      const chosen = pick(entry, entry.heroId);
      return [
        ...own.map((base, i) => baseHeroBuild(base, list, i === 0)),
        ...(chosen ? [seedHeroBuild(chosen, list, chosen === own[0])] : []),
      ];
    });
    const defaultBuilds = keepSelected ? await readDefaultBuilds(place.citadel) : undefined;
    if (moved()) return;
    const result = await installBases(target, builds, {
      now: Math.floor(now() / 1000),
      incomplete: new Set(current.todo),
      ...(keepSelected ? { keepSelected: playable, defaultBuilds } : {}),
      renew: installedLanguage !== language || installedNamesLanguage !== activeNames,
    });
    if (moved()) return;
    if (result.status === "deferred") return setInstall("waiting-game", true);
    if (result.status === "missing") return setInstall("missing-file", false);
    // Only a finished write counts as a strike, and only a match-free proof (a session of the game) clears it.
    const strikes = lost ? cloudStrikes + 1 : playedSinceInstall ? 0 : cloudStrikes;
    playedSinceInstall = false;
    await settings.update({
      installedCount: Object.keys(result.ids).length,
      installedLanguage: language,
      installedNamesLanguage: activeNames,
      pastedBases: [],
      cloudStrikes: strikes,
    });
    if (lost)
      notify({
        id: "cloud",
        tone: "warning",
        text: say("The builds had disappeared, probably replaced by Steam Cloud. They were installed again."),
      });
    rankInGame = current.minBadge;
    pastedRanks.clear();
    baseFailures.clear();
    setInstall("installed", bases !== current); // New bases arrived during the write: go again.
  }

  function setInstall(status: InstallStatus, due: boolean): void {
    installStatus = status;
    installDue ||= due; // Something may have asked for another round during the write.
    dirty = true;
  }

  // ---- the round

  async function checkGame(t: number): Promise<void> {
    if (t - checkedAt < PROCESS_CHECK_MS) return;
    checkedAt = t;
    // A look starts a program of Windows beside the game. A log that grows is an answer too.
    const running = (gameRunning === true && hasNewLines) || (await deps.processes.isRunning("deadlock.exe"));
    hasNewLines = false;
    // An update takes our line out of gameinfo.gi, and can change the shop that the mod is made from.
    const stamp = installation && (await deps.gameStamp(installation.citadel));
    if (stamp !== null && stamp !== gameStamp) {
      if (gameStamp !== null) [modDue, settleUntil] = [true, t + SETTLE_MS];
      gameStamp = stamp;
    }
    const login = installation && (await deps.loginStamp(installation.steam));
    if (login !== null && login !== loginStamp) [loginStamp, loginUntil] = [login, t + LOGIN_SETTLE_MS];
    accountDue ||= t < loginUntil;
    if (running === gameRunning) return;
    accountDue ||= running; // Who starts the game is signed in for sure.
    if (gameRunning) playedSinceInstall = true;
    gameRunning = running;
    dirty = true;
    if (running) return;
    settleUntil = t + SETTLE_MS;
    installDue = true;
    modDue = true;
  }

  /** The place changed, so everything that came from it is looked for again. */
  function forgetPlace(): void {
    installation = null;
    tail = null;
    modDue = true;
    waitUntil.delete("locate");
    installDue = true;
  }

  /** The launch options are of each account, and only the player may close Steam to change them. */
  async function checkLog(place: Installation): Promise<void> {
    const wanted = settings.value.setupSteps.some(({ id, state }) => id === "log" && state === "done");
    if (!wanted || (await deps.hasLog(place)) !== false) return dismiss("log");
    notify({
      id: "log",
      tone: "warning",
      text: say("The game log is off for this Steam account. Turning it on restarts Steam."),
      action: { label: say("Turn on"), action: { type: "setup", steps: ["log"] } },
    });
  }

  /** Starts whatever the state says is missing. */
  async function reconcile(t: number): Promise<void> {
    if (!installation)
      start("locate", RETRY_MS.locate, async () => {
        try {
          usedGameDir = settings.value.gameDir;
          const found = await deps.locate();
          const { accountId } = settings.value;
          // What was counted belongs to the account before this one.
          if (accountId !== found.accountId)
            await settings.update({
              accountId: found.accountId,
              ...(accountId === null ? {} : { installedCount: 0, cloudStrikes: 0, pastedBases: [] }),
            });
          heroIdOf = await deps.loadHeroNames(found.citadel);
          tail = createLogTail(consoleLogFile(found));
          installation = found;
          locateError = null;
          await checkLog(found);
        } catch (error) {
          locateError = messageOf(error);
          throw error;
        }
      });
    else if (accountDue)
      start("account", RETRY_MS.locate, async () => {
        accountDue = false;
        try {
          const found = await deps.locate();
          if (installation && found.accountId !== installation.accountId) forgetPlace();
        } catch (error) {
          accountDue = true;
          throw error;
        }
      });
    if (!assets)
      start("assets", RETRY_MS.assets, async () => {
        const known = await data.assets(false);
        if (!assets) ({ assets, at: assetsAt } = known);
      });

    applyTeam(t);
    applyStyle(t);
    const active = isActive(match) && match.matchId !== null;
    if (active && !match.partial && !isComplete(match.roster) && t >= rosterDeadline(match, modVersion !== null))
      dispatch({ type: "roster-timeout", matchId: match.matchId ?? "" }, t);

    // Lent for too long, for a match that is over, or for a Hideout that the player left.
    const isOver = baseLoan ? active || presence.place !== "hideout" || !gameRunning : !active;
    if (clipboard.active && (isOver || t - lentAt >= LEASE_MS)) {
      await clipboard.giveBack().catch((error: unknown) => deps.log(`clipboard: ${messageOf(error)}`));
      // Without another request the player only closed the store, and that is no failure.
      if (baseLoan) endBaseLoan(isOver || lastBaseAsk - lentAt < UNSEEN_MS ? STORE_CLOSED : "the mod did not answer");
      else if (active && !clipboard.active && isEarlyLoan)
        deps.log("import with the store closed: the mod did not answer");
      else if (active && !clipboard.active) {
        // Without another request the player only closed the store, and that is no failure.
        const isUnseen = (match.wantedAt ?? 0) - lentAt >= UNSEEN_MS;
        deps.log(`import: the mod did not answer${isUnseen ? ", and still asked" : ""}`);
        if (isUnseen) dispatch({ type: "import-done", ok: false, reason: say("The mod did not answer") }, t);
      }
    }
    if (!clipboard.active) baseLoan = null; // Given back by a pause.
    if (settings.value.paused) return;

    // The store opened again during the loan, maybe with another hero, and the mod ignores the code that was there
    // before it opened. So each new request gets a new code, for as long as a loan of a match lasts.
    const isAgain = baseLoan !== null && lastBaseAsk > baseFor && t - loanAt < LEASE_MS;
    const due = active || (clipboard.active && !isAgain) ? null : dueBase(t);
    if (due && assets && bases) {
      baseLoan = { key: due.key, minBadge: bases.minBadge };
      baseFor = lastBaseAsk;
      lentAt = t;
      if (!isAgain) loanAt = t;
      // Before the loan: a base that went in and was never confirmed still has to be known at the next installation.
      const known = pastedKey(due.base.heroId, due.base.style.key);
      await settings.update({ pastedBases: [...new Set([...settings.value.pastedBases, known])] });
      const code = loanCode(baseHeroBuild(due.base, assets, isMainBase(due.base)));
      await (isAgain ? clipboard.renew(code) : clipboard.lend(code)).catch((error: unknown) => {
        endBaseLoan(`clipboard: ${messageOf(error)}`);
      });
    }

    if (active && assets && match.matchId) {
      const { matchId, roster, partial, build, wantedAt } = match;
      const list = assets;
      if (needsBuild(match) && roster)
        start(`match ${matchId}`, RETRY_MS.match, () => calculate(matchId, roster, partial, list));
      if (match.status === "imported" || match.delivery === "copied") applyLane(list);
      applySouls(list);
      const clock = clockOf(match);
      const liveFrom = modVersion === null ? match.foundAt + LIVE_AFTER_FOUND_MS : clock + LIVE_AFTER_CLOCK_MS;
      const mayGrow = !isComplete(roster) && t < clock + LIVE_STOP_MS;
      const canGrow = (): boolean => !isComplete(match.roster) && match.delivery === "none" && !clipboard.active;
      // Once for each match: it also tells who the players are, which the mod does not.
      if (t >= liveFrom && t < clock + LIVE_STOP_MS && installation && (canGrow() || !players)) {
        const { accountId } = installation;
        const signal = AbortSignal.any([matchAbort.signal, AbortSignal.timeout(60_000)]);
        start(`live ${matchId}`, RETRY_MS.live, async () => {
          const live = await data.roster(matchId, accountId, signal);
          if (match.matchId !== matchId) return;
          players = live.players;
          allies = players.flatMap(({ accountId, isAlly }) => (isAlly && accountId) || []);
          if (modVersion !== null) liveLane = live.roster.laneEnemies;
          if (canGrow()) dispatch({ type: "roster", matchId, roster: live.roster }, now());
        });
      }
      // Without the mod nobody asks for the build, so it waits in the clipboard for the paste button of the
      // game. A copied build does not change anymore, so a team that may still grow is not copied.
      const { autoCopy, modWanted } = settings.value;
      const isByHand = modVersion === null && !modWanted && autoCopy;
      if (build && isByHand && !clipboard.active && !mayGrow && match.status === "ready" && match.delivery === "none")
        start(`copy ${matchId}`, RETRY_MS.copy, async () => {
          await clipboard.copy(codeOf(build, list));
          if (match.build === build) dispatch({ type: "copied" }, now());
        });
      const { build: next } = match;
      const isAsked = next && wantedAt !== null && wantedAt !== lentFor && shouldPaste(match, t);
      if (isAsked && clipboard.active && t - loanAt < LEASE_MS) {
        // The store opened again during the loan, and the mod ignores the code that was there before it opened.
        // The new code gets the whole time, because the game pastes it seconds later. A mod that only asks gets no more.
        lentFor = wantedAt;
        lentAt = t;
        isEarlyLoan = false;
        await clipboard.renew(codeOf(next, list)).catch((error: unknown) => {
          deps.log(`import: clipboard: ${messageOf(error)}`);
        });
      } else if (isAsked && !clipboard.active) {
        lentFor = wantedAt;
        lentAt = loanAt = t;
        isEarlyLoan = false;
        await clipboard.lend(codeOf(next, list)).catch((error: unknown) => {
          deps.log(`import: clipboard: ${messageOf(error)}`);
          dispatch({ type: "import-done", ok: false, reason: `Clipboard: ${messageOf(error)}` }, t);
        });
      } else if (
        // Once for each build. Without an answer, the build waits for the store as always.
        next &&
        next !== earlyBuild &&
        !clipboard.active &&
        (mapReady || match.clockAt !== null) &&
        match.status === "ready" &&
        match.delivery === "none" &&
        t - earlyAt < WANT_FRESH_MS
      ) {
        earlyBuild = next;
        lentAt = loanAt = t;
        isEarlyLoan = true;
        await clipboard.lend(codeOf(next, list)).catch((error: unknown) => {
          deps.log(`import with the store closed: clipboard: ${messageOf(error)}`);
        });
      }
    }

    startNumbers(t);
    const { autoInstall, cloudStrikes, modWanted } = settings.value;
    if (modWanted && modDue && installation && gameRunning === false && t >= settleUntil) {
      const place = installation;
      start("mod", RETRY_MS.mod, () =>
        exclusive(async () => {
          // Before the copy: a package that changes while this one goes in needs another copy.
          modDue = false;
          try {
            await deps.repairMod(place);
          } catch (error) {
            modDue = true;
            throw error;
          }
        }),
      );
    }
    if (!autoInstall) installStatus = "off";
    else if (cloudStrikes >= MAX_CLOUD_STRIKES) installStatus = "conflict";
    else if (installDue && bases && assets && installation) {
      const [place, list, current] = [installation, assets, bases];
      if (gameRunning !== false) installStatus = "waiting-game";
      else if (t >= settleUntil)
        start("install", RETRY_MS.install, () =>
          exclusive(async () => {
            installDue = false;
            try {
              await install(place, list, current);
            } catch (error) {
              setInstall("failed", true);
              throw error;
            }
          }),
        );
    }
  }

  let shownRank = settings.value.minBadge;
  let rankAt = -Infinity;
  /** False also after a failure or a second: the numbers of the last rank then have to say whose they are. */
  function isRankLoading(): boolean {
    const { minBadge } = settings.value;
    if (now() - rankAt > RANK_QUIET_MS) return false;
    const waits = (name: string): boolean => now() < (waitUntil.get(name) ?? 0);
    if (!bases || !assets || settings.value.paused) return false;
    if (publishedCheck.minBadge !== minBadge) return !waits("bases");
    return bases.minBadge === minBadge && metaFor !== metaKeyNow() && !waits("meta");
  }

  function snapshot(): CoreState {
    return {
      paused: settings.value.paused,
      gameRunning: gameRunning === true,
      installation,
      locateError,
      match,
      startedAt,
      modVersion,
      party: gameRunning === false ? [] : party,
      allies,
      players: isActive(match) ? players : null,
      bases,
      updating: jobs.has("bases") ? progress : null,
      checkedRank: publishedCheck.minBadge,
      shownRank,
      oldRankInGame: gameRunning === true && rankInGame !== null && !!bases && bases.minBadge !== rankInGame,
      assets,
      meta,
      metaKey: metaFor,
      install: installStatus,
      setup,
      notices,
    };
  }

  function publish(): void {
    if (!dirty) return;
    dirty = false;
    if (!isRankLoading()) shownRank = settings.value.minBadge;
    deps.onState(snapshot());
  }

  const settleJobs = async (): Promise<void> => {
    while (jobs.size > 0) await Promise.all(jobs.values());
    await Promise.all([lastWrite, lastSave]);
  };

  async function changeBuilds(work: (target: InstallTarget) => Promise<string>): Promise<void> {
    const place = installation;
    if (!place) throw new Error(locateError ?? say("Steam was not found yet"));
    // Off first: otherwise the next round would install everything again.
    const before = settings.value.autoInstall;
    await settings.update({ autoInstall: false });
    try {
      const status = await exclusive(() => work(targetOf(place)));
      if (status === "deferred") throw new Error(say("Close Deadlock first"));
      if (status === "missing") throw new Error(say("The game has not created its build file yet"));
    } catch (error) {
      await settings.update({ autoInstall: before }); // Nothing was undone, so nothing changes.
      throw error;
    }
    await settings.update({ installedCount: 0, cloudStrikes: 0 });
    setInstall("off", true);
  }

  return {
    get state() {
      return snapshot();
    },
    get installation() {
      return installation;
    },
    async tick() {
      const t = now();
      await checkGame(t);
      await readLog(t);
      if (gameRunning === false && isActive(match)) dispatch({ type: "game-closed" }, lastLineAt || t);
      await reconcile(t);
      if (shownRank !== settings.value.minBadge) dirty = true; // It took too long.
      publish();
    },
    settle: settleJobs,
    async stop() {
      stopping = true;
      matchAbort.abort();
      await clipboard.giveBack().catch(() => undefined);
      await Promise.all([lastWrite, lastSave]);
    },
    exclusive,
    async copyMatch() {
      const { build } = match;
      if (!build || !assets) throw new Error(say("There is no match build yet"));
      if (clipboard.active) throw new Error(say("The game is taking the build right now"));
      await clipboard.copy(codeOf(build, assets));
      dispatch({ type: "copied" }, now());
    },
    async copyBase(heroId, style) {
      const base = baseOf(heroId, style);
      if (!base || !assets) throw new Error(say("This hero has no build yet"));
      const build = baseHeroBuild(base, assets, isMainBase(base));
      // Without the marker: with it, a code in the clipboard is a loan, and the mod would paste it by itself.
      await copyBuild({ ...build, description: build.description?.replace(/\n?\[mf:base:[^\]]*\]$/, "") });
    },
    async plan(roster) {
      const result = bases?.results.find((entry) => entry.heroId === roster.heroId);
      if (!result || !assets) throw new Error(say("This hero has no build yet"));
      return answers(assets, result, { matchId: "0", roster, partial: false, now: Math.floor(now() / 1000) });
    },
    copyBuild,
    setStyle: choose,
    rebuildMatch() {
      if (clipboard.active) throw new Error(say("The game is taking the build right now"));
      if (!match.roster) throw new Error(say("The teams are not known yet"));
      waitUntil.delete(`match ${match.matchId}`);
      dispatch({ type: "rebuild" }, now());
    },
    async enableInstall() {
      const lost = settings.value.cloudStrikes > 0;
      await settings.update({ autoInstall: true, cloudStrikes: 0, ...(lost ? { installedCount: 0 } : {}) });
      waitUntil.delete("install");
      setInstall("pending", true);
    },
    // Without a build file there is nothing to remove, and that is what was asked for.
    removeBuilds: () =>
      changeBuilds(async (target) => {
        const { status } = await removeBuilds(target);
        return status === "missing" ? "unchanged" : status;
      }),
    restoreBackup: (id) => changeBuilds((target) => restoreBuilds(target, id)),
    async setPaused(on) {
      dirty = true;
      await Promise.all([
        settings.update({ paused: on }),
        on ? clipboard.giveBack().catch((error: unknown) => deps.log(`clipboard: ${messageOf(error)}`)) : null,
      ]);
    },
    setSetup(next) {
      setup = next;
      dirty = true;
    },
    modChanged() {
      modDue = true;
    },
    settingsChanged() {
      const { gameDir, keepSelected, minBadge } = settings.value;
      if (gameDir !== usedGameDir) forgetPlace();
      if (minBadge !== usedRank) {
        // Bases that wait for the game to close never came in, but those are of the same rank.
        rankInGame ??= bases?.minBadge ?? usedRank;
        baseFailures.clear();
        usedRank = minBadge;
        rankAt = now();
        // The wait after a failure was for the last rank. A run that the API stopped keeps it.
        if (bases?.todo.length === 0) waitUntil.delete("bases");
        startNumbers(now());
      }
      if (keepSelected !== usedKeep) installDue = true;
      usedKeep = keepSelected;
      dirty = true;
    },
    notify,
    dismiss,
  };
}
