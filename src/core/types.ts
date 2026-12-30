/** Types shared by calculation, data, game, main process and interface. */

import type { Level } from "./abilities.ts";

export type SlotType = "weapon" | "vitality" | "spirit";
export type Phase = "early" | "mid" | "late";
export const PHASES: readonly Phase[] = ["early", "mid", "late"];
/** Part of the purchase path. "hyper" is what an average match does not pay for: it only comes in a long one. */
export type Step = Phase | "hyper";
export const STEPS: readonly Step[] = [...PHASES, "hyper"];

/** Addresses of the game's art for a hero, and the color that the game gives it. */
export interface HeroArt {
  /** Half-length portrait without a background. */
  card: string | null;
  background: string | null;
  /** Name drawn as a logo, in SVG. */
  logo: string | null;
  /** "#AC6133" */
  color: string | null;
}

export interface Hero {
  id: number;
  className: string;
  name: string;
  image: string | null;
  art: HeroArt;
  /** IDs of the four abilities, in bar order. */
  abilities: number[];
  /** What each level gives. Without it, no step of the ability order has a level. */
  levels?: Level[];
  /** What the game says of a player who is in the Hideout with this hero, as in "Gambling In The Hideout". */
  hideout?: string;
  /** Path of the model in the game, as console.log names it: "models/heroes_staging/archer/archer". */
  model?: string;
}

/** What an item does to the enemies or against them, the most telling first. */
export const EFFECTS = [
  "healing",
  "silence",
  "stun",
  "damage",
  "fireRate",
  "health",
  "bulletShred",
  "spiritShred",
  "parry",
  "death",
  "cleanse",
  "returns",
  "barrier",
  "bullets",
  "spirit",
  "melee",
  "debuffs",
  "slow",
] as const;
export type Effect = (typeof EFFECTS)[number];

/** What an item gives to who buys it. */
export type Gain =
  | "again"
  | "souls"
  | "monsters"
  | "invisible"
  | "allies"
  | "heals"
  | "chain"
  | "crit"
  | "headshot"
  | "spiritShots"
  | "pierce"
  | "close"
  | "far"
  | "charges"
  | "cooldown"
  | "duration"
  | "range"
  | "abilityHeal"
  | "bulletHeal"
  | "meleeHeal"
  | "healing"
  | "melee"
  | "gun"
  | "fireRate"
  | "ammo"
  | "velocity"
  | "power"
  | "stamina"
  | "speed"
  | "regen"
  | "health"
  | SlotType;

/** When to use an item that the player has to activate. */
export type Use = "before" | "after" | "cleanse" | "move" | "attack" | "ally" | "guard" | "enemy" | "any";

export interface Item {
  id: number;
  className: string;
  name: string;
  tier: number;
  cost: number;
  slot: SlotType;
  active: boolean;
  /** Makes melee attacks stronger, whatever its slot. */
  melee: boolean;
  /** Heals, shields or buffs allies (e.g. Healing Nova, Rescue Beam, Divine Barrier, Healing Tempo). */
  support?: boolean;
  /** Protects from enemies or hinders them. The others are bought for the own hero, whoever the enemies are. */
  counter: boolean;
  /** What it does as an answer, when its numbers say so. */
  effects?: Effect[];
  /** What it gives to who buys it, the most important first. */
  gives?: Gain[];
  /** When to use it. Absent when it works by itself. */
  use?: Use;
  /** Item that needs a target ability, and whether that can be the ultimate. */
  imbue: false | "any" | "non-ultimate";
  /** IDs of the components that the upgrade consumes. */
  components: number[];
  image: string | null;
}

/** Hero ability: only what the interface shows. */
export interface Ability {
  id: number;
  className: string;
  name: string;
  image: string | null;
}

export interface Rank {
  tier: number;
  name: string;
  /** Address of the emblem. */
  image?: string;
}

export interface Assets {
  ranks: Rank[];
  heroes: Hero[];
  items: Item[];
  abilities: Ability[];
  /** Items that only the Broker gives, during an event. No build can buy them. */
  offers?: Item[];
  /** Items that only Street Brawl gives, without a price. No build can buy them. */
  legendaries?: Item[];
}

