/** Builds that players published, from the answers of the API. */
import type { z } from "zod";
import { MAX_COPIED_NOTE_BYTES, MAX_DESCRIPTION_BYTES, MAX_NAME_CHARS } from "../core/config.ts";
import type { HeroBuild } from "../core/heroBuild.ts";
import { cut } from "../core/present.ts";
import type { PublishedBuild } from "../core/types.ts";
import type { PublishedAnswer, wholeBuildSchema } from "./schemas.ts";

export function toPublished({ hero_build: build }: { hero_build: PublishedAnswer }): PublishedBuild {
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
