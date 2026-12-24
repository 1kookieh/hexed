/**
 * State of the current match. Pure: time comes in with every event. The main process looks at the state
 * after each change and starts the work that is missing, so replaying a whole log is safe.
 */
import {
  LOBBY_TO_CLOCK_MS,
  MAX_IMPORT_ATTEMPTS,
  ROSTER_LIMIT_MOD_MS,
  ROSTER_LIMIT_MS,
  TEAM_SIZE,
  WANT_FRESH_MS,
} from "./config.ts";
import type { MatchBuild, Roster } from "./types.ts";

export type MatchStatus = "idle" | "found" | "roster" | "calculating" | "ready" | "imported" | "ended";
/** How the build reached the game. "copied" is the manual path. */
export type Delivery = "none" | "copied" | "imported" | "failed";

export interface MatchState {
  status: MatchStatus;
  matchId: string | null;
  foundAt: number;
  /** When the clock of this match started, if it was seen. */
  clockAt: number | null;
  roster: Roster | null;
  /** The time to read the roster ran out. */
  partial: boolean;
  build: MatchBuild | null;
  delivery: Delivery;
  /** How many builds the game already took, while the ones of the other styles are still missing. */
  placed: number;
  attempts: number;
  /** The mod asked for the build at this time. */
  wantedAt: number | null;
  error: string | null;
}

export type MatchEvent =
  | { type: "match-created"; matchId: string }
  | { type: "match-destroyed"; matchId: string }
  | { type: "clock-started" }
  | { type: "game-closed" }
  | { type: "roster"; matchId: string; roster: Roster }
  | { type: "roster-timeout"; matchId: string }
  | { type: "calculating"; matchId: string }
  | { type: "built"; build: MatchBuild }
  | { type: "failed"; matchId: string; error: string }
  | { type: "want-match" }
  | { type: "import-done"; ok: boolean; reason: string }
  | { type: "copied" }
  | { type: "rebuild" }
  /** The history already has this match: the app was restarted, or the player reconnected. */
  | { type: "restored"; build: MatchBuild; delivery: Delivery; placed?: number };

export const idle: MatchState = {
  status: "idle",
  matchId: null,
  foundAt: 0,
  clockAt: null,
  roster: null,
  partial: false,
  build: null,
  delivery: "none",
  placed: 0,
  attempts: 0,
  wantedAt: null,
  error: null,
};

export const isComplete = (roster: Roster | null): boolean => roster?.enemies.length === TEAM_SIZE;
/** After the build is in the game, only the "Rebuild" button changes it. */
const isFrozen = ({ delivery, placed }: MatchState): boolean =>
  placed > 0 || delivery === "imported" || delivery === "copied";
/** Same for two readings of the same teams, in any order. */
function key({ heroId, enemies, laneEnemies }: Roster): string {
  const lane = laneEnemies.filter((id) => enemies.includes(id));
  return [heroId, ...[enemies, lane].map((ids) => [...ids].sort((a, b) => a - b).join())].join("|");
}
export const isActive = ({ status }: MatchState): boolean => status !== "idle" && status !== "ended";

export function rosterDeadline(state: MatchState, hasMod: boolean): number {
  return (state.clockAt ?? state.foundAt + LOBBY_TO_CLOCK_MS) + (hasMod ? ROSTER_LIMIT_MOD_MS : ROSTER_LIMIT_MS);
}

/** True when there is a roster to calculate and nothing was built for it yet. */
export function needsBuild(state: MatchState): boolean {
  return state.status === "roster" && state.roster !== null && (isComplete(state.roster) || state.partial);
}