/** Rank and period actually used. Every statistic carries one. */
export interface Scope {
  minBadge: number;
  /** Unix seconds. */
  since: number;
  until: number;
}

export interface WinCount {
  wins: number;
  matches: number;
}

export interface Sample extends Scope, WinCount {}

/** What a hero does in an average match, next to its result. */
export interface HeroNumbers extends Sample {
  /** Share of the matches with this hero in them. */
  pick: number;
  perMatch: Record<HeroMeasure, number>;
}
export const HERO_MEASURES = ["kills", "deaths", "assists", "souls", "damage", "objectives", "lastHits"] as const;
export type HeroMeasure = (typeof HERO_MEASURES)[number];

/** Numbers and matchups of every hero at one rank, for the screens. */
export interface Meta {
  heroes: ReadonlyMap<number, HeroNumbers>;
  /** Hero -> enemy -> result. */
  against: ReadonlyMap<number, ReadonlyMap<number, WinCount>>;
}

/** Result of one item for one hero. */
export interface ItemStat extends WinCount {
  itemId: number;
  /** Average purchase time in seconds. */
  buyTime: number;
  /** Matches in which the item left the inventory: sold, or consumed by an upgrade. */
  sold?: number;
}

/**
 * Effect of buying the item on the chance to win, as a fraction: 0.015 is 1.5 points. The API compares it with
 * items of the same tier bought by the same hero at a similar moment and with a similar chance to win.
 */
export interface ItemPower {
  value: number;
  /** 95% interval. */
  low: number;
  high: number;
  purchases: number;
}

/** Numbers shown with an item. */
export interface ItemFacts {
  /** Share of the matches in which the item was bought. */
  share: number;
  /** Matches behind that share. */
  matches: number;
  /** Whose matches: those with this build, all matches of the players who main the hero, or everybody's. */
  group: "build" | "mains" | "all";
  /** Seconds. */
  buyTime: number;
  power?: ItemPower;
}

/** Node of the ability order tree: a prefix of the order and its result. */
export interface AbilityNode extends WinCount {
  abilities: number[];
}

/** Build from the in-game build browser. */
export interface PublishedBuild {
  heroId: number;
  buildId: number;
  authorId?: number;
  name: string;
  categories: { name: string; optional: boolean; mods: { itemId: number; imbueAbilityId?: number }[] }[];
  /** Ability IDs in spending order. */
  abilityOrder: number[];
}

/** How a build took off. */
export interface Rise {
  /** Shares of the matches with the hero: in the last days, and in the month before them. */
  now: number;
  before: number;
  /** How many last days. */
  days: number;
  /** The shares are of the items that only this style buys, and "before" is the month before the last one. */
  byItems?: true;
}

/** Published build with its result. */
export interface CommunityBuild extends PublishedBuild {
  /** Result at the rank of the app. For a build that took off: from Oracle, in the days of "rise". */
  result: Sample;
  /** Public Steam profile of the author. */
  author: Author | null;
  /** Only for a build that took off in the last days. */
  rise?: Rise;
}
export interface Author {
  name: string;
  image: string | null;
}

export interface BuildItem {
  itemId: number;
  imbueAbilityId?: number;
  /** Base only: the enemies that make players buy it. */
  against?: EnemyLift[];
  /** Match build only: how much more the whole enemy team makes players buy it. */
  team?: TeamLift;
  facts?: ItemFacts;
}

/** Extra data that the API did not deliver. The build works without it, with less precision. */
export type MissingData = "mains" | "income" | "power" | "imbue" | "matchups";

/** Way to play a hero. The key names the slot in "My Builds". */
export const STYLE_KEYS = ["gun", "spirit", "melee", "tank", "support"] as const;
export type StyleKey = (typeof STYLE_KEYS)[number];
export interface Style {
  key: StyleKey;
  name: "Gun" | "Spirit" | "Melee" | "Tank" | "Support";
}

export interface BuildSource {
  kind: "published" | "computed";
  /** Set only when the build came from the build browser. */
  buildId?: number;
  name?: string;
  isBlitz?: boolean;
  /** Other published builds of the same style, whose players count too. */
  also?: number[];
  /** Without a published build: the players who bought this item in the last days, who play this style. */
  anchor?: number;
}

