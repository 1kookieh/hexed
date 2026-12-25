/** The two lists of the Planner. The screens run this, so it stays apart from everything that needs Node. */
import { K, MIN_LIFT } from "./config.ts";
import type { Insights, ItemRow } from "./insights.ts";

export interface RankedItem {
  row: ItemRow;
  /** Sum of the logarithms over the team, so exp(score) is how much more often it is bought. */
  score: number;
  /** Matches of the enemy with the most data: a sum would count one match several times. */
  matches: number;
}

/** Counters that all heroes buy more often against this team, by the same score that a match uses. */
export function rankItems({ items }: Insights, enemies: readonly number[]): RankedItem[] {
  return items
    .filter(({ counter }) => counter)
    .map((row): RankedItem => {
      const team = row.against.filter(({ heroId }) => enemies.includes(heroId));
      return {
        row,
        score: team.reduce((sum, { value }) => sum + value, 0),
        matches: Math.max(...team.map(({ matches }) => matches)),
      };
    })
    .filter(({ score }) => score >= MIN_LIFT)
    .sort((a, b) => b.score - a.score || a.row.item.id - b.row.item.id);
}

export interface RankedHero {
  heroId: number;
  /** Average change against the enemies with data, each pulled towards zero when its sample is small. */
  change: number;
  /** Matches of the enemy with the most data: a sum would count one match several times. */
  matches: number;
  /** Enemies with enough matches. */
  known: number;
}

/** Heroes that win more than they usually do against this team. */
export function rankHeroes({ duels }: Insights, enemies: readonly number[]): RankedHero[] {
  return duels
    .filter(({ heroId }) => !enemies.includes(heroId))
    .flatMap(({ heroId, list }): RankedHero[] => {
      const team = list.filter(({ enemyId }) => enemies.includes(enemyId));
      if (team.length === 0) return [];
      const sum = team.reduce((total, { change, matches }) => total + (change * matches) / (matches + K), 0);
      return [
        {
          heroId,
          change: sum / team.length,
          matches: Math.max(...team.map(({ matches }) => matches)),
          known: team.length,
        },
      ];
    })
    .sort((a, b) => b.change - a.change || a.heroId - b.heroId);
}
