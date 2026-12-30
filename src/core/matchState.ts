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
  /** The same match with other items, because an enemy got strong. It goes to the game like the first one. */
  | { type: "adjusted"; build: MatchBuild }
  /** The history already has this match: the app was restarted, or the player reconnected. */
  | { type: "restored"; build: MatchBuild; delivery: Delivery };

export const idle: MatchState = {
  status: "idle",
  matchId: null,
  foundAt: 0,
  clockAt: null,
  roster: null,
  partial: false,
  build: null,
  delivery: "none",
  attempts: 0,
  wantedAt: null,
  error: null,
};

/**
 * What the mod says when the player has a build open that is not in "My Builds": it could not be selected again, so the
 * mod leaves it alone. Common in the first opening with a hero. It is no fault, so it uses up no attempt.
 */
export const NOT_IN_LIST = "the build of the player is not in the list";
/** The player closed the store before the build was in. No fault either: the next opening takes it. */
export const STORE_CLOSED = "the store was closed";

export const isComplete = (roster: Roster | null): boolean => roster?.enemies.length === TEAM_SIZE;
/** After the build is in the game, only the player changes it: with another build, or with the "Rebuild" button. */
const isFrozen = ({ delivery }: MatchState): boolean => delivery === "imported" || delivery === "copied";
const sorted = (ids: readonly number[]): string => [...ids].sort((a, b) => a - b).join();
/** Same for two readings of the same lane, in any order. */
export const laneKey = ({ enemies, laneEnemies }: Roster): string =>
  sorted(laneEnemies.filter((id) => enemies.includes(id)));
const teamsKey = ({ heroId, enemies }: Roster): string => [heroId, sorted(enemies)].join("|");
/** Same for two readings of the same teams, in any order. */
const key = (roster: Roster): string => [teamsKey(roster), laneKey(roster)].join("|");
/** A reading without a lane does not take away the one that is known. */
function keepLane(next: Roster, known: Roster | null): Roster {
  if (next.laneEnemies.length > 0 || known?.heroId !== next.heroId) return next;
  return { ...next, laneEnemies: known.laneEnemies.filter((id) => next.enemies.includes(id)) };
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
      if (event.matchId !== state.matchId) return state;
      const roster = keepLane(event.roster, state.roster);
      if (isFrozen(state)) {
        // The lane is known after the teams. The build stays, and the main process sees whether it needs other items.
        const { roster: known } = state;
        const isLane = known && teamsKey(known) === teamsKey(roster) && laneKey(known) !== laneKey(roster);
        return isLane ? { ...state, roster } : state;
      }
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
      if (state.status !== "ready") return state;
      if (event.ok) return { ...state, status: "imported", delivery: "imported", error: null };
      const attempts = state.attempts + (event.reason === NOT_IN_LIST || event.reason === STORE_CLOSED ? 0 : 1);
      const delivery = attempts >= MAX_IMPORT_ATTEMPTS ? "failed" : state.delivery;
      return { ...state, attempts, delivery, wantedAt: null, error: event.reason };
    }
    case "copied":
      return state.status === "ready" ? { ...state, delivery: "copied", attempts: 0, error: null } : state;
    case "rebuild":
      return state.roster
        ? { ...state, status: "roster", build: null, delivery: "none", attempts: 0, wantedAt: null, error: null }
        : state;
    case "adjusted":
      return state.build && event.build.matchId === state.matchId
        ? { ...state, status: "ready", build: event.build, delivery: "none", attempts: 0, wantedAt: null, error: null }
        : state;
    case "restored":
      return event.build.matchId === state.matchId && !state.build
        ? withBuild(state, event.build, event.delivery)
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

/** A copied build too: who pressed "Copy to game" and did not paste still gets it from the mod. */
export function shouldPaste(state: MatchState, at: number): boolean {
  return (
    state.status === "ready" &&
    (state.delivery === "none" || state.delivery === "copied") &&
    state.wantedAt !== null &&
    at - state.wantedAt < WANT_FRESH_MS
  );
}
