import { z } from "zod";
import type { EndedMatch } from "../core/board.ts";
import {
  BRAWL_STEP_MATCHES,
  API_MIN_PURCHASES,
  CROWD_PLAYERS,
  MAJOR_PATCH_CHANGES,
  MAX_MAINS,
  MIN_BUILD_MATCHES,
  MIN_MAIN_MATCHES,
  MIN_MAINS_BUILD_MATCHES,
  MIN_MAINS_BUILD_PLAYERS,
  MIN_STYLE_PLAYERS,
  PLAYERS_FOUND,
  POPULAR_BUILDS,
} from "../core/config.ts";
import type { Patch } from "../core/contract.ts";
import type { CrowdRow } from "../core/crowd.ts";
import type { HeroBuild } from "../core/heroBuild.ts";
import type { SteamPerson } from "../core/lobby.ts";
import { accountIn, type FoundPlayer } from "../core/players.ts";
import { type BrawlStats, splitEnhanced } from "../core/broker.ts";
import type { LastRank, PlayedMatch, Season } from "../core/profile.ts";
import { spoken, spokenNames } from "../core/text.ts";
import type {
  AbilityNode,
  Assets,
  HeroNumbers,
  ItemPower,
  ItemStat,
  PublishedBuild,
  Sample,
  Scope,
  WinCount,
} from "../core/types.ts";
import { originOf, toAssets } from "./assets.ts";
import { toHeroBuild, toPublished } from "./builds.ts";
import { ApiError, type Client, type Params } from "./client.ts";
import { countChanges, type HeroPatch, heroPatches, localizedHeroPatches, patchList } from "./patches.ts";
import { type Period, sentScope } from "./periods.ts";
import {
  authoredSchema,
  badgesSchema,
  bigDaySchema,
  buildSchema,
  buildStatSchema,
  count,
  counterSchema,
  crowdRowSchema,
  curveSchema,
  endedSchema,
  foundSchema,
  gameSchema,
  heroSchema,
  heroStatSchema,
  id,
  itemSchema,
  itemStatSchema,
  itemTextSchema,
  lastRankSchema,
  patchSchema,
  playedSchema,
  playerMatchesSchema,
  playerSchema,
  powerSchema,
  profileSchema,
  rankSchema,
  seasonSchema,
  steamEventsSchema,
  treeSchema,
  wholeBuildSchema,
  type RawItemWords,
  type RawPlayed,
} from "./schemas.ts";

const HOUR_MS = 3_600_000;
/**
 * Longer than a day: the daily run renews the statistics, and everything else that day reads them from the disk.
 * Only a computer that was off for days asks again before its next run.
 */
const STATS_TTL = 30 * HOUR_MS;
/** The daily run accepts what it already has from this long ago: a run that the limit stopped goes on for free. */
export const DAILY_TTL = 6 * HOUR_MS;
const ASSETS_TTL = 24 * HOUR_MS;
/** The API itself keeps these answers for five minutes. */
const PLAYER_TTL = HOUR_MS / 12;
/** Expensive answers that a day more or less does not change: a month of souls, or of purchases of the mains. */
const SLOW_TTL = 72 * HOUR_MS;
/** Statistics of an older patch. */
const OVER_TTL = 30 * 24 * HOUR_MS;

/** Accounts in one call, as in the queries about mains. */
const CROWD_BATCH = 500;
/** Longest list of players that the API gives. */
const MAX_SCOREBOARD = 10_000;
/** Only the normal mode, unranked and ranked: no bots, private lobbies or Street Brawl. */
const NORMAL_MODE = 1;
const [UNRANKED, RANKED] = [1, 4];
const STREET_BRAWL = 4;

/** 0 is a match from before the API knew the outcome. From 3 on, the match did not count for the player. */
function wonOf({ player_match_outcome: outcome, match_result: winner, player_team: team }: RawPlayed): boolean | null {
  if (!outcome) return winner === team;
  return outcome > 2 ? null : outcome === 1;
}

const AVATAR = /^https:\/\/avatars\.(?:[a-z]+\.)*steamstatic\.com\/[\w./-]+$/;

export interface BuildCandidate extends Sample {
  heroId: number;
  buildId: number;
  players: number;
}

