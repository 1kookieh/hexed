/** Heroes, items and abilities from the answers of the API. */
import type { Level } from "../core/abilities.ts";
import { BIG_WEAPON_DAMAGE, MIN_RESIST } from "../core/config.ts";
import { type Assets, type Effect, EFFECTS, type Gain, type Hero, type Item, type Use } from "../core/types.ts";
import type { RawHero, RawItem } from "./schemas.ts";

/**
 * Where an item comes from. The API also marks seasonal items (given by the Broker) and Street Brawl legendaries as
 * shopable: only the image path tells them apart.
 */
export function originOf(
  raw: Pick<RawItem, "type" | "shop_image" | "shop_image_webp" | "shopable" | "disabled">,
): "shop" | "broker" | "brawl" | null {
  const image = raw.shop_image_webp ?? raw.shop_image ?? "";
  if (raw.type !== "upgrade" || raw.shopable !== true || raw.disabled) return null;
  return /\/items\/seasonal\//.test(image) ? "broker" : /\/items\/brawl\//.test(image) ? "brawl" : "shop";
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

/** The properties behind each effect. A resistance has to reach what a defense needs, or it is a side effect. */
const DOES: Partial<Record<Effect, RegExp>> = {
  healing: /^HealAmp\w*Penalty/,
  stun: /^(Stun|Freeze)/,
  damage: /^OutgoingDamagePenalty|^Tech(Damage|Power)Reduction$/,
  fireRate: /^FireRateSlow$/,
  health: /MaxHealth(Damage|PercentAs)|^CurrentHealthDamage|^DotHealth/,
  bulletShred: /^Bullet(Armor|Resist)Reduction$/,
  spiritShred: /^(TechArmorDamage|MagicResist)Reduction$/,
  death: /^DeathImmunity/,
  returns: /Reflected/,
  bullets: /^Deflection/,
  barrier: /CombatBarrier$/,
  slow: /^(MovementSpeedSlow|SlowPercent)$/,
};
const GUARDS: Partial<Record<Effect, RegExp>> = {
  bullets: /^(Buff)?BulletResist(PerStack)?$/,
  spirit: /^(Buff)?TechResist$/,
  melee: /^MeleeResist/,
  debuffs: /^StatusResist/,
};
/** Effects that only the text of the item tells. */
const NAMED_EFFECTS: Partial<Record<Effect, RegExp>> = {
  silence: /silence|^(upgrade_glitch|upgrade_focus_lens)$/,
  parry: /^upgrade_counterspell$/,
  cleanse: /^upgrade_(reduce_debuff_duration|unstoppable|auto_cleanse)$/,
};
/** What the player pays for the effect, and not something that the enemies suffer. */
const OWN_PRICE = /^upgrade_(cheat_death|glitch)$/;

/** What the item does to enemies or against them. Null when it is no answer. The API only tells what each item changes. */
function effectsOf(raw: RawItem, slot: Item["slot"]): Effect[] | null {
  const values = Object.entries(raw.properties ?? {}).flatMap(([name, property]) => {
    const value = Number.parseFloat(String(property?.value ?? 0));
    return value ? [{ name, value }] : [];
  });
  // What grows with each hit counts by what it reaches.
  const stacks = values.find(({ name }) => /^Max\w*Stacks$/.test(name))?.value ?? 1;
  const effects = values.map(({ name, value }) => ({ name, value: /PerStack$/.test(name) ? value * stacks : value }));
  const has = (pattern: RegExp, minimum = -Infinity): boolean =>
    effects.some(({ name, value }) => pattern.test(name) && value >= minimum);
  if (has(FARMS) || (slot === "weapon" && has(WEAPON_DAMAGE, BIG_WEAPON_DAMAGE))) return null;
  const isDefense = slot === "vitality" && !has(SUSTAINS);
  const minimum = isDefense ? MIN_RESIST.vitality : MIN_RESIST.other;
  if (!has(PROTECTS) && !has(HINDERS) && !has(RESISTS, minimum) && !NAMED_COUNTERS.test(raw.class_name)) return null;
  const pays = OWN_PRICE.test(raw.class_name);
  return EFFECTS.filter((effect) => {
    if (NAMED_EFFECTS[effect]?.test(raw.class_name)) return true;
    if (pays && (effect === "healing" || effect === "damage")) return false;
    const [does, guards] = [DOES[effect], GUARDS[effect]];
    return (does !== undefined && has(does)) || (guards !== undefined && has(guards, minimum));
  });
}

/** The properties behind what an item gives, and the value that makes it a reason to buy: less than half is a side effect. */
const GIVES: readonly (readonly [Gain, RegExp, number])[] = [
  ["souls", /^(BonusGold|StackingGold|BonusSouls)/, 1],
  ["invisible", /^InvisFade/, 0.05],
  ["allies", /^(TotalHealthRegen|HealPercentAmount)$/, 1],
  ["heals", /^HealPerStack$/, 1],
  ["chain", /^(ChainCount|RicochetTargets)$/, 0.5],
  ["crit", /^CritDamagePercent$/, 20],
  ["headshot", /^HeadShotBonusDamage$/, 10],
  ["spiritShots", /^(ProcBonus|BulletsBonus)MagicDamage$/, 5],
  ["close", /^CloseRangeBonusWeaponPower$/, 5],
  ["far", /^LongRangeBonusWeaponPower$/, 10],
  ["charges", /^BonusAbilityCharges$/, 0.4],
  ["cooldown", /^CooldownReduction$/, 9],
  ["duration", /^BonusAbilityDurationPercent$/, 9],
  ["range", /^TechRangeMultiplier$/, 10],
  ["abilityHeal", /^AbilityLifestealPercentHero$/, 7],
  ["bulletHeal", /^(BulletLifestealPercent|ActiveBonusLifesteal|HealFromHero|HealPercentPerHeadshot)$/, 7],
  ["meleeHeal", /^LifestrikeHeal$/, 25],
  ["healing", /^HealAmpCastPercent$/, 10],
  ["monsters", /^NonPlayerBonusWeaponPower$/, 10],
  ["melee", /^Bonus(Heavy)?MeleeDamage(Percent)?$/, 12],
  ["gun", /^(BaseAttackDamagePercent(AtMaxDuration|Bonus)?|WeaponPowerPerStack|WeaponDamagePerStack)$/, 20],
  ["fireRate", /^((Active)?BonusFireRate|ActivatedFireRate|FireRateBonus|FervorFireRate)$/, 15],
  ["ammo", /^BonusClipSizePercent$/, 25],
  ["velocity", /^BonusBulletSpeedPercent$/, 45],
  ["power", /^(TechPower|ImbuedTechPower|BonusSpirit|SpiritPower)$/, 15],
  ["stamina", /^Stamina$/, 1],
  ["speed", /^(BonusMoveSpeed|BonusSprintSpeed|ActiveBonusMoveSpeed)$/, 2],
  ["regen", /^(BonusHealthRegen|Regeneration|HealLifePercentOutOfCombat)$/, 2.5],
  ["health", /^BonusHealth$/, 200],
];
/** What only the text of the item tells. */
const NAMED_GIVES: Partial<Record<Gain, RegExp>> = {
  again: /^upgrade_ability_(refresher|power_shard)$/,
  pierce: /^upgrade_aprounds$/,
};

/** What the item gives to who buys it, the strongest first. */
function givesOf(raw: RawItem): Gain[] {
  const named = (Object.keys(NAMED_GIVES) as Gain[]).filter((gain) => NAMED_GIVES[gain]?.test(raw.class_name));
  const values = Object.entries(raw.properties ?? {}).map(([name, property]) => ({
    name,
    value: Number.parseFloat(String(property?.value ?? 0)) || 0,
  }));
  const found = GIVES.map(([gain, pattern, enough]) => ({
    gain,
    own: values.filter(({ name }) => pattern.test(name)).map(({ value }) => value / enough),
  }))
    // What the item also takes away is no reason to buy it.
    .filter(({ own }) => own.every((share) => share >= 0))
    .map(({ gain, own }) => ({ gain, weight: Math.max(0, ...own) }))
    .filter(({ weight }) => weight >= 0.5);
  return [...named, ...found.sort((a, b) => b.weight - a.weight).map(({ gain }) => gain)];
}

/** What only the text of the item tells about the moment: it stops effects before they come, silences the player, or saves the player. */
const NAMED_USES: Partial<Record<Use, RegExp>> = {
  before: /^upgrade_unstoppable$/,
  after: /^upgrade_fury_trance$/,
  guard: /^upgrade_(self_bubble|restorative_locket)$/,
};

/** When to use an item, by what its active part changes. The first that fits counts. */
function useOf(raw: RawItem, effects: readonly Effect[]): Use | undefined {
  if (raw.is_active_item !== true) return undefined;
  const named = (Object.keys(NAMED_USES) as Use[]).find((use) => NAMED_USES[use]?.test(raw.class_name));
  if (named) return named;
  const active = (raw.tooltip_sections ?? [])
    .filter(({ section_type }) => section_type === "active")
    .flatMap(({ section_attributes }) => section_attributes ?? [])
    .flatMap((part) =>
      [part.properties, part.elevated_properties, part.important_properties].flatMap((own) => own ?? []),
    );
  const has = (pattern: RegExp): boolean => active.some((name) => pattern.test(name));
  if (effects.includes("cleanse")) return "cleanse";
  if (has(/^(AirControl|FlyMoveSpeed|CasterBuff|Invis)/)) return "move";
  if (has(/^(Active)?BonusFireRate$|Lifesteal|SplitShot/)) return "attack";
  if (active.length > 0 && isSupport(raw)) return "ally";
  if (has(/Barrier$|Reflected|^Buff\w*Resist/) || (active.length > 0 && effects.includes("bullets"))) return "guard";
  if (has(/Slow(Percent)?$|^StatusEffect|Penalty|(Resist|Armor|Power)Reduction$|DPS|^Damage$|^Freeze/)) return "enemy";
  return has(/MoveSpeed/) ? "move" : "any";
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
  const lists = { shop: [] as Item[], broker: [] as Item[], brawl: [] as Item[] };
  for (const entry of raw) {
    const slot = entry.item_slot_type;
    const origin = originOf(entry);
    if (!origin || (slot !== "weapon" && slot !== "vitality" && slot !== "spirit")) continue;
    const effects = effectsOf(entry, slot);
    const use = useOf(entry, effects ?? []);
    const known = givesOf(entry);
    // An item that the lists do not know at least helps what its slot does: no note stays without a reason.
    const gives: Gain[] = known.length > 0 || effects?.length ? known : [slot];
    lists[origin].push({
      id: entry.id,
      className: entry.class_name,
      name: nameOf(entry),
      tier: entry.item_tier ?? 0,
      // Nobody buys a legendary: the API gives it a price of 9,999.
      cost: origin === "brawl" ? 0 : (entry.cost ?? 0),
      slot,
      active: entry.is_active_item === true,
      melee: isMelee(entry),
      ...(isSupport(entry) ? { support: true } : {}),
      counter: effects !== null,
      ...(effects && effects.length > 0 ? { effects } : {}),
      ...(gives.length > 0 ? { gives } : {}),
      ...(use ? { use } : {}),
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
  const { shop: items, broker: offers, brawl: legendaries } = lists;
  return {
    ...{ ranks, heroes: playable, items, abilities },
    ...(offers.length > 0 ? { offers } : {}),
    ...(legendaries.length > 0 ? { legendaries } : {}),
  };
}
