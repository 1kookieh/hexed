/** Turns the state of the orchestrator into what the screens show. Pure. */
import type {
  AppState,
  Edition,
  HeroRow,
  HistoryRow,
  MatchView,
  Notice,
  SetupStep,
  UpdateView,
} from "../core/contract.ts";
import { hasChanges } from "./undo.ts";
import { SETUP_STEPS, settingsSchema as chosenSchema } from "../core/contract.ts";
import { BADGE_LOWEST, BROKER_IS_OPEN } from "../core/config.ts";
import { isActive, NOT_IN_LIST } from "../core/matchState.ts";
import { rankText, scopeText } from "../core/present.ts";
import type { Mark } from "../core/rising.ts";
import { questionOf } from "../core/support.ts";
import { basesOf, chosenBase, mainSlotOf, slotKey } from "../core/style.ts";
import type { Assets, BaseBuild, MatchBuild } from "../core/types.ts";
import { type BuildView, buildView, heroView } from "../core/view.ts";
import type { CoreState } from "./orchestrator.ts";
import type { MatchRecord, Settings } from "./store.ts";
import { spoken, spokenNames, t } from "../core/text.ts";

const noAssets: Assets = { heroes: [], items: [], abilities: [], ranks: [] };

/** The view of a build is large, and the state goes out several times per second while something runs. */
const views = new WeakMap<
  BaseBuild | MatchBuild,
  { assets: Assets; shown: number | undefined; main: string | undefined; view: BuildView }
>();
export function viewOf(build: BaseBuild | MatchBuild, assets: Assets, shown?: number, main?: string): BuildView {
  const known = views.get(build);
  if (known?.assets === assets && known.shown === shown && known.main === main) return known.view;
  const view = buildView(build, assets, shown, main);
  views.set(build, { assets, shown, main, view });
  return view;
}

function matchView(core: CoreState, assets: Assets): MatchView | null {
  const { match } = core;
  if (!isActive(match) || !match.matchId) return null;
  return {
    matchId: match.matchId,
    status: match.status,
    delivery: match.delivery,
    hero: match.roster && heroView(assets, match.roster.heroId),
    enemies: (match.roster?.enemies ?? []).map((id) => heroView(assets, id)),
    laneEnemies: match.roster?.laneEnemies ?? [],
    partial: match.partial,
    build: match.build && viewOf(match.build, assets, undefined, mainSlotOf(core.bases?.results, match.build.heroId)),
  };
}

/** One sentence about now, for the header and the tray. */
function statusText(core: CoreState, view: MatchView | null, hasMod: boolean): string {
  if (core.paused) return t("Paused.");
  if (!view) return core.gameRunning ? t("Deadlock is open. Waiting for a match.") : t("Waiting for Deadlock.");
  const { error } = core.match;
  switch (view.status) {
    case "found":
      return t("Match found. Reading the heroes.");
    case "roster":
    case "calculating":
      if (error) return t("Calculation failed, trying again: {error}", { error });
      return view.status === "roster" ? t("Reading the enemy team.") : t("Calculating the build for this match.");
    case "imported":
      return t("The build is in the game.");
    default:
  }
  if (hasMod && error === NOT_IN_LIST)
    return t("Select a build of Hexed in the shop. The open build is not in My Builds, so the match build is waiting.");
  if (view.delivery === "copied") return t("Build copied. In the shop, edit the match build of Hexed, paste and save.");
  if (view.delivery === "failed")
    return t("The game did not take the build. Use Copy to game and paste it in My Builds.");
  return hasMod ? t("Build ready. Open the shop to install it.") : t("Build ready to copy.");
}

/** What happens after the player chose a build. During a match the game takes it when the shop opens. */
export function styleAnswer({ match, modVersion }: Pick<CoreState, "match" | "modVersion">, heroId: number): string {
  if (!isActive(match) || match.roster?.heroId !== heroId) return t("Saved. Your next match uses this build.");
  return modVersion === null
    ? t("Saved. When it is ready, copy it and paste it over the match build of Hexed.")
    : t("Saved. Close the shop and open it again: this build takes the place of the last one.");
}

/** The notice for who comes from a version with one match build for each base. It stays until it is dismissed. */
export const ONE_BUILD = "one-build";