/** Players who main the hero, behind the choice of the build and the purchase order. */
export interface Mains {
  players: number;
  /** Their matches with the hero in the rank and period of the base. */
  matches: number;
  /** Their matches with the published build. */
  buildMatches: number;
}

export interface Trade {
  out: number;
  in: number;
}

/** Items of a build. Only the path enters the game's purchase queue. */
export interface BuildContent {
  path: Record<Step, BuildItem[]>;
  /** Alternatives of each phase, shown next to it. */
  options: Record<Phase, BuildItem[]>;
  /** Items of the build at the end of Hyper Late without a sale that frees their slot: the player decides what leaves. */
  waiting?: BuildItem[];
  /** Expensive answers to the enemy team that found no slot, shown next to Hyper Late. Only a match build has them. */
  counters?: BuildItem[];
  /** Alternatives for the whole match, shown at the bottom. */
  situational: BuildItem[];
  /** Items to sell when the slots are full, first to last. */
  sell: number[];
  /** Sales that the path needs, in order, with the item that takes each slot. */
  trades?: Trade[];
}

export interface BaseBuild extends BuildContent {
  heroId: number;
  style: Style;
  /** Focus ability ID when a hero has more than one base of the same style (e.g. Grey Talon 1 vs 4). */
  focus?: number;
  source: BuildSource;
  /** Up to 16 ability IDs: the first occurrence unlocks, the others upgrade. */
  abilityOrder: number[];
  /** Items that the match build never swaps. */
  core: number[];
  /** Result of the published builds together. With "mains" and only one build, only in their matches. */
  sample: Sample;
  mains?: Mains;
  /** Replacements made during cleanup. */
  cleanup: { outItemId: number; inItemId: number; reason: "abandoned" | "weaker" }[];
  missing: MissingData[];
}

/** The bases of a hero, or the reason why there is none. */
export type BaseResult =
  /** "others" are the bases of the other styles, for a hero that is played in more than one way. */
  | { heroId: number; build: BaseBuild; others?: BaseBuild[]; temporary?: boolean }
  /** Temporary: the network or the hourly limit failed, so something is missing that may come later today. */
  | { heroId: number; reason: string; temporary?: boolean };

/** How much more a hero's players buy an item against one enemy. */
export interface EnemyLift {
  heroId: number;
  /** 2 = bought twice as often as in the hero's average match. */
  ratio: number;
  /** Matches of the hero against this enemy. */
  matches: number;
  /** The numbers are from all heroes together, because this one has too few purchases. */
  everyone?: true;
}

/** How much more a hero's players are expected to buy an item against all the enemies together. */
export interface TeamLift {
  /** 2 = twice as often as in the hero's average match. */
  ratio: number;
  /** Enemies who raise it the most, at most two. */
  top?: number[];
  /** Matches behind the number, over all the enemies with data. */
  matches: number;
  /** Some of the matches are from all heroes, because this one has too few purchases. */
  everyone?: true;
  /** The enemies of the lane that call for it, when the whole team does not. They are the reason then. */
  lane?: EnemyLift[];
}

export interface Swap {
  phase: Step;
  inItemId: number;
  /** The item that made room. Without one, there were souls and slots for one more. */
  outItemId?: number;
  /** Score of the item that enters, against this team (docs/CALCULATION.md). */
  score: number;
  /** The other item was not given up: it moved to Hyper Late. */
  later: boolean;
  /** What the whole team does to the purchases of the item that enters. */
  team: TeamLift;
  /** Enemies far ahead in souls, who made the item enter in the middle of the match. */
  strong?: number[];
  /** It was in the build for later, and that enemy makes it the next purchase. */
  sooner?: true;
}

export interface Roster {
  heroId: number;
  enemies: number[];
  /** Enemies in the same lane, when known. */
  laneEnemies: number[];
}

export interface MatchBuild extends Roster, BuildContent {
  matchId: string;
  base: BaseBuild;
  swaps: Swap[];
  /** True when the read time ran out before the roster was complete. */
  partial: boolean;
  /** Enemies who were far ahead in souls at some moment of the match, and that this build already answers. */
  strong?: number[];
  /** Rank and period of the results against the enemies. */
  scope: Scope;
  /** The builds of the other styles against the same team, for a hero that is played in more than one way. */
  others?: MatchBuild[];
}
