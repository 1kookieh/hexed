/**
 * Where a player stands among the players of the last month. The project takes some thousand accounts at random from
 * the ones that played, and only keeps the numbers of the whole group: who they are is not in the file.
 */
import { z } from "zod";
import { MIN_CROWD_MATCHES } from "./config.ts";

export const CROWD_METRICS = ["winRate", "kda", "soulsPerMinute", "kills", "deaths", "assists"] as const;
export type CrowdMetric = (typeof CROWD_METRICS)[number];
/** The value that each percent of the players stays under, from 0 to 100. */
const steps = z.array(z.number()).length(101);
export const crowdSchema = z.object({
  at: z.number(),
  players: z.number().int(),
  metrics: z.object({
    winRate: steps,
    kda: steps,
    soulsPerMinute: steps,
    kills: steps,
    deaths: steps,
    assists: steps,
  }),
});
export type Crowd = z.infer<typeof crowdSchema>;

/** The matches of one player with one hero. */
export interface CrowdRow {
  accountId: number;
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  /** In seconds. */
  time: number;
  souls: number;
}

export function crowdOf(rows: readonly CrowdRow[], at: number): Crowd | null {
  const players = [...Map.groupBy(rows, ({ accountId }) => accountId).values()]
    .map((own) => {
      const sum = (value: (row: CrowdRow) => number): number => own.reduce((total, row) => total + value(row), 0);
      const [matches, kills, deaths, assists] = [
        sum((row) => row.matches),
        sum((row) => row.kills),
        sum((row) => row.deaths),
        sum((row) => row.assists),
      ];
      return {
        matches,
        winRate: sum(({ wins }) => wins) / matches,
        kda: (kills + assists) / Math.max(1, deaths),
        soulsPerMinute: sum(({ souls }) => souls) / Math.max(1, sum(({ time }) => time) / 60),
        kills: kills / matches,
        deaths: deaths / matches,
        assists: assists / matches,
      };
    })
    .filter(({ matches }) => matches >= MIN_CROWD_MATCHES);
  if (players.length < 101) return null;
  const metric = (key: CrowdMetric): number[] => {
    const sorted = players.map((player) => player[key]).sort((a, b) => a - b);
    return Array.from({ length: 101 }, (_, percent) => {
      const value = sorted[Math.round((percent / 100) * (sorted.length - 1))] ?? 0;
      return Math.round(value * 10_000) / 10_000;
    });
  };
  return {
    at,
    players: players.length,
    metrics: {
      winRate: metric("winRate"),
      kda: metric("kda"),
      soulsPerMinute: metric("soulsPerMinute"),
      kills: metric("kills"),
      deaths: metric("deaths"),
      assists: metric("assists"),
    },
  };
}
