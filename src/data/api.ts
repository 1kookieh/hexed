import type { EndedMatch } from "../core/board.ts";
import { z } from "zod";
import type { CrowdRow } from "../core/crowd.ts";
import type { Level } from "../core/abilities.ts";
import { spoken } from "../core/text.ts";
import {
  API_MIN_PURCHASES,
  BIG_WEAPON_DAMAGE,
  DAY_S,
  MAJOR_PATCH_CHANGES,
  MAX_COPIED_NOTE_BYTES,
  MAX_DESCRIPTION_BYTES,
  MAX_NAME_CHARS,
  MAX_PERIOD_DAYS,
  MIN_BUILD_MATCHES,
  MAX_MAINS,
  CROWD_PLAYERS,
  PATCH_GROUP_DAYS,
  PATCHES_SHOWN,
  MIN_MAIN_MATCHES,
  MIN_MAINS_BUILD_MATCHES,
  MIN_MAINS_BUILD_PLAYERS,
  MIN_RESIST,
  MIN_STYLE_PLAYERS,
  POPULAR_BUILDS,
  PLAYERS_FOUND,
} from "../core/config.ts";
import type { HeroBuild } from "../core/heroBuild.ts";
import type { SteamPerson } from "../core/lobby.ts";
import { accountIn, type FoundPlayer } from "../core/players.ts";
import { cut } from "../core/present.ts";
import type { LastRank, PlayedMatch, Season } from "../core/profile.ts";
import type {
  AbilityNode,
  Assets,
  Hero,
  HeroNumbers,
  Item,
  ItemPower,
  ItemStat,
  PublishedBuild,
  Sample,
  Scope,
  WinCount,
} from "../core/types.ts";
import type { Patch } from "../core/contract.ts";
import { ApiError, type Client, type Fetched, type Params } from "./client.ts";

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

const id = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
const text = z.string().nullish();
const flag = z.boolean().nullish();

const heroSchema = z.array(
  z.object({
    id,
    class_name: z.string(),
    name: z.string(),
    player_selectable: flag,
    disabled: flag,
    images: z
      .object({
        icon_image_small_webp: text,
        icon_image_small: text,
        icon_hero_card_webp: text,
        top_bar_vertical_image_webp: text,
        background_image_webp: text,
        name_image: text,
      })
      .nullish(),
    colors: z.object({ style_hex: text }).nullish(),
    items: z.record(z.string(), z.string().nullable()).nullish(),
    level_info: z
      .record(z.string(), z.object({ required_gold: z.number(), bonus_currencies: z.array(z.string()).nullish() }))
      .nullish(),
    hideout_rich_presence: text,
  }),
);

const itemSchema = z.array(
  z.object({
    id,
    class_name: z.string(),
    name: z.string(),
    type: z.string(),
    image: text,
    image_webp: text,
    shop_image: text,
    shop_image_webp: text,
    item_slot_type: text,
    item_tier: z.number().nullish(),
    cost: z.number().nullish(),
    is_active_item: flag,
    properties: z
      .record(z.string(), z.object({ value: z.union([z.string(), z.number()]).nullish() }).nullish())
      .nullish(),
    shopable: flag,
    disabled: flag,
    imbue: text,
    component_items: z.array(z.string()).nullish(),
  }),
);
/** What the description of an item is made of. Big, so only the screens that show it ask for it. */
const words = z.array(z.string()).nullish();
const itemTextSchema = z.array(
  z.object({
    id,
    class_name: z.string(),
    type: z.string(),
    shop_image: text,
    shop_image_webp: text,
    shopable: flag,
    disabled: flag,
    activation: text,
    tooltip_sections: z
      .array(
        z.object({
          section_type: text,
          section_attributes: z
            .array(
              z.object({
                loc_string: text,
                properties: words,
                elevated_properties: words,
                important_properties: words,
                important_properties_with_icon: z.array(z.object({ name: z.string(), localized_name: text })).nullish(),
              }),
            )
            .nullish(),
        }),
      )
      .nullish(),
    properties: z
      .record(
        z.string(),
        z
          .object({
            value: z.union([z.string(), z.number()]).nullish(),
            disable_value: z.union([z.string(), z.number()]).nullish(),
            ...{ label: text, prefix: text, postfix: text, loc_token_override: text },
          })
          .nullish(),
      )
      .nullish(),
  }),
);
export type RawItemWords = z.infer<typeof itemTextSchema>[number];
const rankSchema = z.array(
  z.object({ tier: z.number().int(), name: z.string(), images: z.object({ large_webp: z.string() }).optional() }),
);
type RawHero = z.infer<typeof heroSchema>[number];
type RawItem = z.infer<typeof itemSchema>[number];

