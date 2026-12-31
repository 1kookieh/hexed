/** The app without the app: real answers of the API saved by scripts/sample.ts, and actions that only change memory. */
import { t } from "../../core/text.ts";
import type { ItemText } from "../../core/itemText.ts";
import type { AppState, Bridge, HistoryRow } from "../../core/contract.ts";
import type { Board } from "../../core/board.ts";
import type { BrokerView } from "../../core/broker.ts";
import type { BrawlView } from "../../core/view.ts";
import type { TierList } from "../../core/tiers.ts";
import type { Insights } from "../../core/insights.ts";
import type { Lobby } from "../../core/lobby.ts";
import type { PlayerView } from "../../core/players.ts";
import type { Crowd } from "../../core/crowd.ts";
import type { Profile } from "../../core/profile.ts";
import type { BuildView, CommunityView, HeroPage } from "../../core/view.ts";
import { questionOf, USAGE } from "../../core/support.ts";
import sample from "./state.json";

const pages = import.meta.glob<{ default: HeroPage }>("./hero-*.json");
/** Real names of builds and authors. The file exists only on the computer that made the sample. */
const names = import.meta.env.DEV
  ? import.meta.glob<Record<string, Pick<CommunityView, "name" | "author"> & { groups: string[] }>>(
      "./names.local.json",
      { eager: true, import: "default" },
    )["./names.local.json"]
  : undefined;
/** The profile of whoever made the sample, in the same way. */
const owner = import.meta.env.DEV
  ? import.meta.glob<Profile>("./profile.local.json", { eager: true, import: "default" })["./profile.local.json"]
  : undefined;