/** Rows with a hero in "bucket", split by hero and then by item. */
function byHero<R extends { bucket: number; item_id: number }, T>(
  rows: readonly R[],
  convert: (row: R) => T,
): Map<number, Map<number, T>> {
  const heroes = new Map<number, Map<number, T>>();
  for (const row of rows) {
    const hero = heroes.get(row.bucket) ?? new Map<number, T>();
    heroes.set(row.bucket, hero.set(row.item_id, convert(row)));
  }
  return heroes;
}

/** Players that a query is limited to. The label goes into the cache key: the list itself changes every day. */
interface Group {
  label: string;
  /** What the call sends to get only them. */
  send: () => Promise<Params>;
}
/** Some people. Who they are is only asked for when a query needs it. */
export interface Players {
  count: number;
  ids(): Promise<number[]>;
}

export type Api = ReturnType<typeof createApi>;

export function createApi(client: Client) {
  function stats<T>(
    path: string,
    schema: z.ZodType<T>,
    period: Period,
    extra: Params,
    options: { fresh?: boolean; group?: Group; ttlMs?: number; personal?: boolean; people?: z.ZodType } = {},
  ) {
    const {
      fresh = false,
      group,
      ttlMs = period.isOver ? OVER_TTL : fresh ? DAILY_TTL : STATS_TTL,
      personal = false,
      people,
    } = options;
    const params = {
      game_mode: "normal",
      min_average_badge: period.minBadge,
      min_unix_timestamp: period.since,
      ...(period.isOver || period.isPast ? { max_unix_timestamp: period.until } : {}),
      ...extra,
    };
    return client.get({
      path,
      params,
      schema,
      ttlMs,
      variant: group ? `${period.variant}|${group.label}` : period.variant,
      ...(group ? { unkeyed: group.send } : {}),
      ...(people ? { people } : {}),
      fresh,
      personal,
    });
  }
  const withAuthor = (author: boolean) =>
    author ? { schema: authoredSchema, variant: "author", personal: true } : { schema: buildSchema };
  const mainsOf = (heroId: number, players: Players): Group => ({
    label: `mains-${heroId}`,
    send: async () => ({ account_ids: (await players.ids()).join() }),
  });
  const toStat = (row: z.infer<typeof itemStatSchema>[number]): ItemStat => ({
    itemId: row.item_id,
    wins: row.wins,
    matches: row.matches,
    buyTime: row.avg_buy_time_s,
    ...(row.sold == null ? {} : { sold: row.sold }),
  });

  return {
    client,

    async assets(fresh = false): Promise<{ assets: Assets; at: number; stale: boolean }> {
      const appLanguage = spoken().game;
      const namesLanguage = spokenNames().game;
      const heroRequest = {
        path: "/v1/assets/heroes",
        params: { only_active: true, language: namesLanguage },
        schema: heroSchema,
        variant: "levels", // The same as in 1.9, for a first start without network after an update.
        ttlMs: ASSETS_TTL,
        fresh,
      };
      const itemRequest = {
        path: "/v1/assets/items",
        params: { language: namesLanguage },
        schema: itemSchema,
        ttlMs: ASSETS_TTL,
        fresh,
      };
      const [heroes, items, ranks] = await Promise.all([
        client.get(heroRequest).then((known) =>
          // Kept by a version before 2.0.3, which left the models out. Without network, they stay as they are.
          fresh || known.stale || known.data.some(({ models }) => models)
            ? known
            : client.get({ ...heroRequest, ttlMs: 0, fresh: true }),
        ),
        client.get(itemRequest).then((known) =>
          // Kept by a version before 2.2.3, which left out what an item does only when it is used.
          fresh || known.stale || known.data.some(({ tooltip_sections }) => tooltip_sections)
            ? known
            : client.get({ ...itemRequest, ttlMs: 0, fresh: true }),
        ),
        client.get({
          path: "/v1/assets/ranks",
          params: { language: appLanguage },
          schema: rankSchema,
          ttlMs: ASSETS_TTL,
          fresh,
        }),
      ]);
      return {
        assets: toAssets(
          heroes.data,
          items.data,
          ranks.data.map(({ tier, name, images }) => ({ tier, name, ...(images ? { image: images.large_webp } : {}) })),
        ),
        at: Math.min(heroes.at, items.at, ranks.at),
        stale: heroes.stale || items.stale || ranks.stale,
      };
    },

    /** Descriptions of the items of the shop, the Broker and Street Brawl, as the API writes them. */
    async itemWords(): Promise<RawItemWords[]> {
      const { data } = await client.get({
        path: "/v1/assets/items",
        params: { language: spoken().game },
        schema: itemTextSchema,
        variant: "words",
        ttlMs: ASSETS_TTL,
      });
      return data.filter((entry) => originOf(entry) !== null);
    },

    /**
     * What the last patches changed in a hero. Uses Valve's localized Steam announcements when the app is not in
     * English, and falls back to English notes from deadlock-api when Steam is unreachable or has no translation.
     */
    async heroPatches(heroId: number): Promise<HeroPatch[]> {
      const english = { language: "english" };
      const language = spoken().game;
      const steamUrl = "https://store.steampowered.com/events/ajaxgetpartnereventspageable";
      const steamParams = (l: string) => ({ clan_accountid: 45164767, offset: 0, count: 30, l });
      const [heroes, items, feed] = await Promise.all([
        client.get({
          path: "/v1/assets/heroes",
          params: { only_active: true, ...english },
          schema: heroSchema,
          variant: "levels",
          ttlMs: ASSETS_TTL,
        }),
        client.get({ path: "/v1/assets/items", params: english, schema: itemSchema, ttlMs: ASSETS_TTL }),
        client.get({ path: "/v2/patches", schema: patchSchema, ttlMs: STATS_TTL }),
      ]);
      const hero = heroes.data.find(({ id }) => id === heroId);
      if (!hero) return [];
      const abilities = [1, 2, 3, 4].flatMap(
        (slot) => items.data.find((item) => item.class_name === hero.items?.[`signature${slot}`]) ?? [],
      );
      if (language === "english") return heroPatches(feed.data, hero.name, abilities);

      const [locHeroes, locItems, enSteam, locSteam] = await Promise.all([
        client
          .get({
            path: "/v1/assets/heroes",
            params: { only_active: true, language },
            schema: heroSchema,
            variant: "levels",
            ttlMs: ASSETS_TTL,
          })
          .catch(() => null),
        client
          .get({ path: "/v1/assets/items", params: { language }, schema: itemSchema, ttlMs: ASSETS_TTL })
          .catch(() => null),
        client
          .get({
            path: steamUrl,
            params: steamParams("english"),
            schema: steamEventsSchema,
            ttlMs: STATS_TTL,
          })
          .catch(() => null),
        client
          .get({
            path: steamUrl,
            params: steamParams(language),
            schema: steamEventsSchema,
            ttlMs: STATS_TTL,
          })
          .catch(() => null),
      ]);
      if (!enSteam || !locSteam) {
        return heroPatches(feed.data, hero.name, abilities).map((patch) => ({ ...patch, english: true }));
      }
      const locHero = locHeroes?.data.find(({ id }) => id === heroId);
      const locItemById = new Map(locItems?.data.map((item) => [item.id, item.name]));
      return localizedHeroPatches({
        englishEvents: enSteam.data.events,
        localizedEvents: locSteam.data.events,
        fallbackFeed: feed.data,
        hero: { en: hero.name, local: locHero?.name ?? hero.name },
        abilities: abilities.map((ability) => ({
          id: ability.id,
          en: ability.name,
          local: locItemById.get(ability.id) ?? ability.name,
        })),
      });
    },

    /** Start of the last balance patch in seconds, or null when none is recognized. */
    async patchStart(fresh = false): Promise<number | null> {
      // Between two runs the period stays the same: another one would ask for all the statistics again.
      const ttlMs = fresh ? HOUR_MS : STATS_TTL;
      const [feed, big] = await Promise.all([
        client.get({ path: "/v2/patches", schema: patchSchema, ttlMs, fresh }),
        client.get({ path: "/v1/patches/big-days", schema: bigDaySchema, ttlMs, fresh }),
      ]);
      const notes = feed.data.filter(
        (patch) => !/street brawl/i.test(patch.title) && countChanges(patch.content ?? "") >= MAJOR_PATCH_CHANGES,
      );
      const times = [...notes.map((patch) => patch.pub_date), ...big.data]
        .map((date) => Date.parse(date) / 1000)
        .filter(Number.isFinite);
      return times.length > 0 ? Math.floor(Math.max(...times)) : null;
    },

    /** The patches that the numbers can go back to, newest first. */
    async patches(): Promise<Patch[]> {
      const newest = await this.patchStart();
      const { data } = await client.get({ path: "/v2/patches", schema: patchSchema, ttlMs: STATS_TTL });
      return newest === null ? [] : patchList(newest, data);
    },

    /**
     * What a random group of players did with each hero. The group comes from everybody who played in one hour, and
     * nobody of it goes to the disk.
     */
    async crowd(hour: number, since: number): Promise<CrowdRow[]> {
      const { data: everybody } = await client.get({
        path: "/v1/analytics/scoreboards/players",
        params: {
          ...{ game_mode: "normal", sort_by: "matches", sort_direction: "desc", min_matches: 1, limit: 10_000 },
          ...{ min_unix_timestamp: hour, max_unix_timestamp: hour + 3600 },
        },
        schema: playerSchema,
        ttlMs: 0,
        variant: "crowd",
        personal: true,
      });
      // The product spreads the numbers, so that old and new accounts have the same chance.
      const mixed = everybody
        .map((row) => row.account_id)
        .toSorted((a, b) => ((a * 7919) % 104_729) - ((b * 7919) % 104_729) || a - b)
        .slice(0, CROWD_PLAYERS);
      const rows: CrowdRow[] = [];
      for (let start = 0; start < mixed.length; start += CROWD_BATCH) {
        const { data } = await client.get({
          path: "/v1/players/hero-stats",
          params: {
            game_mode: "normal",
            min_unix_timestamp: since,
            account_ids: mixed.slice(start, start + CROWD_BATCH).join(),
          },
          schema: crowdRowSchema,
          ttlMs: 0,
          personal: true,
        });
        rows.push(
          ...data.map((row) => ({
            ...{ accountId: row.account_id, matches: row.matches_played, wins: row.wins, time: row.time_played },
            ...{ kills: row.kills, deaths: row.deaths, assists: row.assists },
            souls: (row.networth_per_min * row.time_played) / 60,
          })),
        );
      }
      return rows;
    },

    /** Published builds of all heroes, in one call. */
    async buildStats(
      period: Period,
      fresh = false,
      minMatches = MIN_BUILD_MATCHES,
      minPlayers = MIN_STYLE_PLAYERS,
    ): Promise<BuildCandidate[]> {
      const extra = { min_matches: minMatches };
      const result = await stats("/v1/analytics/hero-build-stats", buildStatSchema, period, extra, { fresh });
      const scope = sentScope(result, period);
      return result.data
        .filter((row) => row.players >= minPlayers)
        .map((row) => ({
          heroId: row.hero_id,
          buildId: row.hero_build_id,
          wins: row.wins,
          matches: row.matches,
          players: row.players,
          ...scope,
        }));
    },

    /** "isBrawl" asks for Street Brawl, at all ranks: the API refuses a rank for that mode. */
    async heroStats(period: Period, fresh = false, isBrawl = false): Promise<Map<number, HeroNumbers>> {
      const extra = isBrawl ? { game_mode: "street_brawl", min_average_badge: undefined } : {};
      const options = isBrawl ? { ttlMs: DAILY_TTL } : { fresh };
      const result = await stats("/v1/analytics/hero-stats", heroStatSchema, period, extra, options);
      const scope = sentScope(result, period);
      const rows = result.data.filter(({ matches }) => matches > 0);
      // Each match has 12 heroes, all different. Street Brawl has 8.
      const total = rows.reduce((sum, { matches }) => sum + matches, 0) / (isBrawl ? 8 : 12);
      return new Map(
        rows.map((row) => {
          const { wins, matches } = row;
          const per = (sum: number | null | undefined): number => (sum ?? 0) / matches;
          const perMatch = {
            kills: per(row.total_kills),
            deaths: per(row.total_deaths),
            assists: per(row.total_assists),
            souls: per(row.total_net_worth),
            damage: per(row.total_player_damage),
            objectives: per(row.total_boss_damage),
            lastHits: per(row.total_last_hits),
          };
          return [row.hero_id, { wins, matches, ...scope, pick: matches / total, perMatch }];
        }),
      );
    },

    /** Items of all heroes, in one call: hero -> item -> result. */
    async itemStats(period: Period, fresh = false): Promise<Map<number, Map<number, ItemStat>>> {
      const extra = { bucket: "hero", min_matches: API_MIN_PURCHASES, same_lane_filter: false };
      const { data } = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { fresh });
      return byHero(data, toStat);
    },

    /**
     * Items of one hero against each enemy, in any lane: enemy -> item -> result. Asking for one enemy at a time
     * gives the same numbers, but reads a hundred times more.
     */
    async itemStatsByEnemy(period: Period, heroId: number, fresh = false): Promise<Map<number, Map<number, ItemStat>>> {
      const extra = { hero_id: heroId, bucket: "enemy_hero", min_matches: API_MIN_PURCHASES, same_lane_filter: false };
      const { data } = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { fresh });
      return byHero(data, toStat);
    },

    /**
     * What players took from the Broker, for all heroes in one call: hero -> item -> result. The API files these items
     * as "corrupted", like the ones that he changed in earlier events.
     */
    async brokerStats(period: Period): Promise<{ heroes: Map<number, Map<number, ItemStat>>; scope: Scope }> {
      const extra = { bucket: "hero", min_matches: 1, corrupted_items: "only" };
      const result = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { ttlMs: DAILY_TTL });
      return { heroes: byHero(result.data, toStat), scope: sentScope(result, period) };
    },

    /**
     * What players took in the drafts of Street Brawl, for all heroes in one call: hero -> item -> result. The API
     * refuses a rank for this mode, so these are all of them. An enhanced item has the ID of the normal one, and the
     * first answer has both. The second question reads 2,200 MB (2026-12-31), so nobody asks for the normal ones too.
     */
    async brawlStats(period: Period): Promise<BrawlStats> {
      const extra = { game_mode: "street_brawl", min_average_badge: undefined, bucket: "hero", min_matches: 1 };
      const ask = (more: Params) =>
        stats("/v1/analytics/item-stats", itemStatSchema, period, { ...extra, ...more }, { ttlMs: DAILY_TTL });
      const [all, enhanced] = await Promise.all([
        ask({}),
        ask({ enhanced_items: "only" }), // If it fails, all fails: the grades of the day before are better than mixed ones.
      ]);
      return {
        ...splitEnhanced(byHero(all.data, toStat), byHero(enhanced.data, toStat)),
        scope: sentScope(all, period),
      };
    },

    /** Average length of a match, in seconds. */
    async matchLength(period: Period): Promise<number | undefined> {
      const { data } = await stats("/v1/analytics/game-stats", gameSchema, period, {});
      return data[0]?.avg_duration_s;
    },

    /** Average souls of the hero's players along the match. Limited to the mains, this query times out. */
    async income(period: Period, heroId: number): Promise<{ time: number; souls: number }[]> {
      const extra = { hero_ids: heroId, resolution: 0 };
      const { data } = await stats("/v1/analytics/player-performance-curve", curveSchema, period, extra, {
        ttlMs: SLOW_TTL,
      });
      return data.map((row) => ({ time: row.game_time, souls: row.net_worth_avg })).sort((a, b) => a.time - b.time);
    },

    /** The players who main the hero at that rank, most matches first. */
    async mains(period: Period, heroId: number, fresh = false): Promise<Players> {
      const extra = {
        hero_id: heroId,
        sort_by: "matches",
        sort_direction: "desc",
        min_matches: MIN_MAIN_MATCHES,
        limit: MAX_MAINS,
      };
      const path = "/v1/analytics/scoreboards/players";
      const { data } = await stats(path, playerMatchesSchema, period, extra, { fresh, people: playerSchema });
      return {
        count: data.length,
        ids: async () =>
          (await stats(path, playerSchema, period, extra, { fresh, personal: true })).data.map((row) => row.account_id),
      };
    },

    /**
     * How many matches the given players have with the hero. It reads the list of everybody, and only counts them here:
     * asking for them by account reads 50 times more. The list ends at 10,000 players, where one match each is left.
     */
    async matchesOf(period: Period, heroId: number, players: Players, fresh = false): Promise<number> {
      const wanted = new Set<number>();
      const extra = { hero_id: heroId, sort_by: "matches", min_matches: 1, limit: players.count };
      const everybody = async (): Promise<Params> => {
        for (const id of await players.ids()) wanted.add(id);
        return { sort_direction: "desc", limit: MAX_SCOREBOARD };
      };
      const group: Group = { label: `mains-${heroId}`, send: everybody };
      // An answer from the cache asks for nobody and has no accounts: only the wanted players are in it.
      const schema = z
        .array(z.object({ account_id: id.optional(), matches: count }))
        .transform((rows) =>
          rows.flatMap(({ account_id: who = -1, matches }) => (!wanted.size || wanted.has(who) ? [{ matches }] : [])),
        );
      const { data } = await stats("/v1/analytics/scoreboards/players", schema, period, extra, { group, fresh });
      return data.reduce((sum, row) => sum + row.matches, 0);
    },

    /** The hero's matches of the given players: total, and builds they used. */
    async resultsOf(period: Period, heroId: number, players: Players, fresh = false) {
      const group = mainsOf(heroId, players);
      const [matches, builds] = await Promise.all([
        this.matchesOf(period, heroId, players, fresh),
        stats(
          "/v1/analytics/hero-build-stats",
          buildStatSchema,
          period,
          { hero_ids: heroId, min_matches: MIN_MAINS_BUILD_MATCHES },
          { group, fresh },
        ),
      ]);
      const scope = sentScope(builds, period);
      return {
        matches,
        candidates: builds.data
          .filter((row) => row.players >= MIN_MAINS_BUILD_PLAYERS)
          .map((row): BuildCandidate => ({
            heroId,
            buildId: row.hero_build_id,
            wins: row.wins,
            matches: row.matches,
            players: row.players,
            ...scope,
          })),
      };
    },

    /** Items of everybody who follows one published build of the hero. */
    async itemStatsWith(
      period: Period,
      heroId: number,
      buildId: number,
      fresh = false,
    ): Promise<Map<number, ItemStat>> {
      const extra = { hero_id: heroId, hero_build_id: buildId, min_matches: 5 };
      const { data } = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { fresh });
      return new Map(data.map((row) => [row.item_id, toStat(row)]));
    },

    /** Items of everybody who also bought this one with the hero. The row of the item itself counts the group. */
    async itemStatsHaving(
      period: Period,
      heroId: number,
      itemId: number,
      fresh = false,
    ): Promise<Map<number, ItemStat>> {
      const extra = { hero_id: heroId, include_item_ids: itemId, min_matches: 5 };
      const { data } = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { fresh });
      return new Map(data.map((row) => [row.item_id, toStat(row)]));
    },

    /**
     * Items of the given players with the hero. Their share comes from "resultsOf", so both keep for the same time:
     * old purchases over new matches look like abandoned items.
     */
    async itemStatsOf(period: Period, heroId: number, players: Players, fresh = false): Promise<Map<number, ItemStat>> {
      const extra = { hero_id: heroId, min_matches: 10 };
      const group = mainsOf(heroId, players);
      const { data } = await stats("/v1/analytics/item-stats", itemStatSchema, period, extra, { group, fresh });
      return new Map(data.map((row) => [row.item_id, toStat(row)]));
    },

    /** Effect of each item on the chance to win, for all heroes in one call. Percentage points become fractions. */
    async itemPower(period: Period, fresh = false): Promise<Map<number, Map<number, ItemPower>>> {
      const { data } = await stats("/v1/analytics/item-wpa-stats", powerSchema, period, { bucket: "hero" }, { fresh });
      return byHero(data, (row) => ({
        value: row.wpa / 100,
        low: row.wpa_low / 100,
        high: row.wpa_high / 100,
        purchases: row.purchases,
      }));
    },

    /** Matchups: hero -> enemy -> result. The API defaults to the same lane only; this asks for any lane. */
    async counters(period: Period, fresh = false): Promise<Map<number, Map<number, WinCount>>> {
      const extra = { min_matches: API_MIN_PURCHASES, same_lane_filter: false };
      const { data } = await stats("/v1/analytics/hero-counter-stats", counterSchema, period, extra, { fresh });
      const heroes = new Map<number, Map<number, WinCount>>();
      for (const row of data) {
        const enemies = heroes.get(row.hero_id) ?? new Map<number, WinCount>();
        enemies.set(row.enemy_hero_id, { wins: row.wins, matches: row.matches_played });
        heroes.set(row.hero_id, enemies);
      }
      return heroes;
    },

    /** Ability orders of the hero, of everybody or only of the players of one published build. */
    async abilityTree(
      period: Period,
      heroId: number,
      options: { buildId?: number | undefined; anchor?: number | undefined; fresh?: boolean } = {},
    ): Promise<AbilityNode[]> {
      const { buildId, anchor, fresh = false } = options;
      const extra = {
        ...{ hero_id: heroId, hero_build_id: buildId, include_item_ids: anchor },
        min_matches: API_MIN_PURCHASES,
      };
      const { data } = await stats("/v1/analytics/ability-order-tree", treeSchema, period, extra, { fresh });
      return data;
    },

    /** Ability orders of the hero in Street Brawl, at all ranks. About 13 MB of the hourly limit (2026-12-31). */
    async brawlTree(period: Period, heroId: number): Promise<AbilityNode[]> {
      const extra = {
        ...{ game_mode: "street_brawl", min_average_badge: undefined, hero_id: heroId },
        min_matches: BRAWL_STEP_MATCHES,
      };
      const { data } = await stats("/v1/analytics/ability-order-tree", treeSchema, period, extra, { ttlMs: DAILY_TTL });
      return data;
    },

    /** With "author", also who made it. */
    async publishedBuild(buildId: number, author = false): Promise<PublishedBuild | null> {
      const { data } = await client.get({
        path: "/v1/builds",
        params: { build_id: buildId, only_latest: true },
        ...withAuthor(author),
        ttlMs: STATS_TTL,
      });
      return data[0] ? toPublished(data[0]) : null;
    },

    /** A published build with everything that its author wrote. */
    async wholeBuild(buildId: number): Promise<HeroBuild | null> {
      const { data } = await client.get({
        path: "/v1/builds",
        params: { build_id: buildId, only_latest: true },
        schema: wholeBuildSchema,
        ttlMs: HOUR_MS,
        fresh: true, // The player copies what the author has now.
        variant: "whole",
        personal: true,
      });
      return data[0] ? toHeroBuild(data[0]) : null;
    },

    /** Every match of a player in the normal mode and in Street Brawl, in no order. */
    async played(accountId: number, refresh = false): Promise<{ matches: PlayedMatch[]; at: number }> {
      const request = {
        path: `/v1/players/${accountId}/match-history`,
        schema: playedSchema,
        ttlMs: refresh ? 0 : PLAYER_TTL,
        fresh: true, // The match that just ended is what the player looks for.
      };
      // Steam answers this once an hour. The rest of the time the API tells what it already has.
      const forced = refresh
        ? await client.get({ ...request, unkeyed: { force_refetch: true } }).catch(() => null)
        : null;
      const { data, at } = forced && !forced.stale ? forced : await client.get(request);
      const matches = data
        .filter(
          ({ game_mode: game, match_mode: kind }) =>
            [NORMAL_MODE, STREET_BRAWL].includes(game) && [UNRANKED, RANKED].includes(kind),
        )
        .map((row) => ({
          ...{ matchId: row.match_id, heroId: row.hero_id, at: row.start_time, duration: row.match_duration_s },
          ...{ kills: row.player_kills, deaths: row.player_deaths, assists: row.player_assists, souls: row.net_worth },
          ...{ won: wonOf(row), ranked: row.match_mode === RANKED, change: row.ranked_delta ?? null },
          brawl: row.game_mode === STREET_BRAWL,
        }));
      return { matches, at };
    },

    /** The scoreboard of a match that ended. */
    async endedMatch(matchId: number): Promise<EndedMatch> {
      const { data } = await client.get({
        path: `/v1/matches/${matchId}/metadata`,
        schema: endedSchema,
        personal: true,
        ttlMs: ASSETS_TTL,
      });
      const { match_info: match } = data;
      return {
        ...{ matchId, at: match.start_time, duration: match.duration_s, winner: match.winning_team },
        players: match.players.map((row) => {
          // The last sample has the totals, except for the deaths, which can be one more than the game counts.
          const end = row.stats?.at(-1);
          return {
            ...{ accountId: row.account_id || null, heroId: row.hero_id, team: row.team, souls: row.net_worth },
            ...{ kills: row.kills, deaths: row.deaths, assists: row.assists },
            ...{ damage: end?.player_damage ?? 0, objectives: end?.boss_damage ?? 0 },
            healing: (end?.player_healing ?? 0) + (end?.player_barriering ?? 0),
            worth: (row.stats ?? []).map((sample) => ({ at: sample.time_stamp_s, souls: sample.net_worth })),
            buys: (row.items ?? []).map((item) => ({
              ...{ id: item.item_id, at: item.game_time_s, soldAt: item.sold_time_s || null },
            })),
          };
        }),
      };
    },

    /** Rank of a player after the last ranked match. Null without one. */
    async rank(accountId: number, refresh = false): Promise<LastRank | null> {
      const { data } = await client.get({
        path: `/v1/players/${accountId}/rank`,
        schema: lastRankSchema,
        ttlMs: refresh ? 0 : PLAYER_TTL,
        fresh: true,
      });
      const { badge, last_match: last } = data;
      if (!badge) return null;
      return { badge, progress: last?.player_rank_final_flat_progress ?? null, at: last?.start_time ?? 0 };
    },

    /** The ranked seasons of the game. */
    async seasons(): Promise<Season[]> {
      const request = { path: "/v1/assets/ranked-seasons", schema: seasonSchema, ttlMs: ASSETS_TTL };
      return (await client.get(request)).data.flatMap(({ class_name, name, intervals, rank_info: info }) => {
        if (intervals.length === 0) return [];
        return {
          ...{ id: class_name, name },
          since: Math.min(...intervals.map((part) => part.start_timestamp)),
          until: Math.max(...intervals.map((part) => part.end_timestamp)),
          steps: info?.find((part) => part.sub_rank_xp)?.sub_rank_xp ?? [],
        };
      });
    },

    /** Rank of several players, by account. Those without one are left out. */
    async badges(accountIds: readonly number[]): Promise<Map<number, number>> {
      const ids = [...new Set(accountIds)].sort((a, b) => a - b);
      if (ids.length === 0) return new Map();
      const { data } = await client.get({
        path: "/v1/players/rank",
        params: { account_ids: ids.join() },
        schema: badgesSchema,
        personal: true,
        ttlMs: PLAYER_TTL,
      });
      return new Map(data.filter(({ badge }) => badge > 0).map((row) => [row.account_id, row.badge]));
    },

    /** Players whose Steam name looks like the text, and the one with this account. */
    async findPlayers(text: string): Promise<FoundPlayer[]> {
      const search = async (params: Params): Promise<FoundPlayer[]> => {
        try {
          const request = {
            path: "/v1/players/steam-search",
            params,
            schema: foundSchema,
            ttlMs: PLAYER_TTL,
            personal: true,
          };
          return (await client.get(request)).data.map((row) => ({
            ...{ accountId: row.account_id, name: row.personaname, matches: row.matches_played_last_30d },
            image: row.avatarfull && AVATAR.test(row.avatarfull) ? row.avatarfull : null,
          }));
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return [];
          throw error;
        }
      };
      const account = accountIn(text);
      const found = await Promise.all([
        // Somebody who does not play now is still found by the account.
        account ? search({ search_query: account, limit: 1, min_matches_played_last_30d: 0 }) : [],
        // A short number can also be a name.
        account && !/^\d{1,16}$/.test(text.trim())
          ? []
          : search({ search_query: text.trim().toLowerCase(), limit: PLAYERS_FOUND }),
      ]);
      return [...new Map(found.flat().map((player) => [player.accountId, player])).values()];
    },

    /** Name, picture and Steam friends of players, by account. */
    async profiles(
      accountIds: readonly number[],
      options: { live?: boolean; fresh?: boolean } = {},
    ): Promise<Map<number, SteamPerson>> {
      const { live = false, fresh = false } = options;
      const ids = [...new Set(accountIds)].sort((a, b) => a - b);
      if (ids.length === 0) return new Map();
      const { data } = await client.get({
        path: "/v1/players/steam",
        // "refresh" makes the service ask Steam now, for somebody who has just changed the picture.
        params: { account_ids: ids.join(), refresh: live || undefined },
        schema: profileSchema,
        personal: true,
        ttlMs: live ? HOUR_MS : ASSETS_TTL,
        fresh,
      });
      return new Map(
        data.map(({ account_id: accountId, personaname: name, avatarfull: image, friends }) => [
          accountId,
          {
            name,
            image: image && AVATAR.test(image) ? image : null,
            friends: friends?.map((friend) => friend.account_id) ?? [],
          },
        ]),
      );
    },

    /** The hero's most marked builds of the week: how their authors imbue. */
    async popularBuilds(heroId: number, author = false): Promise<PublishedBuild[]> {
      const { data } = await client.get({
        path: "/v1/builds",
        params: {
          hero_id: heroId,
          sort_by: "weekly_favorites",
          sort_direction: "desc",
          limit: POPULAR_BUILDS,
          only_latest: true,
        },
        ...withAuthor(author),
        ttlMs: ASSETS_TTL,
      });
      return data.map(toPublished);
    },
  };
}