const patchSchema = z.array(z.object({ title: z.string(), pub_date: z.string(), content: text }));
/** Accounts in one call, as in the queries about mains. */
const CROWD_BATCH = 500;
/** Longest list of players that the API gives. */
const MAX_SCOREBOARD = 10_000;
const crowdRowSchema = z.array(
  z.object({
    ...{ account_id: id, matches_played: count, wins: count, time_played: count },
    ...{ kills: count, deaths: count, assists: count, networth_per_min: z.number() },
  }),
);
const bigDaySchema = z.array(z.string());
const buildStatSchema = z.array(
  z.object({ hero_id: id, hero_build_id: id, wins: count, matches: count, players: count }),
);
const itemStatSchema = z.array(
  z.object({ item_id: id, bucket: id, wins: count, matches: count, avg_buy_time_s: z.number(), sold: count.nullish() }),
);
const curveSchema = z.array(z.object({ game_time: z.number(), net_worth_avg: z.number() }));
const gameSchema = z.array(z.object({ avg_duration_s: z.number().positive() })).min(1);
const playerSchema = z.array(z.object({ account_id: id, matches: count }));
/** The same answer without who they are. */
const playerMatchesSchema = z.array(z.object({ matches: count }));
const powerSchema = z.array(
  z.object({
    item_id: id,
    bucket: id,
    wpa: z.number(),
    wpa_low: z.number(),
    wpa_high: z.number(),
    purchases: count,
  }),
);
const heroStatSchema = z.array(
  z.object({
    hero_id: id,
    wins: count,
    matches: count,
    total_kills: count.nullish(),
    total_deaths: count.nullish(),
    total_assists: count.nullish(),
    total_net_worth: count.nullish(),
    total_player_damage: count.nullish(),
    total_boss_damage: count.nullish(),
    total_last_hits: count.nullish(),
  }),
);
const counterSchema = z.array(z.object({ hero_id: id, enemy_hero_id: id, wins: count, matches_played: count }));
const treeSchema = z.array(z.object({ abilities: z.array(id), wins: count, matches: count }));

const buildMod = z.object({ ability_id: id, imbue_target_ability_id: id.nullish() });
const buildCategory = z.object({ name: text, optional: flag, mods: z.array(buildMod).nullish() });
const abilityChange = z.object({ ability_id: id, delta: z.number().nullish() });
/** Who the author is only stays in memory, so the usual answer comes without it. */
const buildOf = <T extends z.ZodRawShape>(author: T) =>
  z.array(
    z.object({
      hero_build: z.object({
        hero_id: id,
        hero_build_id: id,
        ...author,
        name: z.string(),
        details: z.object({
          mod_categories: z.array(buildCategory).nullish(),
          ability_order: z.object({ currency_changes: z.array(abilityChange).nullish() }).nullish(),
        }),
      }),
    }),
  );
const [buildSchema, authoredSchema] = [buildOf({}), buildOf({ author_account_id: id.nullish() })];
type PublishedAnswer = z.infer<typeof buildSchema>[number]["hero_build"] & { author_account_id?: number | null };

