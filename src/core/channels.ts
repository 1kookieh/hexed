/** The names of the questions between the pages and the main process. Alone in this file, so that the preload stays small. */
export const STATE_CHANNEL = "hexed:state";
/** One channel per question, plus "act". */
export type CallName =
  | "state"
  | "hero"
  | "broker"
  | "brawl"
  | "tiers"
  | "patches"
  | "itemTexts"
  | "diagnosis"
  | "history"
  | "past"
  | "backups"
  | "mods"
  | "insights"
  | "profile"
  | "board"
  | "players"
  | "lobby"
  | "plan"
  | "act";
export const channelOf = (name: CallName): string => `hexed:${name}`;
