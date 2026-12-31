/** What the profile shows about the player: the form of the last matches, the heroes played and each match. */
import type { Crowd } from "./crowd.ts";
import { type RankView, rankView } from "./lobby.ts";
import { isIn } from "./record.ts";
import type { Assets, Author } from "./types.ts";
import { type HeroView, heroView } from "./view.ts";

/** One match of the player, as the API tells it. */
export interface PlayedMatch {
  matchId: number;
  heroId: number;
  /** Start, in seconds. */
  at: number;
  duration: number;
  /** Null when the match did not count, such as one that somebody abandoned. */
  won: boolean | null;
  kills: number;
  deaths: number;
  assists: number;
  souls: number;
  ranked: boolean;
  /** Street Brawl: its matches never mix with the others, because everybody has far more souls there. */
  brawl: boolean;
  /** Progress of the rank that the match gave or took. */
  change: number | null;
}

export type PlayedView = Omit<PlayedMatch, "heroId"> & { hero: HeroView };

/** Results of a group of matches. The averages use only the matches that counted. */
export interface Form {
  wins: number;
  matches: number;
  /** Kills and assists for each death. */
  kda: number;
  soulsPerMinute: number;
  /** Start of the oldest match, in seconds. */
  since: number;
}

/** One ranked season of the game. The times are in seconds. */
export interface Season {
  id: string;
  name: string;
  since: number;
  until: number;
  /** Rank points of each division of a rank, up to the next one. */
  steps: number[];
}

/** The rank after the last ranked match, and the points of the whole ladder at that moment. */
export interface LastRank {
  badge: number;
  progress: number | null;
  at: number;
}

export interface Profile {
  person: Author | null;
  /** "points" is what the player has in the division, of what it takes. */
  rank: (RankView & { points: { have: number; need: number } | null }) | null;
  /** The seasons that the player has matches in, newest first. */
  seasons: Pick<Season, "id" | "name" | "since" | "until">[];
  /** Every match, newest first. */
  list: PlayedView[];
  /** When the API gave these matches, in ms. */
  at: number;
  /** The numbers of other players, to compare with. */
  crowd: Crowd | null;
  /** The player asked the service to share nothing. */
  isHidden?: boolean;
}

/** What a group of matches says. */
export interface Stats {
  all: Form;
  heroes: (Form & { hero: HeroView })[];
  /** Means of one match. */
  kills: number;
  deaths: number;
  assists: number;
  duration: number;
  /** Time in these matches, in seconds. */
  played: number;
  ranked: { wins: number; matches: number };
  /** Matches with the same result up to the newest one: positive for wins, negative for losses. */
  streak: number;
  bestStreak: number;
  mostKills: number;
  mostSouls: number;
}

/** Eternus has no points per division: the game shares it out every day. */
const LAST_TIER = 11;
/** The API gives the points of the whole ladder, where every rank takes the same. */
function pointsOf(last: LastRank, seasons: readonly Season[]): { have: number; need: number } | null {
  const [tier, division] = [Math.floor(last.badge / 10), last.badge % 10];
  const steps = seasons.find(({ since, until }) => last.at >= since && last.at < until)?.steps ?? [];
  const need = steps[division - 1];
  if (last.progress === null || need === undefined || tier >= LAST_TIER) return null;
  const sum = (list: readonly number[]): number => list.reduce((total, step) => total + step, 0);
  const have = last.progress - (tier - 1) * sum(steps) - sum(steps.slice(0, division - 1));
  return have >= 0 && have <= need ? { have, need } : null;
}

export function profileOf(
  assets: Assets,
  data: {
    person: Author | null;
    rank: LastRank | null;
    seasons: readonly Season[];
    matches: readonly PlayedMatch[];
    at: number;
    crowd?: Crowd | null;
    isHidden?: boolean;
  },
): Profile {
  const matches = data.matches.toSorted((a, b) => b.at - a.at || b.matchId - a.matchId);
  const rank = rankView(assets, data.rank?.badge);
  return {
    person: data.person,
    rank: rank && data.rank ? { ...rank, points: pointsOf(data.rank, data.seasons) } : null,
    seasons: data.seasons
      .filter((season) => matches.some((match) => isIn(match, season)))
      .toSorted((a, b) => b.since - a.since)
      .map(({ id, name, since, until }) => ({ id, name, since, until })),
    list: matches.map(({ heroId, ...match }) => ({ ...match, hero: heroView(assets, heroId) })),
    at: data.at,
    crowd: data.crowd ?? null,
    ...(data.isHidden ? { isHidden: true } : {}),
  };
}
