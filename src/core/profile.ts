/** What the profile shows about the player: the form of the last matches, the heroes played and each match. */
import { PROFILE_FORM, PROFILE_LIST } from "./config.ts";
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

export interface Profile {
  person: Author | null;
  rank: { name: string; image: string | null } | null;
  /** The last matches, and all of them. Null without a match that counted. */
  form: Form | null;
  all: Form | null;
  heroes: (Form & { hero: HeroView })[];
  /** Newest first. */
  list: PlayedView[];
}

function formOf(matches: readonly PlayedMatch[]): Form | null {
  const counted = matches.filter(({ won }) => won !== null);
  if (counted.length === 0) return null;
  const sum = (value: (match: PlayedMatch) => number): number =>
    counted.reduce((total, match) => total + value(match), 0);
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

export function profileOf(
  assets: Assets,
  data: { person: Author | null; badge: number | null; matches: readonly PlayedMatch[] },
): Profile {
  const matches = data.matches.toSorted((a, b) => b.at - a.at || b.matchId - a.matchId);
  const tier = assets.ranks.find((rank) => rank.tier === Math.floor((data.badge ?? 0) / 10));
  const heroes = [...Map.groupBy(matches, ({ heroId }) => heroId)].flatMap(([heroId, own]) => {
    const form = formOf(own);
    return form ? [{ ...form, hero: heroView(assets, heroId) }] : [];
  });
  return {
    person: data.person,
    rank: data.badge && tier ? { name: `${tier.name} ${data.badge % 10}`, image: tier.image ?? null } : null,
    form: formOf(matches.filter(({ won }) => won !== null).slice(0, PROFILE_FORM)),
    all: formOf(matches),
    heroes: heroes.sort((a, b) => b.matches - a.matches || a.hero.id - b.hero.id),
    list: matches.slice(0, PROFILE_LIST).map(({ heroId, ...match }) => ({ ...match, hero: heroView(assets, heroId) })),
  };
}
