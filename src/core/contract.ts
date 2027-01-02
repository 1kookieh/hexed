/** Everything that crosses between the main process and the screens. */
import type { Mark } from "./rising.ts";
import { z } from "zod";
import { BADGE_LOWEST } from "./config.ts";
import { LANGUAGE_CODES, type LanguageCode } from "./text.ts";
import type { Delivery, MatchStatus } from "./matchState.ts";
import { type HeroArt } from "./types.ts";
import type { ItemText } from "./itemText.ts";
import type { Insights } from "./insights.ts";
import type { Lobby } from "./lobby.ts";
import type { PlayerView } from "./players.ts";
import type { Board } from "./board.ts";
import type { Profile } from "./profile.ts";
import type { BrokerView } from "./broker.ts";
import type { TierList } from "./tiers.ts";
import type { BrawlView, BuildView, HeroPage, HeroView } from "./view.ts";

export const SETUP_STEPS = ["account", "log", "mod", "builds", "startup"] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number];

export const setupStepSchema = z.object({
  id: z.enum(SETUP_STEPS),
  state: z.enum(["pending", "running", "done", "waiting", "failed"]),
  /** Result or reason, in words. */
  text: z.string(),
});
export type SetupStep = z.infer<typeof setupStepSchema>;

export interface Notice {
  id: string;
  tone: "info" | "warning" | "danger";
  title?: string;
  text: string;
  /** A screen that says more. Opening it also dismisses the notice. */
  link?: { label: string; to: string };
  /** The cause is still there, so it cannot be dismissed. It leaves on its own. */
  sticky?: true;
  action?: { label: string; action: Action };
  /** Ways to close it, in the place of "Dismiss". */
  answers?: { label: string; action: Action }[];
}

export interface MatchView {
  matchId: string;
  status: MatchStatus;
  delivery: Delivery;
  hero: HeroView | null;
  enemies: HeroView[];
  laneEnemies: number[];
  partial: boolean;
  build: BuildView | null;
}

export interface HeroRow extends HeroView {
  art: HeroArt;
  /** Result of the hero at the chosen rank. "pick" is the share of matches with the hero. */
  numbers: { winRate: number; matches: number; pick: number } | null;
  /** "waiting" goes into the game when Deadlock closes. "none" has no build at all. */
  base: "installed" | "waiting" | "preparing" | "off" | "none";
  /** One base per way to play the hero, the main one first. The match build starts from the chosen one. */
  styles: {
    key: string;
    name: string;
    /** Focus ability name when the hero has more than one base of the same style. */
    focus?: string;
    winRate: number;
    matches: number;
    at: number;
    chosen: boolean;
    /** What it stands out for among the bases of every hero. */
    mark: Mark | null;
  }[];
  /** Why there is no base. */
  reason: string | null;
  lastMatchAt: number | null;
}

export interface BackupRow {
  id: string;
  at: number;
  label: string;
}

/** A package in the addons folder of the game. */
export interface ModRow {
  file: string;
  /** What it changes, such as "Sounds". Empty when the file cannot be read. */
  changes: string[];
  /** "off" is a mod that a mod manager keeps there without loading it. */
  state: "ours" | "on" | "off" | "rival";
}

export interface HistoryRow {
  matchId: string;
  at: number;
  hero: HeroView;
  enemies: HeroView[];
  swaps: number;
  delivery: Delivery;
  partial: boolean;
}