const signed = (page: HeroPage): HeroPage => ({
  ...page,
  community: page.community.map((build) => {
    const own = names?.[build.id];
    if (!own) return build;
    const groups = build.groups.map((group, index) => ({
      ...group,
      name: own.groups[index]?.replace(/^#Citadel_HeroBuilds_(\w+?)Game$/, "$1 game") || group.name,
    }));
    return { ...build, name: own.name, author: own.author, groups };
  }),
});
const {
  state: start,
  history,
  builds,
} = sample as unknown as {
  state: AppState;
  history: HistoryRow[];
  builds: Record<string, BuildView>;
};
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export function openSample(): Bridge {
  // Only the texts of the screens: the sample was saved in English.
  const language = (sessionStorage.getItem("language") ?? "en") as AppState["language"];
  let state: AppState = { ...start, language, settings: { ...start.settings, language } };
  const listeners = new Set<(state: AppState) => void>();
  const set = (change: Partial<AppState>): void => {
    state = { ...state, ...change };
    for (const listener of listeners) listener(state);
  };
  let isNew = false;
  const scenarios: Record<string, () => void> = {
    /** After the first setup: no account, no numbers and no builds yet. */
    fresh: () =>
      set({
        match: null,
        lobby: null,
        status: "Waiting for Deadlock.",
        gameOpen: false,
        mod: "missing",
        data: { ...start.data, at: null },
        heroes: start.heroes.map((hero) => ({ ...hero, numbers: null, styles: [], base: "none", lastMatchAt: null })),
      }),
    match: () => set({ match: start.match, lobby: start.lobby, status: start.status, gameOpen: true }),
    waiting: () =>
      set({ match: null, lobby: "party", status: "Deadlock is open. Waiting for a match.", gameOpen: true }),
    closed: () => set({ match: null, lobby: null, status: "Waiting for Deadlock.", gameOpen: false }),
    reading: () =>
      start.match &&
      set({
        status: "Reading the enemy team.",
        lobby: null,
        match: {
          ...start.match,
          status: "roster",
          delivery: "none",
          enemies: start.match.enemies.slice(0, 3),
          build: null,
        },
      }),
    paste: () =>
      start.match &&
      set({
        status: "Build copied. In the shop, edit the match build of Hexed, paste and save.",
        mod: "missing",
        match: {
          ...start.match,
          status: "ready",
          delivery: "copied",
        },
      }),
    update: () =>
      set({ update: { ...start.update, reachable: true, automatic: true, status: "ready", next: "1.2.0" } }),
    setup: () =>
      set({
        match: null,
        lobby: null,
        status: "Waiting for Deadlock.",
        gameOpen: false,
        setup: {
          done: false,
          running: false,
          steps: (["account", "log", "mod", "builds", "startup"] as const).map((id) => ({
            id,
            state: "pending",
            text: "",
          })),
        },
      }),
    /** The hero of the match with the three ways to play of another one. */
    ways: () =>
      set({
        heroes: start.heroes.map((hero) =>
          hero.id === start.match?.hero?.id
            ? { ...hero, styles: start.heroes.find(({ styles }) => styles.length > 2)?.styles ?? hero.styles }
            : hero,
        ),
      }),
    news: () =>
      set({
        notices: [
          {
            id: "one-build",
            tone: "info",
            title: t("One match build per hero"),
            text: t(
              "Hexed now puts only the build you choose in the game. Choose it on the page of the hero, or on the Match screen while you play.",
            ),
            link: { label: t("See what changed"), to: "notes" },
          },
        ],
      }),
    usage: () => set({ notices: questionOf(true, false) }),
    support: () => set({ notices: questionOf(false, true) }),
    problems: () =>
      set({
        data: { ...start.data, at: Date.now() - 30 * 3_600_000, offline: true },
        updating: { done: 17, total: state.heroes.length },
        notices: [
          {
            id: "conflict",
            tone: "danger",
            sticky: true,
            text: "Steam Cloud removed the builds twice in a row, so Hexed stopped installing them.",
            action: { label: "Install again", action: { type: "setup", steps: ["builds"] } },
          },
        ],
      }),
  };

  return {
    state: () => Promise.resolve(state),
    onState(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async hero(heroId) {
      const page = (await pages[`./hero-${heroId}.json`]?.())?.default;
      return page ? signed(page) : null;
    },
    async broker({ heroId, minBadge }) {
      const views = (await import("./broker.json")).default as unknown as Record<string, BrokerView>;
      await wait(minBadge === start.settings.minBadge ? 0 : 400);
      return views[`${heroId} ${minBadge}`] ?? null;
    },
    async brawl(heroId) {
      const views = (await import("./brawl.json")).default as unknown as Record<string, BrawlView>;
      await wait(300);
      return views[heroId] ?? null;
    },
    patches: () =>
      Promise.resolve([
        { start: 1_795_716_000, name: null },
        { start: 1_793_383_200, name: "Halloween 2026" },
        { start: 1_790_704_800, name: "City Never Sleeps" },
        { start: 1_789_581_600, name: null },
      ]),
    itemTexts: async () => (await import("./item-texts.json")).default as unknown as Record<number, ItemText>,
    async tiers({ heroId, brawl }) {
      const views = (await import("./tiers.json")).default as unknown as Record<string, TierList>;
      return views[brawl ? "brawl" : String(heroId)] ?? null;
    },
    history: () => Promise.resolve(history),
    past: (matchId) => Promise.resolve(builds[matchId] ?? null),
    backups: () =>
      Promise.resolve([
        {
          id: `${start.data.at}_builds_0123456789abcdef.bak`,
          at: start.data.at ?? 0,
          label: "Builds, before the daily update",
        },
      ]),
    mods: () =>
      Promise.resolve([
        { file: "pak01_dir.vpk", changes: ["Looks"], state: "on" },
        { file: "pak02_dir.vpk", changes: ["Interface", "Sounds"], state: "rival" },
        { file: ".disabled/pak03_dir.vpk", changes: ["Interface", "Looks"], state: "off" },
        { file: "pak04_dir.vpk", changes: ["Interface"], state: "ours" },
      ]),
    diagnosis: () =>
      Promise.resolve(
        [
          "version: 1.6.0",
          "windows: 10.0.26300",
          "gameFound: true",
          "install: installed",
          "",
          "2026-12-24T12:00:00.000Z tick: Error: ENOENT, open '<user>\\AppData\\Roaming\\Hexed\\x.json'",
        ].join("\n"),
      ),
    insights: async () => (await import("./insights.json")).default as unknown as Insights,
    async profile({ accountId } = {}) {
      if (isNew) return null;
      const crowd = (await import("../../core/crowd.json")).default as Crowd;
      const profile = { ...((await import("./profile.json")).default as unknown as Profile), crowd };
      if (!accountId) return owner ? { ...profile, person: owner.person } : profile;
      const found = (await samplePlayers()).find((player) => player.accountId === accountId);
      return found ? { ...profile, person: found, rank: found.rank && { ...found.rank, points: null } } : null;
    },
    /** One public match for every row, with invented names. */
    board: async () => (await import("./board.json")).default as unknown as Board,
    async players(text) {
      await wait(300);
      return (await samplePlayers()).filter(({ name }) => name.toLowerCase().includes(text.toLowerCase()));
    },
    lobby: async () => {
      const lobbies = (await import("./lobby.json")).default as unknown as { match: Lobby; party: Lobby };
      return state.lobby ? (state.match ? lobbies.match : lobbies.party) : null;
    },
    async plan({ heroId }) {
      await wait(500);
      const build = [start.match?.build, ...Object.values(builds)].find((known) => known?.hero.id === heroId);
      return build ? { build } : { error: "The sample data has no build for this hero. The app calculates it." };
    },
    async scenario(name) {
      // Each one starts from the match of the sample, and never from what the one before it left.
      const { match, lobby, status, gameOpen, mod, update, data, setup, heroes } = start;
      set({ match, lobby, status, gameOpen, mod, update, data, setup, heroes, notices: [], updating: null });
      isNew = name === "fresh";
      scenarios[name]?.();
    },
    async act(action) {
      await wait(350);
      switch (action.type) {
        case "settings":
          set({ settings: { ...state.settings, ...action.settings } });
          if (action.settings.usage !== undefined) set({ notices: state.notices.filter(({ id }) => id !== USAGE) });
          if (action.settings.language) sessionStorage.setItem("language", action.settings.language);
          set({ needsRestart: !state.settings.hardwareAcceleration });
          if (action.settings.minBadge !== undefined) {
            const { minBadge } = state.settings;
            const shown = state.ranks.find(({ badge }) => badge === start.settings.minBadge)?.name;
            // The sample only has the numbers of one rank, so any other box says whose they are.
            const scope = [minBadge === start.settings.minBadge ? null : shown, start.data.scope];
            set({ data: { ...state.data, scope: scope.filter(Boolean).join(", ") } });
          }
          return { ok: true, text: "Saved." };
        case "restart":
          location.reload();
          return { ok: true, text: "" };
        case "style":
          set({
            heroes: state.heroes.map((hero) =>
              hero.id !== action.heroId
                ? hero
                : { ...hero, styles: hero.styles.map((style) => ({ ...style, chosen: style.key === action.style })) },
            ),
          });
          if (state.match?.hero?.id !== action.heroId)
            return { ok: true, text: t("Saved. Your next match uses this build.") };
          set({
            status: t("Build ready. Open the shop to install it."),
            match: { ...state.match, status: "ready", delivery: "none" },
          });
          return {
            ok: true,
            text: t("Saved. Close the shop and open it again: this build takes the place of the last one."),
          };
        case "feedback":
          // A word to see the answer of a message that does not arrive.
          if (action.text.includes("offline"))
            return { ok: false, text: "The message was not sent. Your text is still here, so try again in a moment." };
          return { ok: true, text: "Sent. Thank you!" };
        case "pause":
          set({ paused: action.paused });
          return { ok: true, text: action.paused ? "Paused." : "Resumed." };
        case "support-later":
          set({ notices: [] });
          return { ok: true, text: "" };
        case "open-link":
          if (action.to === "support") set({ notices: state.notices.filter(({ id }) => id !== "support") });
          return { ok: true, text: "This is sample data, so nothing changed." };
        case "dismiss":
          set({ notices: state.notices.filter(({ id }) => id !== action.id) });
          return { ok: true, text: "" };
        case "setup":
          for (const id of action.steps) {
            const mark = (next: "running" | "done", text: string): void =>
              set({
                setup: {
                  ...state.setup,
                  running: true,
                  steps: state.setup.steps.map((step) => (step.id === id ? { ...step, state: next, text } : step)),
                },
              });
            mark("running", "");
            await wait(700);
            mark("done", "Done.");
          }
          set({ setup: { ...state.setup, running: false } });
          return { ok: true, text: "Done." };
        case "setup-close":
          set({ setup: { ...state.setup, done: action.done } });
          return { ok: true, text: "" };
        case "copy":
        case "copy-base":
        case "copy-community":
        case "copy-plan":
          return { ok: true, text: "Copied. In the shop, edit any build of the hero, paste and save." };
        default:
          return { ok: true, text: "This is sample data, so nothing changed." };
      }
    },
  };
}

/** The invented players of the sample lobby. */
async function samplePlayers(): Promise<PlayerView[]> {
  return (await import("./players.json")).default;
}