function notices(
  core: CoreState,
  settings: Settings,
  { hasOtherCopy, asksSupport, hasUsage }: Pick<ScreenContext, "hasOtherCopy" | "asksSupport" | "hasUsage">,
): Notice[] {
  const list: Notice[] = [];
  if (hasOtherCopy)
    list.push({
      id: "other-copy",
      tone: "warning",
      text: t(
        "Hexed is installed twice: from GitHub and from the Microsoft Store. Both change the same game files, so uninstall one of them.",
      ),
    });
  if (core.locateError)
    list.push({
      id: "locate",
      tone: "danger",
      text: core.locateError,
      action: { label: t("Choose the game folder"), action: { type: "game-folder", choose: true } },
    });
  if (core.install === "conflict") {
    list.push({
      id: "conflict",
      tone: "danger",
      text: t("Steam Cloud removed the builds twice in a row, so Hexed stopped installing them."),
      action: { label: t("Install again"), action: { type: "setup", steps: ["builds"] } },
    });
  }
  if (core.install === "missing-file") {
    list.push({
      id: "missing-file",
      tone: "warning",
      text: t("Deadlock has not created its build file yet. Open the game, save any build, and close it."),
    });
  }
  if (core.install === "failed") {
    list.push({
      id: "install-failed",
      tone: "warning",
      text: t(
        "The builds did not go into Deadlock. Hexed keeps trying. If this stays, look for a new version of Hexed.",
      ),
    });
  }
  if (settings.modWanted && core.gameRunning && core.modVersion === null && isActive(core.match)) {
    list.push({
      id: "mod-silent",
      tone: "warning",
      text: t("The mod did not answer in this match. Paste the build by hand."),
    });
  }
  const news: Notice[] = settings.knowsOneBuild
    ? []
    : [
        {
          id: ONE_BUILD,
          tone: "info",
          title: t("One match build per hero"),
          text: t(
            "Hexed now puts only the build you choose in the game. Choose it on the page of the hero, or on the Match screen while you play.",
          ),
          link: { label: t("See what changed"), to: "notes" },
        },
      ];
  // The first setup has the window for itself.
  const asked = settings.setupClosed
    ? questionOf(hasUsage === true && settings.usage === null && !isActive(core.match), asksSupport === true)
    : [];
  return [...list.map((notice) => ({ ...notice, sticky: true as const })), ...news, ...core.notices, ...asked];
}

export function setupSteps(
  core: Pick<CoreState, "setup" | "install" | "updating">,
  settings: Settings,
  edition: Edition,
): SetupStep[] {
  // Only Windows can start a copy of the Store.
  return SETUP_STEPS.filter((id) => id !== "startup" || edition !== "store").map((id): SetupStep => {
    const step = core.setup.steps.find((entry) => entry.id === id) ?? { id, state: "pending", text: "" };
    // The player can take it out later, in Settings.
    const isOff =
      (id === "mod" && !settings.modWanted) ||
      (id === "startup" && !settings.startWithWindows) ||
      (id === "builds" && !settings.autoInstall);
    if (step.state === "done" && isOff) return { id, state: "pending", text: "" };
    if (id !== "builds" || step.state !== "done") return step;
    if (core.install === "installed") return { ...step, text: t("The builds are in My Builds.") };
    if (core.install === "waiting-game") {
      return { ...step, state: "waiting", text: t("The builds install when Deadlock closes.") };
    }
    if (core.install === "failed") return { ...step, state: "waiting", text: t("Hexed tries again in a minute.") };
    if (core.install === "pending") {
      const { updating } = core;
      const text = updating ? t("Calculating: {done} of {total} heroes.", updating) : t("Preparing the builds.");
      return { ...step, state: "waiting", text };
    }
    return step;
  });
}

const BASE: Record<CoreState["install"], HeroRow["base"]> = {
  installed: "installed",
  "waiting-game": "waiting",
  pending: "preparing",
  off: "off",
  conflict: "off",
  "missing-file": "off",
  failed: "off",
};

/** The reason in the file is the one of the API, for the log. */
const whyNone = ({ reason, temporary }: { reason: string; temporary?: boolean }): string =>
  temporary ? t("The data of this hero has not arrived yet. The build shows up by itself.") : t(reason);