export function nextState(state: MatchState, event: MatchEvent, at: number): MatchState {
  switch (event.type) {
    case "match-created":
      // The same match again is a reconnection: keep the build.
      if (event.matchId === state.matchId) return state.status === "ended" ? resume(state) : state;
      return { ...idle, status: "found", matchId: event.matchId, foundAt: at };
    case "match-destroyed":
      return isActive(state) && event.matchId === state.matchId ? { ...state, status: "ended" } : state;
    case "game-closed":
      return isActive(state) ? { ...state, status: "ended" } : state;
    default:
  }
  if (!isActive(state)) return state;
  switch (event.type) {
    case "clock-started":
      return { ...state, clockAt: state.clockAt ?? at };
    case "roster": {
      if (event.matchId !== state.matchId || isFrozen(state)) return state;
      const { roster } = event;
      if (roster.enemies.length === 0 || new Set([roster.heroId, ...roster.enemies]).size !== roster.enemies.length + 1)
        return state;
      // A shorter reading than the one in use is a scoreboard still being drawn, or a player who left.
      if (state.roster) {
        const shorter = isComplete(state.roster) && !isComplete(roster) && roster.heroId === state.roster.heroId;
        if (shorter || key(roster) === key(state.roster)) return state;
      }
      return { ...state, status: "roster", roster, partial: state.partial && !isComplete(roster), build: null };
    }
    case "roster-timeout":
      return event.matchId === state.matchId && !isComplete(state.roster) ? { ...state, partial: true } : state;
    case "calculating":
      return needsBuild(state) && event.matchId === state.matchId
        ? { ...state, status: "calculating", error: null }
        : state;
    case "built": {
      const { build } = event;
      if (state.status !== "calculating" || build.matchId !== state.matchId || !state.roster) return state;
      // Calculated for a roster that has changed since: the new calculation is on its way.
      if (key(build) !== key(state.roster)) return state;
      return { ...state, status: "ready", build, error: null };
    }
    case "failed":
      return state.status === "calculating" && event.matchId === state.matchId
        ? { ...state, status: "roster", error: event.error }
        : state;
    case "want-match":
      return { ...state, wantedAt: at };
    case "import-done": {
      if (state.status !== "ready" || state.delivery === "copied") return state;
      if (event.ok && state.placed < (state.build?.others?.length ?? 0))
        return { ...state, placed: state.placed + 1, attempts: 0, wantedAt: null, error: null };
      if (event.ok) return { ...state, status: "imported", delivery: "imported", error: null };
      const attempts = state.attempts + 1;
      const delivery = attempts >= MAX_IMPORT_ATTEMPTS ? "failed" : "none";
      return { ...state, attempts, delivery, wantedAt: null, error: event.reason };
    }
    case "copied":
      return state.status === "ready" ? { ...state, delivery: "copied", error: null } : state;
    case "rebuild":
      return state.roster
        ? {
            ...state,
            status: "roster",
            build: null,
            delivery: "none",
            placed: 0,
            attempts: 0,
            wantedAt: null,
            error: null,
          }
        : state;
    case "restored":
      return event.build.matchId === state.matchId && !state.build
        ? withBuild({ ...state, placed: event.placed ?? 0 }, event.build, event.delivery)
        : state;
  }
}

function resume(state: MatchState): MatchState {
  if (!state.build) return { ...state, status: state.roster ? "roster" : "found" };
  return withBuild(state, state.build, state.delivery);
}

function withBuild(state: MatchState, build: MatchBuild, delivery: Delivery): MatchState {
  const { heroId, enemies, laneEnemies, partial } = build;
  const status = delivery === "imported" ? "imported" : "ready";
  return { ...state, status, build, delivery, partial, roster: { heroId, enemies, laneEnemies } };
}

/** The build that the game takes next. */
export const nextBuild = ({ build, placed }: MatchState): MatchBuild | null =>
  placed > 0 ? (build?.others?.[placed - 1] ?? null) : build;

export function shouldPaste(state: MatchState, at: number): boolean {
  return (
    state.status === "ready" &&
    state.delivery === "none" &&
    state.wantedAt !== null &&
    at - state.wantedAt < WANT_FRESH_MS
  );
}