const maybe = <T extends z.ZodType>(type: T) => type.nullish().transform((value) => value ?? undefined);
/** The same answer with all that the author wrote, to copy the build as it is. */
export const wholeBuildSchema = z.array(
  z.object({
    hero_build: z.object({
      hero_id: id,
      hero_build_id: id,
      author_account_id: maybe(id),
      name: z.string(),
      description: maybe(z.string()),
      language: maybe(count),
      version: maybe(count),
      tags: maybe(z.array(id)),
      details: z.object({
        mod_categories: maybe(
          z.array(
            z.object({
              name: text,
              description: maybe(z.string()),
              width: maybe(z.number()),
              height: maybe(z.number()),
              optional: maybe(z.boolean()),
              mods: maybe(
                z.array(
                  z.object({
                    ability_id: id,
                    annotation: maybe(z.string()),
                    required_flex_slots: maybe(count),
                    sell_priority: maybe(count),
                    imbue_target_ability_id: maybe(id),
                  }),
                ),
              ),
            }),
          ),
        ),
        ability_order: maybe(
          z.object({
            currency_changes: maybe(
              z.array(
                z.object({
                  ability_id: id,
                  currency_type: z.number().int(),
                  delta: z.number().int(),
                  annotation: maybe(z.string()),
                }),
              ),
            ),
          }),
        ),
      }),
    }),
  }),
);
/** Only what the page shows: the answer also has the real name, the country and the friends. */
const profileSchema = z.array(
  z.object({ account_id: id, personaname: z.string(), avatarfull: z.string().nullish() }).extend({
    friends: z.array(z.object({ account_id: id })).nullish(),
  }),
);
const foundSchema = z.array(
  z.object({
    ...{ account_id: id, personaname: z.string(), avatarfull: z.string().nullish(), matches_played_last_30d: count },
  }),
);
/** Only the normal mode, unranked and ranked: no bots, private lobbies or Street Brawl. */
const NORMAL_MODE = 1;
const [UNRANKED, RANKED] = [1, 4];
const playedSchema = z.array(
  z.object({
    ...{ match_id: id, hero_id: id, start_time: count, match_duration_s: count, player_team: id, match_result: id },
    ...{ player_kills: count, player_deaths: count, player_assists: count, net_worth: count },
    ...{ game_mode: id, match_mode: id, player_match_outcome: id.nullish(), ranked_delta: z.number().nullish() },
  }),
);
const lastRankSchema = z.object({
  badge: count,
  last_match: z.object({ start_time: count, player_rank_final_flat_progress: count.nullish() }).nullish(),
});
const seasonSchema = z.array(
  z.object({
    class_name: z.string(),
    name: z.string(),
    intervals: z.array(
      z.object({
        start_timestamp: count,
        end_timestamp: count,
      }),
    ),
    rank_info: z.array(z.object({ sub_rank_xp: z.array(count).nullish() })).nullish(),
  }),
);
/** Only what the scoreboard shows, of an answer of more than 1 MB. */
const endedSchema = z.object({
  match_info: z.object({
    // Without a length the match has no result yet, and the answer must not stay in the cache.
    ...{ match_id: id, start_time: count, duration_s: count.positive(), winning_team: id },
    players: z.array(
      z.object({
        ...{ account_id: id.nullish(), hero_id: id, team: id, net_worth: count },
        ...{ kills: count, deaths: count, assists: count },
        items: z.array(z.object({ item_id: id, game_time_s: count, sold_time_s: count.nullish() })).nullish(),
        stats: z
          .array(
            z.object({
              ...{ time_stamp_s: count, net_worth: count },
              ...{ player_damage: count.nullish(), boss_damage: count.nullish() },
              ...{ player_healing: count.nullish(), player_barriering: count.nullish() },
            }),
          )
          .nullish(),
      }),
    ),
  }),
});
const badgesSchema = z.array(z.object({ account_id: id, badge: count }));
type RawPlayed = z.infer<typeof playedSchema>[number];
/** 0 is a match from before the API knew the outcome. From 3 on, the match did not count for the player. */
function wonOf({ player_match_outcome: outcome, match_result: winner, player_team: team }: RawPlayed): boolean | null {
  if (!outcome) return winner === team;
  return outcome > 2 ? null : outcome === 1;
}

const AVATAR = /^https:\/\/avatars\.(?:[a-z]+\.)*steamstatic\.com\/[\w./-]+$/;

/** Rank and period of a query, with the label that goes into the cache key. */
export interface Period extends Scope {
  variant: string;
  /** It ended with a later patch, so its numbers do not change any more. */
  isOver?: boolean;
  /** It ended too, and the next day asks for another one. */
  isPast?: boolean;
}

export interface BuildCandidate extends Sample {
  heroId: number;
  buildId: number;
  players: number;
}