function heroRows(core: CoreState, assets: Assets, { settings: { styles }, history, marks }: ScreenContext): HeroRow[] {
  const results = new Map(core.bases?.results.map((entry) => [entry.heroId, entry]));
  return assets.heroes
    .map((hero): HeroRow => {
      const entry = results.get(hero.id);
      const list = basesOf(entry);
      const chosen = chosenBase(list, styles[hero.id]);
      const own = core.meta?.heroes.get(hero.id);
      return {
        ...heroView(assets, hero.id),
        art: hero.art,
        numbers: own ? { winRate: own.wins / own.matches, matches: own.matches, pick: own.pick } : null,
        base: chosen ? BASE[core.install] : "none",
        styles: list.map((base) => {
          const focus =
            base.focus === undefined ? undefined : assets.abilities.find(({ id }) => id === base.focus)?.name;
          return {
            key: slotKey(base),
            name: base.style.name,
            ...(focus ? { focus } : {}),
            winRate: base.sample.wins / Math.max(1, base.sample.matches),
            matches: base.sample.matches,
            at: base.sample.until * 1000,
            chosen: base === chosen,
            mark: marks?.get(base) ?? null,
          };
        }),
        reason: entry && "reason" in entry ? whyNone(entry) : null,
        lastMatchAt: history.find((record) => record.build.heroId === hero.id)?.startedAt ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, spoken().locale));
}

/** What another rank waits for: its builds, and then the open game, which reads them only when it starts. */
export function rankChange(
  core: CoreState,
  { minBadge, autoInstall, modWanted }: Pick<Settings, "minBadge" | "autoInstall" | "modWanted">,
  version?: string,
): string | null {
  if (!core.bases) return null;
  if (core.bases.minBadge === minBadge) {
    if (!core.oldRankInGame || !autoInstall) return null;
    // The mod only says its version when the shop opens. In an open game it can be of the version before, without this way.
    return modWanted && (core.modVersion ?? version) === version
      ? t("Open the shop with a hero, and its builds change to this rank. To change them all at once, close Deadlock.")
      : t("The builds of this rank go into the game when Deadlock closes.");
  }
  if (core.checkedRank !== minBadge || core.updating) return null;
  return t("The builds of this rank arrive with the next daily update, after 04:00.");
}

export interface ScreenContext {
  settings: Settings;
  history: readonly MatchRecord[];
  dataDir: string;
  update: UpdateView;
  needsRestart: boolean;
  edition: Edition;
  /** Another copy of Hexed writes the same files of the game. */
  hasOtherCopy: boolean;
  asksSupport?: boolean;
  hasUsage?: boolean;
  /** Missing until the numbers of the last days are here. */
  marks?: ReadonlyMap<BaseBuild, Mark>;
}

/** Every rank that the builds can start from. */
export const rankRows = (assets: Assets): AppState["ranks"] =>
  assets.ranks.flatMap(({ tier, image }) => {
    const badge = tier * 10 + 1;
    return badge < BADGE_LOWEST ? [] : [{ badge, name: rankText(assets, badge), image: image ?? null }];
  });

export function screenState(core: CoreState, context: ScreenContext): AppState {
  const { settings } = context;
  const assets = core.assets ?? noAssets;
  const match = matchView(core, assets);
  const numbers = core.meta?.heroes.values().next().value;
  const { code: language } = spoken();
  const namesCode = spokenNames().code;
  return {
    language,
    namesLanguage: namesCode === language ? null : namesCode,
    update: context.update,
    needsRestart: context.needsRestart,
    loaded: core.assets !== null,
    setup: {
      done: settings.setupClosed,
      running: core.setup.running,
      steps: setupSteps(core, settings, context.edition),
    },
    status: statusText(core, match, core.modVersion !== null),
    match,
    lobby: core.players
      ? `match ${core.match.matchId} ${core.players.map(({ heroId }) => heroId).join()}`
      : core.party.length > 0
        ? `party ${core.party.join()} ${core.allies.join()}`
        : null,
    paused: core.paused,
    gameOpen: core.gameRunning,
    mod: core.gameRunning && core.modVersion !== null ? "active" : settings.modWanted ? "installed" : "missing",
    data: {
      at: core.bases?.updatedAt ?? null,
      offline: (core.bases?.todo.length ?? 0) > 0,
      key: `${core.bases?.updatedAt} ${core.metaKey} ${core.shownRank}`,
      scope: numbers ? scopeText(assets, numbers, core.shownRank) : null,
    },
    rankChange: rankChange(core, settings, context.update.version),
    updating: core.updating,
    heroes: heroRows(core, assets, context),
    hasBroker: BROKER_IS_OPEN && (assets.offers?.length ?? 0) > 0,
    hasUsage: context.hasUsage ?? false,
    notices: notices(core, settings, context),
    settings: chosenSchema.parse(settings),
    ranks: rankRows(assets),
    hasApiKey: settings.apiKey !== null,
    hasChanges: hasChanges(settings),
    edition: context.edition,
    folders: {
      game: core.installation?.citadel ?? settings.gameDir,
      chosen: settings.gameDir !== null,
      data: context.dataDir,
    },
  };
}

export function historyRows(records: readonly MatchRecord[], assets: Assets | null): HistoryRow[] {
  const list = assets ?? noAssets;
  return records.map(({ matchId, startedAt, delivery, build }) => ({
    matchId,
    at: startedAt,
    hero: heroView(list, build.heroId),
    enemies: build.enemies.map((id) => heroView(list, id)),
    swaps: build.swaps.length,
    delivery,
    partial: build.partial,
  }));
}
