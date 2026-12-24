/** What a group of matches of the player says. The screens use it too, so it imports nothing that needs Node. */
import type { Crowd, CrowdMetric } from "./crowd.ts";
import type { Form, PlayedMatch, PlayedView, Stats } from "./profile.ts";

type Result = Omit<PlayedMatch, "heroId">;
export function formOf(matches: readonly Result[]): Form | null {
  const counted = matches.filter(({ won }) => won !== null);
  if (counted.length === 0) return null;
  const sum = (value: (match: Result) => number): number => counted.reduce((total, match) => total + value(match), 0);
  return {
    wins: counted.filter(({ won }) => won).length,
    matches: counted.length,
    kda:
      sum(({ kills, assists }) => kills + assists) /
      Math.max(
        1,
        sum(({ deaths }) => deaths),
      ),
    soulsPerMinute: sum(({ souls }) => souls) / Math.max(1, sum(({ duration }) => duration) / 60),
    since: Math.min(...counted.map(({ at }) => at)),
  };
}

export const isIn = ({ at }: { at: number }, { since, until }: { since: number; until: number }): boolean =>
  at >= since && at < until;

/** Null without a match that counted. The list comes newest first. */
export function statsOf(list: readonly PlayedView[]): Stats | null {
  const counted = list.filter(({ won }) => won !== null);
  const all = formOf(counted);
  const newest = counted[0];
  if (!all || !newest) return null;
  const mean = (value: (match: PlayedView) => number): number =>
    counted.reduce((total, match) => total + value(match), 0) / counted.length;
  const change = counted.findIndex(({ won }) => won !== newest.won);
  const run = change < 0 ? counted.length : change;
  let [best, now] = [0, 0];
  for (const { won } of counted) best = Math.max(best, (now = won ? now + 1 : 0));
  const ranked = counted.filter((match) => match.ranked);
  return {
    all,
    heroes: [...Map.groupBy(counted, ({ hero }) => hero.id).values()]
      .flatMap((own) => {
        const [form, hero] = [formOf(own), own[0]?.hero];
        return form && hero ? [{ ...form, hero }] : [];
      })
      .sort((a, b) => b.matches - a.matches || a.hero.id - b.hero.id),
    kills: mean(({ kills }) => kills),
    deaths: mean(({ deaths }) => deaths),
    assists: mean(({ assists }) => assists),
    duration: mean(({ duration }) => duration),
    played: counted.reduce((total, { duration }) => total + duration, 0),
    ranked: { wins: ranked.filter(({ won }) => won).length, matches: ranked.length },
    streak: newest.won ? run : -run,
    bestStreak: best,
    mostKills: Math.max(...counted.map(({ kills }) => kills)),
    mostSouls: Math.max(...counted.map(({ souls }) => souls)),
  };
}

export interface Standing {
  side: "top" | "bottom";
  /** From 1 to 50. */
  percent: number;
}

/** "Top 12" is better than 88% of the players. Fewer deaths are better. */
export function standingOf(crowd: Crowd, metric: CrowdMetric, value: number): Standing {
  const list = crowd.metrics[metric];
  // Several steps can have the same value, as with a win rate of 50%: the player stands in the middle of them.
  const under = list.filter((step) => step < value).length;
  const same = list.filter((step) => step === value).length;
  const share = (under + same / 2) / list.length;
  const better = metric === "deaths" ? 1 - share : share;
  const side = better >= 0.5 ? "top" : "bottom";
  const percent = Math.round((side === "top" ? 1 - better : better) * 100);
  return { side, percent: Math.min(50, Math.max(1, percent)) };
}
