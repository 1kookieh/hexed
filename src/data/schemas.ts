/** What the API answers, as far as Hexed uses it. A field that is not here never reaches the rest of the app. */
import { z } from "zod";

export const id = z.number().int().nonnegative();
export const count = z.number().int().nonnegative();
const text = z.string().nullish();
const flag = z.boolean().nullish();

export const heroSchema = z.array(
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
    models: z.object({ hero_select: text }).nullish(),
  }),
);

const names = z.array(z.string()).nullish();
export const itemSchema = z.array(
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
    // Only the names, to tell what an item does by itself from what it does when the player uses it.
    tooltip_sections: z
      .array(
        z.object({
          section_type: text,
          section_attributes: z
            .array(z.object({ properties: names, elevated_properties: names, important_properties: names }))
            .nullish(),
        }),
      )
      .nullish(),
  }),
);
/** What the description of an item is made of. Big, so only the screens that show it ask for it. */
export const itemTextSchema = z.array(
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
                properties: names,
                elevated_properties: names,
                important_properties: names,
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
export const rankSchema = z.array(
  z.object({ tier: z.number().int(), name: z.string(), images: z.object({ large_webp: z.string() }).optional() }),
);
export type RawHero = z.infer<typeof heroSchema>[number];
export type RawItem = z.infer<typeof itemSchema>[number];

export const patchSchema = z.array(z.object({ title: z.string(), pub_date: z.string(), content: text }));
export const steamEventsSchema = z.object({
  events: z.array(
    z.object({
      gid: z.string(),
      event_name: z.string(),
      rtime32_start_time: z.number(),
      announcement_body: z
        .object({
          posttime: z.number().optional(),
          body: text,
        })
        .nullish(),
    }),
  ),
});
export const crowdRowSchema = z.array(
  z.object({
    ...{ account_id: id, matches_played: count, wins: count, time_played: count },
    ...{ kills: count, deaths: count, assists: count, networth_per_min: z.number() },
  }),
);
export const bigDaySchema = z.array(z.string());
export const buildStatSchema = z.array(
  z.object({ hero_id: id, hero_build_id: id, wins: count, matches: count, players: count }),
);
export const itemStatSchema = z.array(
  z.object({ item_id: id, bucket: id, wins: count, matches: count, avg_buy_time_s: z.number(), sold: count.nullish() }),
);
export const curveSchema = z.array(z.object({ game_time: z.number(), net_worth_avg: z.number() }));
export const gameSchema = z.array(z.object({ avg_duration_s: z.number().positive() })).min(1);
export const playerSchema = z.array(z.object({ account_id: id, matches: count }));
/** The same answer without who they are. */
export const playerMatchesSchema = z.array(z.object({ matches: count }));
export const powerSchema = z.array(
  z.object({
    item_id: id,
    bucket: id,
    wpa: z.number(),
    wpa_low: z.number(),
    wpa_high: z.number(),
    purchases: count,
  }),
);
export const heroStatSchema = z.array(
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
export const counterSchema = z.array(z.object({ hero_id: id, enemy_hero_id: id, wins: count, matches_played: count }));
export const treeSchema = z.array(z.object({ abilities: z.array(id), wins: count, matches: count }));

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
export const [buildSchema, authoredSchema] = [buildOf({}), buildOf({ author_account_id: id.nullish() })];
export type PublishedAnswer = z.infer<typeof buildSchema>[number]["hero_build"] & { author_account_id?: number | null };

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
export const profileSchema = z.array(
  z.object({ account_id: id, personaname: z.string(), avatarfull: z.string().nullish() }).extend({
    friends: z.array(z.object({ account_id: id })).nullish(),
  }),
);
export const foundSchema = z.array(
  z.object({
    ...{ account_id: id, personaname: z.string(), avatarfull: z.string().nullish(), matches_played_last_30d: count },
  }),
);
export const playedSchema = z.array(
  z.object({
    ...{ match_id: id, hero_id: id, start_time: count, match_duration_s: count, player_team: id, match_result: id },
    ...{ player_kills: count, player_deaths: count, player_assists: count, net_worth: count },
    ...{ game_mode: id, match_mode: id, player_match_outcome: id.nullish(), ranked_delta: z.number().nullish() },
  }),
);
export const lastRankSchema = z.object({
  badge: count,
  last_match: z.object({ start_time: count, player_rank_final_flat_progress: count.nullish() }).nullish(),
});
export const seasonSchema = z.array(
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
export const endedSchema = z.object({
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
export const badgesSchema = z.array(z.object({ account_id: id, badge: count }));
export type RawPlayed = z.infer<typeof playedSchema>[number];
