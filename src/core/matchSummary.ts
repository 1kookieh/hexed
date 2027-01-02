/** Statlocker-style post-match performance breakdown for one player against the lobby and their team. */
import type { Board, BoardPlayer } from "./board.ts";
import { t } from "./text.ts";

export type MatchGrade = "S+" | "S" | "A" | "B" | "C" | "D";

export interface MatchPoint {
  kind: "good" | "missed";
  text: string;
}

export interface MatchSummary {
  score: number;
  grade: MatchGrade;
  spm: number;
  spmAvg: number;
  spmDiffPct: number;
  spmRank: number;
  dpm: number;
  dpmAvg: number;
  damageSharePct: number;
  damageRank: number;
  killParticipationPct: number;
  objectives: number;
  objectivesAvg: number;
  objectivesRank: number;
  kda: number;
  deathsAvg: number;
  of: number;
  good: MatchPoint[];
  missed: MatchPoint[];
}

const gradeOf = (score: number): MatchGrade =>
  score >= 88 ? "S+" : score >= 76 ? "S" : score >= 64 ? "A" : score >= 50 ? "B" : score >= 36 ? "C" : "D";

export function matchSummary(board: Board, player: BoardPlayer): MatchSummary {
  const everyone = board.teams.flatMap(({ players }) => players);
  const of = Math.max(1, everyone.length);
  const team = board.teams.find(({ players }) => players.includes(player)) ?? board.teams[0];
  const mins = Math.max(1, board.duration / 60);
  const avg = (ofValue: (one: BoardPlayer) => number): number =>
    everyone.reduce((sum, one) => sum + ofValue(one), 0) / of;
  const rankOf = (ofValue: (one: BoardPlayer) => number): number =>
    everyone.filter((one) => ofValue(one) > ofValue(player)).length + 1;

  const spm = Math.round(player.souls / mins);
  const spmAvg = Math.max(1, Math.round(avg(({ souls }) => souls) / mins));
  const spmDiffPct = Math.round(((spm - spmAvg) / spmAvg) * 100);
  const spmRank = rankOf(({ souls }) => souls);

  const dpm = Math.round(player.damage / mins);
  const dpmAvg = Math.max(1, Math.round(avg(({ damage }) => damage) / mins));
  const teamDamage = Math.max(1, team?.players.reduce((sum, one) => sum + one.damage, 0) ?? 1);
  const damageSharePct = Math.round((player.damage / teamDamage) * 100);
  const damageRank = rankOf(({ damage }) => damage);

  const teamKills = Math.max(1, team?.kills ?? 1);
  const killParticipationPct = Math.min(100, Math.round(((player.kills + player.assists) / teamKills) * 100));

  const objectivesAvg = Math.max(1, Math.round(avg(({ objectives }) => objectives)));
  const objectivesRank = rankOf(({ objectives }) => objectives);

  const kda = (player.kills + player.assists) / Math.max(1, player.deaths);
  const deathsAvg = avg(({ deaths }) => deaths);

  const kdaScore = ({ kills, assists, deaths }: BoardPlayer): number => (kills + 0.6 * assists) / Math.max(1, deaths);
  const maxKda = Math.max(1, ...everyone.map(kdaScore));
  const maxDamage = Math.max(1, ...everyone.map(({ damage }) => damage));
  const maxSouls = Math.max(1, ...everyone.map(({ souls }) => souls));
  const maxObjectives = Math.max(1, ...everyone.map(({ objectives }) => objectives));
  const maxHealing = Math.max(1, ...everyone.map(({ healing }) => healing));
  const rawImpact =
    0.3 * (kdaScore(player) / maxKda) +
    0.25 * (player.damage / maxDamage) +
    0.2 * (player.souls / maxSouls) +
    0.15 * (player.objectives / maxObjectives) +
    0.1 * (player.healing / maxHealing);
  const score = Math.max(1, Math.min(99, Math.round(rawImpact * 100)));

  const good: MatchPoint[] = [];
  const missed: MatchPoint[] = [];

  if (player.isMvp) good.push({ kind: "good", text: t("Highest overall impact on the winning team (MVP).") });
  if (spmDiffPct >= 10)
    good.push({
      kind: "good",
      text: t("Strong farm: {spm}/min ({diff}% above match average).", { spm, diff: `+${spmDiffPct}` }),
    });
  else if (spmDiffPct <= -12)
    missed.push({
      kind: "missed",
      text: t("Behind in farm: {spm}/min ({diff}% vs match average).", { spm, diff: `${spmDiffPct}` }),
    });

  if (damageRank <= 2)
    good.push({
      kind: "good",
      text: t("Top damage pressure: #{rank} in match ({share}% of team).", { rank: damageRank, share: damageSharePct }),
    });
  else if (damageSharePct < 11)
    missed.push({
      kind: "missed",
      text: t("Low fight damage: {share}% of team total.", { share: damageSharePct }),
    });

  if (objectivesRank <= 2 && player.objectives >= objectivesAvg)
    good.push({
      kind: "good",
      text: t("High objective pressure: #{rank} in match.", { rank: objectivesRank }),
    });
  else if (player.objectives < objectivesAvg * 0.45 && board.duration >= 900)
    missed.push({
      kind: "missed",
      text: t("Low objective damage compared to the match average."),
    });

  if (killParticipationPct >= 58)
    good.push({
      kind: "good",
      text: t("High fight presence: {kp}% kill participation.", { kp: killParticipationPct }),
    });
  else if (killParticipationPct < 35 && (team?.kills ?? 0) >= 8)
    missed.push({
      kind: "missed",
      text: t("Low fight presence: {kp}% kill participation.", { kp: killParticipationPct }),
    });

  if (player.deaths <= 3 && board.duration >= 900)
    good.push({
      kind: "good",
      text: t("Clean survivability: only {deaths} deaths.", { deaths: player.deaths }),
    });
  else if (player.deaths >= 7 && player.deaths >= deathsAvg * 1.3)
    missed.push({
      kind: "missed",
      text: t("Too many deaths ({deaths} vs {avg} match average).", {
        deaths: player.deaths,
        avg: deathsAvg.toFixed(1),
      }),
    });

  return {
    score,
    grade: gradeOf(score),
    spm,
    spmAvg,
    spmDiffPct,
    spmRank,
    dpm,
    dpmAvg,
    damageSharePct,
    damageRank,
    killParticipationPct,
    objectives: player.objectives,
    objectivesAvg,
    objectivesRank,
    kda,
    deathsAvg,
    of,
    good: good.slice(0, 3),
    missed: missed.slice(0, 3),
  };
}
