/** Decides what Discord shows, and when: only while Deadlock runs, and only what the game itself tells friends. */
import { activityOf, type MatchMode, openPresence, type Presence, presenceAfter } from "../core/presence.ts";
import type { DiscordPresence } from "./discord.ts";
import type { CoreState } from "./orchestrator.ts";

export interface TellerOptions {
  discord: DiscordPresence;
  now(): number;
  isOn(): boolean;
  /** Asked once for each match, after its broadcast answered with the teams, and only when Discord is open. */
  modeOf(matchId: string): Promise<MatchMode | null>;
}

export function createTeller({ discord, now, isOn, modeOf }: TellerOptions) {
  let presence: Presence | null = null;
  let wasRunning: boolean | null = null;
  let mode: { matchId: string; value: MatchMode | null } | null = null;

  return {
    /** A line of the log, with its time. */
    line(line: string, at: number, me: number | null): void {
      // The first lines have no time of their own, so the first one that has it says when the game opened.
      if (!presence || (presence.place === "menu" && at < presence.openedAt)) presence = openPresence(at);
      presence = presenceAfter(presence, line, at, me);
    },
    /** The game wrote a new log. */
    restarted(): void {
      presence = null;
    },
    /** After each round, with what the app knows now. */
    update({ gameRunning, match, players, assets, paused }: CoreState): void {
      // What an old log says ends with the game that wrote it.
      if (!gameRunning && wasRunning !== false) presence = null;
      wasRunning = gameRunning;
      if (!gameRunning || paused || !isOn()) return discord.show(null);
      presence ??= openPresence(now());
      const { matchId } = presence;
      const isSame = matchId !== null && matchId === match.matchId;
      if (isSame && players && discord.isReady() && mode?.matchId !== matchId) {
        const asked = { matchId, value: null as MatchMode | null };
        mode = asked;
        void modeOf(matchId).then(
          (value) => (asked.value = value),
          () => undefined, // Without it the match has no name, and that is all.
        );
      }
      discord.show(
        activityOf(presence, {
          heroes: assets?.heroes ?? [],
          matchHeroId: isSame ? (match.roster?.heroId ?? null) : null,
          mode: mode?.matchId === matchId ? mode.value : null,
        }),
      );
    },
  };
}
