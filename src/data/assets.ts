/** Heroes, items and abilities from the answers of the API. */
import type { Level } from "../core/abilities.ts";
import { BIG_WEAPON_DAMAGE, MIN_RESIST } from "../core/config.ts";
import type { Assets, Hero, Item } from "../core/types.ts";
import type { RawHero, RawItem } from "./schemas.ts";

/**
 * Items that souls can buy in the normal mode. The API also marks seasonal items (given by the
 * Broker) and Street Brawl legendaries as shopable: only the image path tells them apart.
 */
export function originOf(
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

/** True when the item heals, shields or buffs allies (support builds on Rem, Nurse Harrow, Paige, Dynamo). */
function isSupport(raw: RawItem): boolean {
  if (raw.class_name === "upgrade_dps_aura") return true; // Heroic Aura
  const num = (name: string): number => Number.parseFloat(String(raw.properties?.[name]?.value ?? 0)) || 0;
  if (num("HealAmpCastPercent") > 0 || num("HealPerStack") > 0 || num("HealPercentAmount") > 0) return true;
  if (num("GuardianWardCombatBarrier") > 0) return true;
  const ranged = num("AbilityCastRange") > 0 || num("AuraRadius") > 0;
  return ranged && (num("TotalHealthRegen") > 0 || num("CombatBarrier") > 0);
}

/** Farming items, which also pay with a weakness or work on troopers. */
const FARMS = /Gold|Souls|^NonPlayer/;
const PROTECTS = /Barrier$|Reflected|^Deflection|Parry|^DeathImmunity/;
/** Weaker healing, damage, resistance or movement of the enemy, or damage by the health that the enemy has. */
const HINDERS =
  /^HealAmp\w*Penalty|Slow(Percent)?$|^GroundDashReduction|^Stun|^Freeze|^Silence|^OutgoingDamagePenalty|(Power|Damage|Resist|Armor)Reduction$|MaxHealth(Damage|PercentAs)|^CurrentHealthDamage|^DotHealth|^HealthSteal/;
const RESISTS = /^(Bullet|Tech|Melee|Status|Slow)Resist(ance)?(Percent|PerStack)?$/;
/** Counters whose effect is not expressed in numeric properties (armor penetration, ally rescue, silence actives). */
const NAMED_COUNTERS = /silence|^upgrade_aprounds$|^upgrade_rescue_beam$/;
const WEAPON_DAMAGE = /WeaponPower$|^BaseAttackDamagePercent$/;
const SUSTAINS = /Lifesteal|^HealAmp(Cast|Regen)Percent$/;

/** True when the item does something to enemies or against them. The API has no such mark, only what each item changes. */
function isCounter(raw: RawItem, slot: Item["slot"]): boolean {
  const values = Object.entries(raw.properties ?? {}).flatMap(([name, property]) => {
    const value = Number.parseFloat(String(property?.value ?? 0));
    return value ? [{ name, value }] : [];
  });
  // What grows with each hit counts by what it reaches.
  const stacks = values.find(({ name }) => /^Max\w*Stacks$/.test(name))?.value ?? 1;
  const effects = values.map(({ name, value }) => ({ name, value: /PerStack$/.test(name) ? value * stacks : value }));
  const has = (pattern: RegExp, minimum = -Infinity): boolean =>
    effects.some(({ name, value }) => pattern.test(name) && value >= minimum);
  if (has(FARMS) || (slot === "weapon" && has(WEAPON_DAMAGE, BIG_WEAPON_DAMAGE))) return false;
  const isDefense = slot === "vitality" && !has(SUSTAINS);
  return (
    has(PROTECTS) ||
    has(HINDERS) ||
    has(RESISTS, isDefense ? MIN_RESIST.vitality : MIN_RESIST.other) ||
    NAMED_COUNTERS.test(raw.class_name)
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
      ...(isSupport(entry) ? { support: true } : {}),
      counter: isCounter(entry, slot),
      imbue: !entry.imbue ? false : entry.imbue.includes("non_ult") ? "non-ultimate" : "any",
      components: (entry.component_items ?? []).flatMap((name) => byClass.get(name)?.id ?? []),
      image: entry.shop_image_webp ?? entry.shop_image ?? null,
    });
  }
  // The address ends in the path of the model in the game, without its extension, and the name of the picture.
  const modelOf = (hero: RawHero): string | undefined =>
    /\/(models\/heroes[\w/]+)\/hero_select\.\w+$/.exec(hero.models?.hero_select ?? "")?.[1];
  const playable = heroes
    .filter((hero) => hero.player_selectable !== false && !hero.disabled)
    .map((hero): Hero => ({
      id: hero.id,
      className: hero.class_name,
      name: hero.name,
      image: hero.images?.icon_image_small_webp ?? hero.images?.icon_image_small ?? null,
      art: {
        card: hero.images?.icon_hero_card_webp ?? null,
        background: hero.images?.background_image_webp ?? null,
        logo: hero.images?.name_image ?? null,
        // It ends up in a style, so nothing but a color goes through.
        color: /^#[0-9a-f]{6}$/i.exec(hero.colors?.style_hex ?? "")?.[0] ?? null,
      },
      abilities: [1, 2, 3, 4].flatMap((slot) => byClass.get(hero.items?.[`signature${slot}`] ?? "")?.id ?? []),
      levels: levelTable(hero.level_info ?? {}),
      ...(hero.hideout_rich_presence ? { hideout: hero.hideout_rich_presence } : {}),
      ...(modelOf(hero) ? { model: modelOf(hero) } : {}),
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