export const settingsSchema = z.object({
  minBadge: z.number().int().min(BADGE_LOWEST).max(116),
  accountId: z.number().int().positive().nullable(),
  keepSelected: z.boolean(),
  startWithWindows: z.boolean(),
  /** Without the mod, the build of the match goes to the clipboard as soon as it is ready. */
  autoCopy: z.boolean(),
  /** The mod writes the grade and the share of the picks on the cards of Street Brawl and of the Broker. */
  brokerLabels: z.boolean(),
  /** The mod marks the next ability point in Street Brawl. */
  brawlSkills: z.boolean(),
  /** The mod writes the time until the next objectives beside the minimap. */
  objectiveTimers: z.boolean(),
  /** The mod writes the time until the ultimate of each teammate under the portrait. */
  ultTimers: z.boolean(),
  /** The mod lists the counter items for this match and when to buy each one while the shop is open. */
  shopCounters: z.boolean(),
  /** A Windows notification when the build of the match is ready. */
  notify: z.boolean(),
  /** That notification makes a sound. */
  notifySound: z.boolean(),
  /** The window comes up with that build, without the focus. */
  showOnMatch: z.boolean(),
  /** Discord shows the hero, the party and the time of the game, with the icon of Hexed. */
  discord: z.boolean(),
  /** New versions of the app download by themselves. */
  autoUpdate: z.boolean(),
  /** Closing the window leaves the app next to the clock. */
  closeToTray: z.boolean(),
  /** The graphics card draws the window. Read once, when the app starts. Without it nothing in the window moves. */
  hardwareAcceleration: z.boolean(),
  /** "season" is the winter theme from December 1 to January 6, and the classic one after it. */
  theme: z.enum(["season", "christmas", "classic"]),
  /** What moves in the Christmas theme: the snow and the lights. */
  snow: z.boolean(),
  /** The screen that the app opens with. */
  startScreen: z.enum(["match", "lobby", "planner", "heroes", "items", "profile"]),
  language: z.enum(LANGUAGE_CODES),
  /** Language of hero, item and ability names in the app and in the builds. Null follows the app language. */
  namesLanguage: z.enum(LANGUAGE_CODES).nullable(),
  /** In percent. */
  textSize: z.literal([100, 112, 125]),
  strongContrast: z.boolean(),
  /** The Heroes screen as a table and not as cards. */
  heroesTable: z.boolean(),
  /** Sends what "Usage" in src/core/usage.ts says, once a day. Null until the player saw the question: nothing goes. */
  usage: z.boolean().nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;

/**
 * "available" is a version that waits for a click: this copy came without the installer, or it has no key to check a
 * release with, and then only the page opens. "refused" is one without a valid signature.
 */
export interface UpdateView {
  version: string;
  status: "none" | "available" | "downloading" | "ready" | "refused";
  next: string | null;
  /** False when nobody can download the releases, as while their repository is private. Then the app offers nothing. */
  reachable: boolean;
  /** This copy downloads and installs signed versions by itself. */
  automatic: boolean;
  isChecking: boolean;
  /** How much of the download is here, from 0 to 100. */
  percent: number;
}

/** The installer brings an uninstaller. The Store updates and removes its copy by itself. */
export type Edition = "setup" | "portable" | "store";

export interface AppState {
  /** The one of the texts since the app started. Another one in the settings waits for the next start. */
  language: LanguageCode;
  /** The one of hero and item names since the app started. Null follows the app language. */
  namesLanguage: LanguageCode | null;
  update: UpdateView;
  /** A setting only counts after the app starts again. */
  needsRestart: boolean;
  /** False until the lists of heroes and items are loaded for the first time. */
  loaded: boolean;
  setup: {
    /** The player left the setup. Settings opens it again. */
    done: boolean;
    running: boolean;
    steps: SetupStep[];
  };
  /** One sentence about the current match. */
  status: string;
  match: MatchView | null;
  /** Changes when the players do. Null while nobody is known. */
  lobby: string | null;
  paused: boolean;
  gameOpen: boolean;
  mod: "active" | "installed" | "missing";
  /** "key" changes when any number of the heroes does. "scope" is the rank and the period of these numbers. */
  data: { at: number | null; offline: boolean; key: string; scope: string | null };
  /** What the player waits for after choosing another rank. Null when the builds are already of that rank. */
  rankChange: string | null;
  /** Progress of the daily calculation while it runs. */
  updating: { done: number; total: number } | null;
  heroes: HeroRow[];
  /** An event with the Broker is on. */
  hasBroker: boolean;
  /** This copy of the app has where to send the usage data to. */
  hasUsage: boolean;
  notices: Notice[];
  settings: Settings;
  ranks: { badge: number; name: string; image: string | null }[];
  hasApiKey: boolean;
  /** Something of Hexed is in Steam or in the game. */
  hasChanges: boolean;
  edition: Edition;
  /** "chosen" tells that the player picked the game folder by hand. */
  folders: { game: string | null; chosen: boolean; data: string };
}

/** What a player can write to the author. */
export const FEEDBACK_KINDS = ["bug", "idea", "opinion"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_LENGTH = { text: 2000, contact: 100 };

/** Slot key of a base: "gun", "support", or "spirit:548943648" for ability-focused sub-builds. */
export const styleSlotSchema = z.string().regex(/^(?:gun|spirit|melee|tank|support)(?::\d+)?$/);

export const actionSchema = z.discriminatedUnion("type", [
  /** Only the steps that the player chose. The account always goes along. */
  z.object({ type: z.literal("setup"), steps: z.array(z.enum(SETUP_STEPS)).min(1).max(SETUP_STEPS.length) }),
  z.object({ type: z.literal("setup-close"), done: z.boolean() }),
  z.object({ type: z.literal("settings"), settings: settingsSchema.partial() }),
  z.object({ type: z.literal("api-key"), key: z.string().regex(/^[\x21-\x7e]{0,200}$/) }),
  /** One of the builds of the match. */
  z.object({ type: z.literal("copy") }),
  z.object({ type: z.literal("copy-base"), heroId: z.number().int().positive(), style: styleSlotSchema }),
  z.object({ type: z.literal("copy-community"), buildId: z.number().int().positive() }),
  /** The last build made in the Planner. */
  z.object({ type: z.literal("copy-plan"), style: styleSlotSchema.optional() }),
  /** Puts the builds in the game first, and then opens it. */
  z.object({ type: z.literal("play") }),
  /** Looks for a new version of the app, or restarts into the one that is ready. */
  z.object({ type: z.literal("update"), step: z.enum(["check", "apply"]) }),
  /** Which base the match build of this hero starts from. */
  z.object({ type: z.literal("style"), heroId: z.number().int().positive(), style: styleSlotSchema }),
  z.object({ type: z.literal("rebuild") }),
  z.object({ type: z.literal("restart") }),
  z.object({ type: z.literal("mod"), install: z.boolean() }),
  z.object({ type: z.literal("remove-builds") }),
  z.object({ type: z.literal("restore"), id: z.string().regex(/^\d+_[a-z]+(?:-\d+)?_[0-9a-f]{16}\.bak$/) }),
  /** Asks for the folder of Deadlock, or goes back to finding it. The path never comes from the screen. */
  z.object({ type: z.literal("game-folder"), choose: z.boolean() }),
  z.object({ type: z.literal("open-folder"), folder: z.enum(["game", "backups", "data"]) }),
  /** Takes out of Steam and of the game everything that Hexed put there. */
  z.object({ type: z.literal("undo") }),
  /** Deletes what the app wrote in its folder, and closes it. */
  z.object({ type: z.literal("delete-data") }),
  /** Closes the app and opens the uninstaller, which asks before it deletes anything. */
  z.object({ type: z.literal("uninstall") }),
  /** Writes the report that "diagnosis" showed last to a file that the player chooses. */
  z.object({ type: z.literal("save-diagnosis") }),
  /** The list of Windows with the apps that start with it. */
  z.object({ type: z.literal("startup-apps") }),
  /** The address never comes from the screen. */
  z.object({
    type: z.literal("open-link"),
    to: z.enum(["privacy", "api-privacy", "mod-manager", "changes", "support", "game-news", "discord"]),
  }),
  /** A message to the author. With "withReport", the report that "diagnosis" showed last goes along. */
  z.object({
    type: z.literal("feedback"),
    kind: z.enum(FEEDBACK_KINDS),
    text: z.string().trim().min(1).max(FEEDBACK_LENGTH.text),
    contact: z.string().trim().max(FEEDBACK_LENGTH.contact),
    withReport: z.boolean(),
  }),
  z.object({ type: z.literal("pause"), paused: z.boolean() }),
  z.object({ type: z.literal("dismiss"), id: z.string().max(40) }),
  /** Asks for a donation again after the next match. */
  z.object({ type: z.literal("support-later") }),
  z.object({ type: z.literal("window"), step: z.enum(["minimize", "maximize", "close"]) }),
  /** Brings the main window to the front, on a screen when there is one. */
  z.object({ type: z.literal("open"), place: z.enum(["settings"]).optional() }),
  z.object({ type: z.literal("quit") }),
]);
export type Action = z.infer<typeof actionSchema>;

/** The text says what happened, or what to do when it did not work. */
export interface ActionResult {
  ok: boolean;
  text: string;
}

/** A team that the player wrote by hand. */
export const planSchema = z.object({
  heroId: z.number().int().positive(),
  enemies: z.array(z.number().int().positive()).min(1).max(6),
});
export type Plan = z.infer<typeof planSchema>;
export type PlanResult = { build: BuildView } | { error: string };

export const profileSchema = z.object({
  /** Without one, the player of this computer. */
  accountId: z.number().int().positive().max(4_294_967_295).optional(),
  /** Asks Steam again. Only for the player of this computer. */
  refresh: z.boolean().optional(),
});
export type ProfileRequest = z.infer<typeof profileSchema>;

export const boardSchema = z.object({
  matchId: z.number().int().positive(),
  /** Whose history this is. Without one, the player of this computer. */
  accountId: profileSchema.shape.accountId,
});
export type BoardRequest = z.infer<typeof boardSchema>;

/** Without a hero, the numbers of all of them. */
const heroOrAll = z.number().int().positive().nullable();
export const tierSchema = z.object({
  heroId: heroOrAll,
  /** Start of an older patch, one of "patches". Null for the current one. */
  patch: z.number().int().positive().nullable(),
  /** The heroes in Street Brawl, at all ranks in the last days. The rest of the request does not count then. */
  brawl: z.boolean().optional(),
});
export type TierRequest = z.infer<typeof tierSchema>;

export const brokerSchema = z.object({
  heroId: heroOrAll,
  minBadge: z.number().int().min(BADGE_LOWEST).max(116),
});
export type BrokerRequest = z.infer<typeof brokerSchema>;

/** A patch of the game: when it came out, in seconds, its name when Valve gave one, and highlight lines. */
export interface Patch {
  start: number;
  name: string | null;
  lines?: string[];
}

/** What the preload offers to the screens. */
export interface Bridge {
  state(): Promise<AppState>;
  onState(listener: (state: AppState) => void): () => void;
  hero(heroId: number): Promise<HeroPage | null>;
  /** Grades at the rank of the builds. Null while there are no numbers. */
  tiers(request: TierRequest): Promise<TierList | null>;
  /** The patches that the tier lists know, newest first. */
  patches(): Promise<Patch[]>;
  /** Descriptions of the items, by ID, as in the shop of the game. */
  itemTexts(): Promise<Record<number, ItemText>>;
  /** What players take from the Broker during an event. Null without one. */
  broker(request: BrokerRequest): Promise<BrokerView | null>;
  /** The items and the ability points of Street Brawl for a hero, at all ranks. Null while there are no numbers. */
  brawl(heroId: number): Promise<BrawlView | null>;
  history(): Promise<HistoryRow[]>;
  past(matchId: string): Promise<BuildView | null>;
  backups(): Promise<BackupRow[]>;
  mods(): Promise<ModRow[]>;
  /** The report for support, without names, accounts and keys. It only leaves with a message of the player. */
  diagnosis(): Promise<string>;
  insights(): Promise<Insights>;
  /** A player and the matches. Null when the data is not known. */
  profile(request?: ProfileRequest): Promise<Profile | null>;
  /** The scoreboard of a match that ended. Null while the service does not have it. */
  board(request: BoardRequest): Promise<Board | null>;
  /** Players with this name, the best rank first. Null when the search did not work. */
  players(text: string): Promise<PlayerView[] | null>;
  /** The players of the match, or the party outside one. Null when nobody is known. */
  lobby(): Promise<Lobby | null>;
  /** The build of a hero against any team, or why there is none. */
  plan(plan: Plan): Promise<PlanResult>;
  act(action: Action): Promise<ActionResult>;
  /** Only with sample data: changes the state shown. */
  scenario?(name: string): Promise<void>;
}
