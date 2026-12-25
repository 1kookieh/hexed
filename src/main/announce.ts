import type { Settings } from "../core/contract.ts";
import type { MatchState } from "../core/matchState.ts";

/** An app that opens in the middle of a match has nothing new to say. */
const LIMIT_MS = 10 * 60_000;

export interface Announcer {
  now(): number;
  settings(): Pick<Settings, "notify" | "notifySound" | "showOnMatch">;
  /** Brings the window back without taking the keyboard from the game. */
  reveal(): void;
  notify(options: { silent: boolean }): void;
}

/** Says once per match that its build is ready. Gets every change of the match. */
export function createAnnouncer({ now, settings, reveal, notify }: Announcer) {
  let told = "";
  return ({ build, status, matchId }: MatchState, startedAt: number): void => {
    if (!build || !matchId || told === matchId || status === "ended") return;
    told = matchId;
    if (now() - startedAt > LIMIT_MS) return;
    const { notify: isOn, notifySound, showOnMatch } = settings();
    if (showOnMatch) reveal();
    if (isOn) notify({ silent: !notifySound });
  };
}