/**
 * Items that souls can buy in the normal mode. The API also marks seasonal items (given by the
 * Broker) and Street Brawl legendaries as shopable: only the image path tells them apart.
 */
function originOf(
  raw: Pick<RawItem, "type" | "shop_image" | "shop_image_webp" | "shopable" | "disabled">,
): "shop" | "broker" | null {
  const image = raw.shop_image_webp ?? raw.shop_image ?? "";
  if (raw.type !== "upgrade" || raw.shopable !== true || raw.disabled) return null;
  return /\/items\/seasonal\//.test(image) ? "broker" : /\/items\/brawl\//.test(image) ? null : "shop";
}

/** New items arrive before their texts, with the class name in place of the name: "upgrade_snow_shovel". */
const nameOf = ({ name, class_name }: RawItem): string =>
  name === class_name
    ? name
        .replace(/^upgrade_/, "")
        .replace(/(^|_)([a-z])/g, (_, gap: string, letter: string) => (gap && " ") + letter.toUpperCase())
    : name;

/** True when the item raises melee damage in any way. "Melee resist" is a defense. */
const isMelee = (raw: RawItem): boolean =>
  Object.entries(raw.properties ?? {}).some(
    ([name, property]) =>
      /melee/i.test(name) && !/resist|armor/i.test(name) && Number.parseFloat(String(property?.value ?? 0)) > 0,
  );

/** Farming items, which also pay with a weakness or work on troopers. */
const FARMS = /Gold|Souls|^NonPlayer/;
const PROTECTS = /Barrier$|Reflected|^Deflection|Parry|^DeathImmunity/;
/** Weaker healing, damage, resistance or movement of the enemy, or damage by the health that the enemy has. */
const HINDERS =
  /^HealAmp\w*Penalty|Slow(Percent)?$|^GroundDashReduction|^Stun|^Freeze|^Silence|^OutgoingDamagePenalty|(Power|Damage|Resist|Armor)Reduction$|MaxHealth(Damage|PercentAs)|^CurrentHealthDamage|^DotHealth|^HealthSteal/;
const RESISTS = /^(Bullet|Tech|Melee|Status|Slow)Resist(ance)?(Percent)?$/;
const WEAPON_DAMAGE = /WeaponPower$|^BaseAttackDamagePercent$/;
const SUSTAINS = /Lifesteal|^HealAmp(Cast|Regen)Percent$/;

/** True when the item does something to enemies or against them. The API has no such mark, only what each item changes. */
function isCounter(raw: RawItem, slot: Item["slot"]): boolean {
  const effects = Object.entries(raw.properties ?? {}).flatMap(([name, property]) => {
    const value = Number.parseFloat(String(property?.value ?? 0));
    return value ? [{ name, value }] : [];
  });
  const has = (pattern: RegExp, minimum = -Infinity): boolean =>
    effects.some(({ name, value }) => pattern.test(name) && value >= minimum);
  if (has(FARMS) || (slot === "weapon" && has(WEAPON_DAMAGE, BIG_WEAPON_DAMAGE))) return false;
  const isDefense = slot === "vitality" && !has(SUSTAINS);
  return (
    has(PROTECTS) ||
    has(HINDERS) ||
    has(RESISTS, isDefense ? MIN_RESIST.vitality : MIN_RESIST.other) ||
    // The API gives no number for a silence that an active item causes.
    /silence/.test(raw.class_name)
  );
}

/** The API lists what each level adds. The table holds the totals. */
function levelTable(info: NonNullable<RawHero["level_info"]>): Level[] {
  let [unlocks, points] = [0, 0];
  return Object.entries(info)
    .map(([level, row]) => ({ level: Number(level), row }))
    .sort((a, b) => a.level - b.level)
    .map(({ level, row }) => {
      for (const kind of row.bonus_currencies ?? []) {
        if (kind === "EAbilityUnlocks") unlocks++;
        if (kind === "EAbilityPoints") points++;
      }
      return { level, souls: row.required_gold, unlocks, points };
    });
}

export function toAssets(heroes: RawHero[], raw: RawItem[], ranks: Assets["ranks"]): Assets {
  const byClass = new Map(raw.map((entry) => [entry.class_name, entry]));
  const items: Item[] = [];
  const offers: Item[] = [];
  for (const entry of raw) {
    const slot = entry.item_slot_type;
    const origin = originOf(entry);
    if (!origin || (slot !== "weapon" && slot !== "vitality" && slot !== "spirit")) continue;
    (origin === "shop" ? items : offers).push({
      id: entry.id,
      className: entry.class_name,
      name: nameOf(entry),
      tier: entry.item_tier ?? 0,
      cost: entry.cost ?? 0,
      slot,
      active: entry.is_active_item === true,
      melee: isMelee(entry),
      counter: isCounter(entry, slot),
      imbue: !entry.imbue ? false : entry.imbue.includes("non_ult") ? "non-ultimate" : "any",
      components: (entry.component_items ?? []).flatMap((name) => byClass.get(name)?.id ?? []),
      image: entry.shop_image_webp ?? entry.shop_image ?? null,
    });
  }
  const playable = heroes
    .filter((hero) => hero.player_selectable !== false && !hero.disabled)
    .map((hero): Hero => ({
      id: hero.id,
      className: hero.class_name,
      name: hero.name,
      image: hero.images?.icon_image_small_webp ?? hero.images?.icon_image_small ?? null,
      art: {
        card: hero.images?.icon_hero_card_webp ?? null,
        tall: hero.images?.top_bar_vertical_image_webp ?? null,
        background: hero.images?.background_image_webp ?? null,
        logo: hero.images?.name_image ?? null,
        // It ends up in a style, so nothing but a color goes through.
        color: /^#[0-9a-f]{6}$/i.exec(hero.colors?.style_hex ?? "")?.[0] ?? null,
      },
      abilities: [1, 2, 3, 4].flatMap((slot) => byClass.get(hero.items?.[`signature${slot}`] ?? "")?.id ?? []),
      levels: levelTable(hero.level_info ?? {}),
      ...(hero.hideout_rich_presence ? { hideout: hero.hideout_rich_presence } : {}),
    }));
  const used = new Set(playable.flatMap((hero) => hero.abilities));
  const abilities = raw
    .filter((entry) => used.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      className: entry.class_name,
      name: entry.name,
      image: entry.image_webp ?? entry.image ?? null,
    }));
  return { ranks, heroes: playable, items, abilities, ...(offers.length > 0 ? { offers } : {}) };
}

/** The day in a title like "Minor Update - 11-26-2026", in seconds. Old notes were posted again much later. */
function dayIn(title: string): number | null {
  const [, month, day, year] = /\b(\d{2})-(\d{2})-(\d{4})\b/.exec(title) ?? [];
  return year ? Date.UTC(Number(year), Number(month) - 1, Number(day), 18) / 1000 : null;
}

interface PatchNote {
  title: string;
  pub_date: string;
  content?: string | null | undefined;
}

/** The name that Valve gave to a patch: "Halloween 2026", or null when the title only has a date. */
function patchName({ title, content }: PatchNote): string | null {
  const plain = (html: string): string =>
    html
      .replace(/<[^>]*>/g, " ")
      .replace(/&#0?39;|&rsquo;/g, "'")
      .replace(/&amp;/g, "&");
  // Old notes have only the day in the title, and the real one in the header of the page of Steam.
  const header = /^\s*Deadlock - (.{1,80}?) - Steam News/.exec(plain((content ?? "").slice(0, 2000)))?.[1] ?? "";
  for (const text of [plain(title), header]) {
    const name = text
      .replace(/\b\d{2}-\d{2}-\d{4}\b/g, "")
      .replace(/\b(minor|gameplay) update\b/gi, "")
      .replace(/^[\s+:.-]+|[\s+:.-]+$/g, "");
    if (name && !/^update$/i.test(name)) return name;
  }
  return null;
}

/** The patches of the game, newest first. Small updates count with the one some days before them. */
export function patchList(newest: number, feed: readonly PatchNote[]): Patch[] {
  const notes = feed
    .filter(({ title }) => !/street brawl/i.test(title))
    .flatMap((note) => {
      const [posted, day] = [Math.floor(Date.parse(note.pub_date) / 1000), dayIn(note.title)];
      const isPatch = day !== null || /update/i.test(note.title);
      const start = day === null ? posted : Math.min(posted, day);
      return isPatch && Number.isFinite(posted) ? [{ start, name: patchName(note) }] : [];
    })
    .sort((a, b) => a.start - b.start);
  // From the oldest on, so that a hotfix never takes the place of its patch.
  const apart: number[] = [];
  for (const { start } of notes) {
    if (start < newest && start - (apart.at(-1) ?? -Infinity) >= PATCH_GROUP_DAYS * DAY_S) apart.push(start);
  }
  const older = apart.filter((start) => newest - start >= PATCH_GROUP_DAYS * DAY_S);
  return [newest, ...older.reverse()].slice(0, PATCHES_SHOWN).map((start) => ({
    start,
    name:
      notes.find((note) => note.name && note.start >= start && note.start < start + PATCH_GROUP_DAYS * DAY_S)?.name ??
      null,
  }));
}

/** How many lines of the patch notes describe a changed number. */
export function countChanges(html: string): number {
  return html
    .replace(/<br\s*\/?>|<\/(p|li|div)>/g, "\n")
    .replace(/<[^>]*>?/g, "")
    .split("\n")
    .filter((line) => /\bfrom\b.+\bto\b|\b(increased|reduced|decreased)\b/i.test(line)).length;
}

function toPublished({ hero_build: build }: { hero_build: PublishedAnswer }): PublishedBuild {
  return {
    heroId: build.hero_id,
    buildId: build.hero_build_id,
    ...(build.author_account_id ? { authorId: build.author_account_id } : {}),
    name: build.name,
    categories: (build.details.mod_categories ?? []).map((category) => ({
      name: category.name ?? "",
      optional: category.optional === true,
      mods: (category.mods ?? []).map((mod) => ({
        itemId: mod.ability_id,
        ...(mod.imbue_target_ability_id ? { imbueAbilityId: mod.imbue_target_ability_id } : {}),
      })),
    })),
    abilityOrder: (build.details.ability_order?.currency_changes ?? [])
      .filter((change) => (change.delta ?? 0) < 0)
      .map((change) => change.ability_id),
  };
}

/** The build of another player, ready to paste. The game makes the new copy ours, so the IDs stay out. */
export function toHeroBuild({ hero_build: build }: z.infer<typeof wholeBuildSchema>[number]): HeroBuild {
  const { description, language, version, tags, details } = build;
  return {
    heroId: build.hero_id,
    name: build.name.slice(0, MAX_NAME_CHARS),
    ...(description ? { description: cut(description, MAX_DESCRIPTION_BYTES) } : {}),
    language: language ?? 0,
    version: version ?? 1,
    originId: build.hero_build_id,
    categories: (details.mod_categories ?? []).map((category) => ({
      name: category.name ?? "",
      ...(category.description ? { description: category.description } : {}),
      ...(category.width === undefined ? {} : { width: category.width }),
      ...(category.height === undefined ? {} : { height: category.height }),
      optional: category.optional === true,
      mods: (category.mods ?? []).map((mod) => ({
        itemId: mod.ability_id,
        ...(mod.annotation ? { note: cut(mod.annotation, MAX_COPIED_NOTE_BYTES) } : {}),
        ...(mod.required_flex_slots === undefined ? {} : { requiredFlexSlots: mod.required_flex_slots }),
        ...(mod.sell_priority === undefined ? {} : { sellPriority: mod.sell_priority }),
        ...(mod.imbue_target_ability_id === undefined ? {} : { imbueAbilityId: mod.imbue_target_ability_id }),
      })),
    })),
    abilitySteps: (details.ability_order?.currency_changes ?? []).map((change) => ({
      abilityId: change.ability_id,
      currency: change.currency_type,
      delta: change.delta,
      ...(change.annotation ? { note: change.annotation } : {}),
    })),
    ...(tags?.length ? { tags } : {}),
  };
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

/**
 * From the best period to the wider ones: since the last balance patch, the next rank below since the patch, and only
 * then 30 days, which bring matches from before the patch, down to lower ranks.
 */
export function periods(
  minBadge: number,
  patchStart: number | null,
  nowS: number,
  fallback: readonly number[],
): Period[] {
  const monthAgo = Math.floor(nowS / DAY_S - MAX_PERIOD_DAYS) * DAY_S;
  const lower = fallback.filter((badge) => badge < minBadge);
  const month = (badge: number): Period => ({ minBadge: badge, since: monthAgo, until: nowS, variant: "30d" });
  const months = [minBadge, ...lower].map(month);
  if (patchStart === null || patchStart <= monthAgo || patchStart >= nowS) return months;
  const patch = (badge: number): Period => ({
    ...{ minBadge: badge, since: patchStart, until: nowS, variant: `patch-${patchStart}` },
  });
  return [...[minBadge, ...lower.slice(0, 1)].map(patch), ...months];
}

/** The last days of a period, for what is new. The cache tells a period that is over from the current one by its name. */
export function lastDays(period: Period, days: number): Period {
  const since = Math.floor(period.until / DAY_S - days) * DAY_S;
  return since > period.since
    ? { ...period, since, variant: period.isOver ? `${period.variant}-${days}d` : `${days}d` }
    : period;
}

/** The days before a period, as many as it has. */
export const daysBefore = (period: Period): Period => ({
  ...period,
  ...{ since: 2 * period.since - Math.floor(period.until / DAY_S) * DAY_S, until: period.since },
  ...{ variant: `${period.variant}-before`, isPast: true },
});

/** Period of an answer: a cached one can start on an earlier day, and it ends when the response arrived. */
function sentScope(fetched: Fetched<unknown>, period: Period): Scope {
  return {
    minBadge: period.minBadge,
    since: Number(fetched.sent.min_unix_timestamp ?? period.since),
    until: period.isOver ? period.until : Math.floor(fetched.at / 1000),
  };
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
      const language = spoken().game;
      const [heroes, items, ranks] = await Promise.all([
        client.get({
          path: "/v1/assets/heroes",
          params: { only_active: true, language },
          schema: heroSchema,
          variant: "levels", // The same as in 1.9, for a first start without network after an update.
          ttlMs: ASSETS_TTL,
          fresh,
        }),
        client.get({
          path: "/v1/assets/items",
          params: { language },
          schema: itemSchema,
          ttlMs: ASSETS_TTL,
          fresh,
        }),
        client.get({ path: "/v1/assets/ranks", params: { language }, schema: rankSchema, ttlMs: ASSETS_TTL, fresh }),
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

    /** Descriptions of the items that the shop and the Broker sell, as the API writes them. */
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
    async buildStats(period: Period, fresh = false, minMatches = MIN_BUILD_MATCHES): Promise<BuildCandidate[]> {
      const extra = { min_matches: minMatches };
      const result = await stats("/v1/analytics/hero-build-stats", buildStatSchema, period, extra, { fresh });
      const scope = sentScope(result, period);
      return result.data
        .filter((row) => row.players >= MIN_STYLE_PLAYERS)
        .map((row) => ({
          heroId: row.hero_id,
          buildId: row.hero_build_id,
          wins: row.wins,
          matches: row.matches,
          players: row.players,
          ...scope,
        }));
    },

    async heroStats(period: Period, fresh = false): Promise<Map<number, HeroNumbers>> {
      const result = await stats("/v1/analytics/hero-stats", heroStatSchema, period, {}, { fresh });
      const scope = sentScope(result, period);
      const rows = result.data.filter(({ matches }) => matches > 0);
      // Each match has 12 heroes, all different.
      const total = rows.reduce((sum, { matches }) => sum + matches, 0) / 12;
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

    /** Every match of a player in the normal mode, in no order. */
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
        .filter((row) => row.game_mode === NORMAL_MODE && [UNRANKED, RANKED].includes(row.match_mode))
        .map((row) => ({
          ...{ matchId: row.match_id, heroId: row.hero_id, at: row.start_time, duration: row.match_duration_s },
          ...{ kills: row.player_kills, deaths: row.player_deaths, assists: row.player_assists, souls: row.net_worth },
          ...{ won: wonOf(row), ranked: row.match_mode === RANKED, change: row.ranked_delta ?? null },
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
