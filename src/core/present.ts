/** Turns a base or a match build into the message that the game stores. */
import { allItems, hyperItems } from "./path.ts";
import {
  CATEGORY_HEAD,
  CATEGORY_ITEM_WIDTH,
  CATEGORY_LINE_HEIGHT,
  CATEGORY_NAME_MARGINS,
  CATEGORY_PADDING,
  CATEGORY_ROW,
  CATEGORY_ROW_HEIGHT,
  CATEGORY_TAG_WIDTH,
  EARLY_END_S,
  LETTER_WIDTHS,
  MAX_ANNOTATION_BYTES,
  MAX_CHANGES_BYTES,
  MAX_DESCRIPTION_BYTES,
  MAX_MATCH_NOTE_BYTES,
  MAX_MATCH_NOTES_BYTES,
  MAX_NAME_CHARS,
  MAX_NOTE_EFFECTS,
  MID_END_S,
  NEW_STYLE_DAYS,
  STYLE_TAGS,
} from "./config.ts";
import { abilitySteps, type BuildCategory, type HeroBuild } from "./heroBuild.ts";
import { rate } from "./stats.ts";
import type {
  Assets,
  BaseBuild,
  BuildContent,
  BuildItem,
  BuildSource,
  Effect,
  EnemyLift,
  Gain,
  Swap,
  TeamLift,
  Hero,
  Item,
  MatchBuild,
  Sample,
  Scope,
  Step,
  StyleKey,
  Use,
} from "./types.ts";
import { STYLE_KEYS, STEPS } from "./types.ts";
import { ALT_STAR, MAIN_STAR, slotKey } from "./style.ts";
export { ALT_STAR, MAIN_STAR };
import { list, number, percent, plural, spoken, t, times } from "./text.ts";

/** Changes when the layout or naming changes, so installed bases are written again. */
const FORMAT_VERSION = 11;
/** Style badges used in build names (distinct from Blitz's ►/◆). */
const STYLE_MARK: Record<StyleKey, string> = {
  gun: "◎ GUN",
  spirit: "❖ SPIRIT",
  melee: "◈ MELEE",
  tank: "■ TANK",
  support: "✚ SUPPORT",
};
/** Names that the game translates, the same ones that published builds use. */
const STEP_TITLES: Record<Step, string> = {
  early: "#Citadel_HeroBuilds_EarlyGame",
  mid: "#Citadel_HeroBuilds_MidGame",
  late: "#Citadel_HeroBuilds_LateGame",
  hyper: "Hyper Late",
};

const minute = (seconds: number): number => Math.round(seconds / 60);
/** When each phase happens. The game and the app show the same words. */
export const phaseText = (step: Step): string => {
  const [early, mid] = [minute(EARLY_END_S), minute(MID_END_S)];
  switch (step) {
    case "early":
      return t("First {early} min.", { early });
    case "mid":
      return t("{early} to {mid} min.", { early, mid });
    case "late":
      return t("After {mid} min.", { mid });
    case "hyper":
      return t("Long matches.");
  }
};

/** Ends the name of every build made by Hexed. */
export const NAME_SUFFIX = " | Hexed";
/** And tells a match build from its base, before the end. */
const MATCH_MARK = " · Match";

/** Encodes a slot key ("gun" or "spirit:548943648") for the marker line ("gun" or "spirit-548943648"). */
const encodeSlot = (slot: string): string => slot.replace(":", "-");
const decodeSlot = (raw: string): string | null => {
  const [head, focus] = raw.split("-");
  const valid = [...STYLE_KEYS, "other" as const].find((key) => key === head);
  if (!valid) return null;
  if (focus !== undefined && !/^\d+$/.test(focus)) return null;
  return focus === undefined ? valid : `${valid}:${focus}`;
};

export const baseMarker = (heroId: number, slot: string): string =>
  `[mf:base:${heroId}:${encodeSlot(slot)}:${FORMAT_VERSION}]`;
/** Match of a match build that no match has filled yet. */
export const EMPTY_MATCH = "none";
export const matchMarker = (slot: string, matchId: string): string => `[mf:match:${encodeSlot(slot)}:${matchId}]`;

export interface Marker {
  kind: "base" | "match";
  /** Slot key: "gun", "spirit", "support", "spirit:548943648", or legacy "other". */
  style: string;
  /** Match that filled a match build. */
  matchId?: string;
}
export function readMarker(description: string | undefined): Marker | null {
  const text = description?.trimEnd() ?? "";
  const match = /(?:^|\n)\[mf:(?:base:\d+:([a-z]+(?:-\d+)?):\d+|match:([a-z]+(?:-\d+)?):(\w+))\]$/.exec(text);
  if (!match) return null;
  const [, base, own, matchId] = match;
  const style = decodeSlot(base ?? own ?? "");
  if (!style) return null;
  return base ? { kind: "base", style } : { kind: "match", style, matchId };
}

/** ID inside every build code of Hexed. The game refuses 0, and gives the build a local ID when it saves. */
export const CODE_ID = 1;

/** Style in the name of a build of Hexed, or nothing. */
export const styleInName = (name: string): StyleKey | undefined => {
  const word = / (?:◎|❖|◈|■|✚) ([A-Z]+)(?: · Match)? \| Hexed$/.exec(name)?.[1]?.toLowerCase();
  return STYLE_KEYS.find((key) => key === word);
};

/**
 * The marker of a build that Hexed made. The game writes that a build pasted from a code comes from build CODE_ID, and
 * can lose the description with the marker. The name still tells what it is: a match filled it, or it is a base.
 */
export function markerOf({ name, description, originId }: HeroBuild): Marker | null {
  if (originId !== CODE_ID) return readMarker(description);
  // New format: "✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed"
  const styled = name.endsWith(MATCH_MARK + NAME_SUFFIX) && styleInName(name);
  if (styled) return { kind: "match", style: styled, matchId: "pasted" };
  // "✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed": a base that went in with the game open.
  const base = /^[✦✧] /.test(name) && styleInName(name);
  if (base) {
    const told = readMarker(description);
    return told?.kind === "base" ? told : { kind: "base", style: base };
  }
  // Legacy formats up to 2.2.1: "« HAZE » Match Gun | Hexed" or "Haze Match | Hexed".
  const found = / Match(?: ([A-Z][a-z]+))? \| Hexed$/.exec(name);
  if (!found) return null;
  const style = STYLE_KEYS.find((key) => key === found[1]?.toLowerCase()) ?? "other";
  return { kind: "match", style, matchId: "pasted" };
}

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** Cuts text to a byte limit without breaking a character. */
export function cut(text: string, maxBytes: number): string {
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    bytes += bytesOf(char);
    if (bytes > maxBytes) break;
    end += char.length;
  }
  return text.slice(0, end);
}

const day = (seconds: number): string =>
  new Date(seconds * 1000).toLocaleDateString(spoken().locale, { month: "short", day: "numeric", timeZone: "UTC" });
export const period = ({ since, until }: { since: number; until: number }): string =>
  t("{since} to {until}", { since: day(since), until: day(until) });

/** The rank of a badge and every one above it, with the names of the API: "Oracle+". Nothing is above the last one. */
export function rankText(assets: Pick<Assets, "ranks">, badge: number): string {
  const tier = Math.floor(badge / 10);
  if (tier === 0) return t("All ranks");
  const name = assets.ranks.find((rank) => rank.tier === tier)?.name ?? `Badge ${badge}`;
  return assets.ranks.some((rank) => rank.tier > tier) ? `${name}+` : name;
}

/** Rank and period of a number: "Oracle+, Nov 26 to Dec 23". "shown" is a rank that the screen already says. */
export const scopeText = (assets: Pick<Assets, "ranks">, scope: Scope, shown?: number): string =>
  scope.minBadge === shown ? period(scope) : `${rankText(assets, scope.minBadge)}, ${period(scope)}`;

/** "56.0% win rate in 12,223 matches, Oracle+, Nov 26 to Dec 23" */
export function sampleText(assets: Pick<Assets, "ranks">, sample: Sample, shown?: number): string {
  const wins = rate(sample);
  const result =
    wins === null
      ? t("No data")
      : plural(sample.matches, "{wins} win rate in 1 match", "{wins} win rate in {n} matches", { wins: percent(wins) });
  return `${result}, ${scopeText(assets, sample, shown)}`;
}

const nameOf = (list: readonly { id: number; name: string }[], id: number, kind: string): string =>
  list.find((entry) => entry.id === id)?.name ?? `${kind} ${id}`;

/**
 * "Buy it against Mirage (2.3x as often, 5,157 matches) and Infernus (1.8x, 16,814 matches)."
 * "(150,000 matches, all heroes)" marks a number that is not only from this hero.
 */
export function liftText(against: readonly EnemyLift[], heroes: Assets["heroes"]): string {
  const parts = against.map(({ heroId, ratio, matches, everyone }) => {
    const values = { hero: nameOf(heroes, heroId, "hero"), times: times(ratio) };
    return everyone
      ? plural(matches, "{hero} ({times}, 1 match, all heroes)", "{hero} ({times}, {n} matches, all heroes)", values)
      : plural(matches, "{hero} ({times}, 1 match)", "{hero} ({times}, {n} matches)", values);
  });
  return t("Bought more often against {heroes}.", { heroes: list(parts) });
}

/** "Mostly against Haze and Mirage.", "Bought 2.1x as often against this team (98,120 matches)." The whole team counts. */
function teamSentences({ ratio, matches, everyone, top = [], lane }: TeamLift, heroes: Assets["heroes"]): string[] {
  // The number of the whole team would say that nobody needs it.
  if (lane) return [liftText(lane, heroes)];
  const names = list(top.map((id) => nameOf(heroes, id, "hero")));
  const values = { times: times(ratio) };
  const fact = everyone
    ? plural(
        matches,
        "Bought {times} as often against this team (1 match, some of other heroes).",
        "Bought {times} as often against this team ({n} matches, some of other heroes).",
        values,
      )
    : plural(
        matches,
        "Bought {times} as often against this team (1 match).",
        "Bought {times} as often against this team ({n} matches).",
        values,
      );
  return names ? [t("Mostly against {heroes}.", { heroes: names }), fact] : [fact];
}
export const teamText = (team: TeamLift, heroes: Assets["heroes"]): string => teamSentences(team, heroes).join(" ");

/** Names of the optional categories. The game does not queue what is in them. */
const optionTitle = (step: Step): string =>
  ({ early: t("Early options"), mid: t("Mid options"), late: t("Late options"), hyper: t("Counters") })[step];

/** Who the items and their order come from. */
export const mainsText = ({ players, matches }: NonNullable<BaseBuild["mains"]>, hero: string): string =>
  t("Items and order from {players} players who main {hero}, in {matches} matches.", { players, hero, matches });

/** A month can end in a dot of its own: "30 de dez." */
const closed = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

type Content = BuildContent & Pick<BaseBuild, "abilityOrder">;

const effectText = (effect: Effect): string =>
  ({
    healing: t("Cuts enemy healing."),
    silence: t("Stops enemy abilities."),
    stun: t("Stuns enemies."),
    damage: t("Makes enemies deal less damage."),
    fireRate: t("Slows enemy fire rate."),
    health: t("Its damage grows with enemy health."),
    bulletShred: t("Lowers enemy Bullet Resist."),
    spiritShred: t("Lowers enemy Spirit Resist."),
    parry: t("Your parry also blocks abilities and items."),
    death: t("Keeps you alive at a killing blow."),
    cleanse: t("Removes or blocks debuffs."),
    returns: t("Hits back at who damages you."),
    barrier: t("Gives a barrier."),
    bullets: t("Protects from bullets."),
    spirit: t("Protects from spirit damage."),
    melee: t("Protects from melee."),
    debuffs: t("Shortens debuffs."),
    slow: t("Slows enemies."),
  })[effect];

/** In which match situation to buy a counter item, e.g. melee-heavy teams -> Rebuttal. */
const whenText = (effect: Effect): string =>
  ({
    healing: t("Buy against heavy healing or lifesteal."),
    silence: t("Buy against heroes who rely on abilities to fight or escape."),
    stun: t("Buy to interrupt channeling ults or lock down mobile heroes."),
    damage: t("Buy to cut the damage of fed enemy carries."),
    fireRate: t("Buy against fast-shooting gun carries."),
    health: t("Buy against high-HP tanks and bruisers."),
    bulletShred: t("Buy when enemies stack Bullet Resist."),
    spiritShred: t("Buy when enemies stack Spirit Resist."),
    parry: t("Buy against predictable burst abilities or big ultimates to parry."),
    death: t("Buy against burst combos that can delete you instantly."),
    cleanse: t("Buy against heavy stuns, silences, or debuffs."),
    returns: t("Buy against fast-shooting heroes that melt you in duels."),
    barrier: t("Buy to survive heavy burst or engage."),
    bullets: t("Buy against heavy gun damage or fed weapon carries."),
    spirit: t("Buy against heavy spirit burst or ability damage."),
    melee: t("Buy against melee-heavy teams."),
    debuffs: t("Buy against heavy crowd control or long debuffs."),
    slow: t("Buy against fast or high-mobility heroes."),
  })[effect];

const gainText = (gain: Gain): string =>
  ({
    again: t("Lets you use an ability again."),
    souls: t("Earns you more souls."),
    monsters: t("More damage to troopers and neutral camps."),
    invisible: t("Makes you hard to see."),
    allies: t("Heals you and your allies."),
    heals: t("Heals you."),
    chain: t("Your shots also hit enemies near the target."),
    crit: t("Some of your shots deal much more damage."),
    headshot: t("Your headshots deal more damage."),
    spiritShots: t("Some of your shots add spirit damage."),
    pierce: t("Your bullets ignore part of the enemy resistance."),
    close: t("Your gun deals more damage up close."),
    far: t("Your gun deals more damage from far away."),
    charges: t("More uses of abilities that have charges."),
    cooldown: t("Your abilities come back sooner."),
    duration: t("Your abilities last longer."),
    range: t("Your abilities reach farther."),
    abilityHeal: t("Damage from your abilities heals you."),
    bulletHeal: t("Your bullets heal you."),
    meleeHeal: t("Your melee hits heal you."),
    healing: t("Your healing is stronger."),
    melee: t("Your melee hits deal more damage."),
    gun: t("Your bullets deal more damage."),
    fireRate: t("You shoot faster."),
    ammo: t("More bullets before you reload."),
    velocity: t("Faster bullets, easier to land."),
    power: t("Your abilities get stronger."),
    stamina: t("More stamina to dash and jump."),
    speed: t("You move faster."),
    regen: t("You recover health over time."),
    health: t("More health."),
    weapon: t("Makes your gun better."),
    vitality: t("Makes you harder to kill."),
    spirit: t("Makes your abilities better."),
  })[gain];

const useText = (use: Use): string =>
  ({
    before: t("Use it before enemies stun or silence you."),
    after: t("Use it after your abilities: they are blocked while it is on."),
    cleanse: t("Use it when enemies slow or weaken you."),
    move: t("Use it to reach an enemy or to get away."),
    attack: t("Use it when a fight starts."),
    ally: t("Use it when you or an ally is low on health."),
    guard: t("Use it when enemies start to hit you."),
    enemy: t("Use it on enemies in a fight."),
    any: t("Part of it only works when you use it."),
  })[use];

/** What a new player should do in a phase. Only what stays true from patch to patch: no numbers of the game. */
const lessonText = (step: Step): string =>
  ({
    early: t("In your lane, finish troopers and shoot the orbs that float up. Buy from left to right."),
    mid: t("Help your team destroy Walkers: each one opens an item slot for all of you."),
    late: t("Dying costs more time now. Stay near your team, and spend your souls before a big fight."),
    hyper: t("With full slots, sell an item before you buy the next."),
  })[step];

/** "Haze is strong in this match." */
const strongText = (strong: readonly number[], heroes: Assets["heroes"]): string =>
  plural(strong.length, "{heroes} is strong in this match.", "{heroes} are strong in this match.", {
    heroes: list(strong.map((id) => nameOf(heroes, id, "hero"))),
  });
/** Why an item entered or moved in a match build. */
export const swapReason = ({ strong, team }: Swap, heroes: Assets["heroes"]): string =>
  [...(strong ? [strongText(strong, heroes)] : []), teamText(team, heroes)].join(" ");

/** What an item did to a match build, in one sentence. */
function swapText({ outItemId, later, sooner, strong }: Swap, { items, heroes }: Assets): string {
  const name = outItemId === undefined ? "" : nameOf(items, outItemId, "item");
  const change = sooner
    ? t("Moved up in this match.")
    : !name
      ? t("Added for this match.")
      : later
        ? t("Added for this match, before {item}.", { item: name })
        : t("In this match it takes the place of {item}.", { item: name });
  return strong ? `${change} ${strongText(strong, heroes)}` : change;
}

/** What the note of an item says about its place in a match build, the most important first. */
function placeText(itemId: number, build: MatchBuild, assets: Assets): { first: string[]; last: string[] } {
  const nameIn = (id: number): string => nameOf(assets.items, id, "item");
  const [first, last]: [string[], string[]] = [[], []];
  const own = build.swaps.find(({ inItemId }) => inItemId === itemId);
  const sale = build.trades?.find(({ out }) => out === itemId);
  const moved = build.swaps.find(({ outItemId, later }) => later && outItemId === itemId);
  if (own) first.push(swapText(own, assets));
  else if (moved) first.push(t("Later in this match, because {item} comes first.", { item: nameIn(moved.inItemId) }));
  else if (build.base.core.includes(itemId) && !build.sell.includes(itemId) && !sale)
    first.push(t("Core item of this build: do not sell it."));
  const upgrade = allItems(build.path).find((entry) =>
    assets.items.find(({ id }) => id === entry.itemId)?.components.includes(itemId),
  );
  if (upgrade) last.push(t("Becomes {item} later, and you pay only the difference.", { item: nameIn(upgrade.itemId) }));
  if (sale) last.push(t("Sell it to make room for {item}.", { item: nameIn(sale.in) }));
  return { first, last };
}

/** Specific match-context reason for each counter item (fallback to whenText for future patch items). */
function itemWhy(item: Pick<Item, "className" | "effects">): string | undefined {
  switch (item.className) {
    case "upgrade_melee_rebuttal":
      return t("Stronger parry against melee-heavy teams.");
    case "upgrade_counterspell":
      return t("Parry blocks predictable abilities and ults.");
    case "upgrade_vex_barrier":
      return t("Auto-shield when stunned, hooked, or grabbed.");
    case "upgrade_siphon_bullets":
      return t("Steals max HP in long fights vs tanks.");
    case "upgrade_metal_skin":
      return t("Brief bullet immunity vs fed gun carries.");
    case "upgrade_deflecting_armor":
      return t("Deflects bullets and cuts on-hit procs.");
    case "upgrade_improved_bullet_armor":
    case "upgrade_regenerating_bullet_shield":
    case "upgrade_reinforcing_casings":
      return t("Passive bullet armor vs heavy gun teams.");
    case "upgrade_weapon_shielding":
      return t("Auto bullet shield vs early gun poke.");
    case "upgrade_spirit_bubble":
      return t("Auto spirit shield vs spirit poke and burst.");
    case "upgrade_spellbreaker":
      return t("Blocks huge single-hit spirit nukes.");
    case "upgrade_tech_purge":
    case "upgrade_magic_shield":
      return t("Passive resist vs sustained spirit damage.");
    case "upgrade_absorbing_armor":
      return t("Turns enemy spirit spam into faster cooldowns.");
    case "upgrade_auto_cleanse":
      return t("Auto-cleanses CC and grants a barrier.");
    case "upgrade_unstoppable":
      return t("Full stun and silence immunity while active.");
    case "upgrade_reduce_debuff_duration":
      return t("Cleanses debuffs, bombs, and slows.");
    case "upgrade_debuff_reducer":
    case "upgrade_blood_tribute":
      return t("Shortens stuns, burns, and bleeds.");
    case "upgrade_healbane":
    case "upgrade_spirit_burn":
      return t("Cuts enemy healing on ability hits.");
    case "upgrade_toxic_bullets":
      return t("Bullet bleed and anti-heal vs healers and tanks.");
    case "upgrade_rupture":
      return t("Active anti-heal and %HP drain vs healers.");
    case "upgrade_inhibitor":
      return t("Bullets cut enemy damage and healing.");
    case "upgrade_juggernaut":
      return t("Cuts enemy fire rate, melee, and slows.");
    case "upgrade_withering_whip":
    case "upgrade_suppressor":
      return t("Slows fire rate of fast gun carries.");
    case "upgrade_greater_withering_whip":
      return t("Disarms fed gun carries.");
    case "upgrade_phantom_strike":
      return t("Teleports onto and disarms flying or backline carries.");
    case "upgrade_target_stun":
      return t("Drops flying heroes and stops channeled ults.");
    case "upgrade_containment":
      return t("Locks dashes and escapes vs mobile heroes.");
    case "upgrade_targeted_silence":
    case "upgrade_proc_silence":
    case "upgrade_focus_lens":
      return t("Silences heroes who rely on abilities.");
    case "upgrade_glitch":
      return t("Silences, disarms, and locks items on one carry.");
    case "upgrade_return_fire":
      return t("Reflects bullets back at high fire-rate carries.");
    case "upgrade_cheat_death":
      return t("Saves you from instant burst combos.");
    case "upgrade_self_bubble":
      return t("Invulnerability to dodge big ults and focus.");
    case "upgrade_warp_stone":
      return t("Blink out of ults, hooks, and traps.");
    case "upgrade_capacitor":
      return t("Strips enemy buffs, shields, and barriers.");
    case "upgrade_rescue_beam":
      return t("Pulls and heals allies caught by engage.");
    case "upgrade_guardian_ward":
    case "upgrade_divine_barrier":
      return t("Barrier and speed to save allies from burst.");
    case "upgrade_colossus":
      return t("Heavy bullet and spirit resist in brawls.");
    case "upgrade_magic_shock":
    case "upgrade_discord":
    case "upgrade_mystic_reverb":
      return t("Scales with enemy max HP vs tanks.");
    case "upgrade_aprounds":
      return t("Bullets ignore enemy Bullet Resist.");
    case "upgrade_bullet_armor_reduction_aura":
    case "upgrade_bullet_resist_shredder":
    case "upgrade_headshot_booster2":
    case "upgrade_thermal_detonator":
    case "upgrade_weapon_backstabber":
      return t("Shreds enemy Bullet Resist.");
    case "upgrade_magic_vulnerability":
    case "upgrade_escalating_exposure":
    case "upgrade_tech_defense_shredders":
    case "upgrade_spellslinger_headshots":
    case "upgrade_spirit_sap":
    case "upgrade_acolytes_glove":
    case "upgrade_spirit_snatch":
      return t("Shreds enemy Spirit Resist.");
    case "upgrade_banshee_slugs":
      return t("Cuts enemy healing and both resistances.");
    case "upgrade_aoe_root":
      return t("Pulls and roots grouped mobile enemies.");
    case "upgrade_cold_front":
    case "upgrade_arctic_blast":
    case "upgrade_slowing_bullets":
    case "upgrade_magic_slow":
      return t("Slows fast or high-mobility heroes.");
    case "upgrade_cardio_calibrator":
    case "upgrade_fleetfoot_boots":
      return t("Resists heavy enemy slows.");
    case "upgrade_grit":
    case "upgrade_diviners_kevlar":
    case "upgrade_rocket_booster":
      return t("Extra barrier to survive burst or engage.");
    case "upgrade_tech_damage_pulse":
      return t("Constant close-range spirit damage in brawls.");
    case "upgrade_ultimate_burst":
    case "upgrade_crushing_fists":
      return t("Stuns and locks down key targets.");
    case "upgrade_fury_trance":
    case "upgrade_boxing_glove":
      return t("Sustain and defense in close brawls.");
    default:
      return item.effects?.[0] ? whenText(item.effects[0]) : undefined;
  }
}

/** Crisp 1-line situational description of a counter item for the in-shop HUD. */
export function itemSituation(item: Pick<Item, "className" | "effects" | "gives" | "use">): string {
  const why = itemWhy(item);
  if (why) return why;
  return (item.gives ?? []).map(gainText).slice(0, 1).join(" ");
}

/**
 * Why an item is in the build: what it does, when to use it, the enemies that call for it, how many matches have it, and
 * how much it wins. A match build is read during the match: it starts with what changed, and the numbers come last.
 */
export function itemNote(entry: BuildItem, assets: Assets, build?: MatchBuild, limit = MAX_ANNOTATION_BYTES): string {
  const { itemId, against, team, facts } = entry;
  const place = build && placeText(itemId, build, assets);
  const parts: string[] = [];
  const item = assets.items.find(({ id }) => id === itemId);
  const why = item ? itemWhy(item) : undefined;
  const does = [...(item?.effects ?? []).map(effectText), ...(item?.gives ?? []).map(gainText)];
  const lesson = why ? [why, ...does.slice(0, 1)] : does.slice(0, MAX_NOTE_EFFECTS);
  if (item?.use) lesson.push(useText(item.use));
  const ability = build && assets.abilities.find(({ id }) => id === entry.imbueAbilityId)?.name;
  if (ability) lesson.push(t("Put it on {ability}.", { ability }));
  if (team) parts.push(...teamSentences(team, assets.heroes));
  // An item that does nothing to the enemies is no answer to them, however often players buy it there.
  else if (against?.length && item?.counter) parts.push(liftText(against, assets.heroes));
  // An answer to an enemy is rare in the other matches, so its usual share would say the opposite.
  else if (facts) {
    const share = facts.share < 0.01 ? t("Under {percent}", { percent: percent(0.01, 0) }) : percent(facts.share, 0);
    // The description of the build already has the number of its matches.
    if (facts.group === "build") parts.push(t("{share} of matches with this build have it.", { share }));
    else
      parts.push(
        facts.group === "mains"
          ? plural(facts.matches, "{share} of 1 match of mains has it.", "{share} of {n} matches of mains have it.", {
              share,
            })
          : plural(facts.matches, "{share} of 1 match has it.", "{share} of {n} matches have it.", { share }),
      );
    const tier = item?.tier;
    const { power } = facts;
    if (!build && tier && power && power.low > 0) {
      parts.push(
        plural(
          power.purchases,
          "Wins {points} points more than other tier {tier} items (1 purchase).",
          "Wins {points} points more than other tier {tier} items ({n} purchases).",
          { points: number(power.value * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), tier },
        ),
      );
    }
  }
  const isAnswer = team !== undefined || (against?.length && item?.counter);
  const reason = isAnswer || !build ? parts.splice(0, 1) : [];
  if (build && facts) parts.unshift(t("Usually bought around minute {minute}.", { minute: minute(facts.buyTime) }));
  const all = [...(place?.first ?? []), ...lesson, ...reason, ...(place?.last ?? []), ...parts];
  // Whole sentences only: one that does not fit is left out.
  let note = "";
  for (const part of all) {
    const longer = note ? `${note} ${part}` : part;
    if (bytesOf(longer) <= limit) note = longer;
  }
  return note;
}

/** Every change of a match build, in few words: "Haze is strong in this match. Changed: Healbane (Decay later)." */
export function changesText(build: MatchBuild, assets: Assets): string {
  const { swaps, strong = [] } = build;
  const same = `${t("Same as the base")}.`;
  if (swaps.length === 0) return same;
  const parts = swaps.map(({ inItemId, outItemId, later, sooner }) => {
    const values = {
      item: nameOf(assets.items, inItemId, "item"),
      other: outItemId === undefined ? "" : nameOf(assets.items, outItemId, "item"),
    };
    if (sooner) return t("{item} (sooner)", values);
    if (outItemId === undefined) return t("{item} (new)", values);
    return later ? t("{item} (before {other})", values) : t("{item} (instead of {other})", values);
  });
  const answered = strong.filter((id) => swaps.some((swap) => swap.strong?.includes(id)));
  const start = answered.length > 0 ? `${strongText(answered, assets.heroes)} ` : "";
  for (let count = parts.length; count > 0; count--) {
    const rest = parts.length - count;
    const shown = [...parts.slice(0, count), ...(rest > 0 ? [t("{n} more", { n: rest })] : [])];
    const text = start + t("Changed for this match: {changes}.", { changes: shown.join(", ") });
    if (bytesOf(text) <= MAX_CHANGES_BYTES) return text;
  }
  return same;
}

/**
 * What to sell in a phase, first to last: the sales that make room for its items. The mid game counts on no extra slot.
 * Who has some still holds those items later, so Late Game starts with them, and ends with the cheap items that nothing
 * else replaces.
 */
export function sellIn(step: Step, { path, sell, trades = [] }: BuildContent): number[] {
  const isIn = (part: Step, id: number): boolean => path[part].some(({ itemId }) => itemId === id);
  const own = trades
    .filter((trade) => isIn(step, trade.in) || (step === "late" && isIn("mid", trade.in)))
    .map(({ out }) => out);
  if (step !== "late") return own;
  const others = trades.map(({ out }) => out);
  return [...own, ...sell.filter((id) => !others.includes(id) && !isIn("late", id))];
}

/** Text of a category. The game's own sell priority stays empty: players choose what to sell. */
export function stepText(step: Step, content: BuildContent, assets: Pick<Assets, "items">): string {
  const names = sellIn(step, content).map((id) => nameOf(assets.items, id, "item"));
  if (names.length === 0) return phaseText(step);
  return `${phaseText(step)} ${t("Sell priority: {items}.", { items: names.join(" > ") })}`;
}

const optionalText = (): string => t("Only when the note fits your match.");

const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => {
    if (
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\uff00-\uffef]/u.test(letter)
    )
      return sum + LETTER_WIDTHS.wide;
    return sum + (/\p{Script=Cyrillic}/u.test(letter) ? LETTER_WIDTHS.cyrillic : LETTER_WIDTHS.latin);
  }, 0);

/** How many lines a text takes. Chinese and Japanese have no spaces, and break after any letter. */
function linesOf(text: string, width: number): number {
  let [lines, used] = [1, 0];
  for (const [part] of text.matchAll(
    /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]|[^\s\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+\s*/gu,
  )) {
    const own = widthOf(part.trimEnd());
    if (used > 0 && used + own > width) [lines, used] = [lines + 1, 0];
    used += widthOf(part);
  }
  return lines;
}

/** Category with room for that many items per row, under its whole description. Without a size, the game hides the items. */
function category(
  name: string,
  mods: BuildCategory["mods"],
  columns: number,
  { optional, description }: { optional: boolean; description: string },
): BuildCategory {
  const width = CATEGORY_PADDING + CATEGORY_ITEM_WIDTH * columns;
  // The game writes its own names in the language of the player.
  const title = name.startsWith("#") ? 14 * LETTER_WIDTHS.latin : widthOf(name);
  const room = width - CATEGORY_NAME_MARGINS - title * 1.15 - (optional ? CATEGORY_TAG_WIDTH : 0);
  const head = CATEGORY_HEAD + CATEGORY_LINE_HEIGHT * linesOf(description, Math.max(60, room));
  const height = head + CATEGORY_ROW_HEIGHT * Math.max(1, Math.ceil(mods.length / columns));
  return { name, description, width, height, optional, mods };
}

/** One part of the path and its options side by side, in one line of the build panel. */
function line(
  step: Step,
  mods: BuildCategory["mods"],
  options: BuildCategory["mods"],
  description: string,
): BuildCategory[] {
  // The options keep their width, and a long phase breaks into more rows. A few items leave room for their text.
  const columns = Math.max(1, Math.min(Math.max(mods.length, 4), CATEGORY_ROW - options.length));
  const beside = Math.max(1, Math.min(Math.max(options.length, 4), CATEGORY_ROW - (mods.length > 0 ? columns : 0)));
  const own = [
    ...(mods.length > 0 ? [category(STEP_TITLES[step], mods, columns, { optional: false, description })] : []),
    ...(options.length > 0
      ? [category(optionTitle(step), options, beside, { optional: true, description: optionalText() })]
      : []),
  ];
  const height = Math.max(...own.map((part) => part.height ?? 0));
  return own.map((part) => ({ ...part, height }));
}

function toHeroBuild(
  heroId: number,
  name: string,
  description: string,
  content: Content,
  assets: Assets,
  tags?: number[],
  match?: MatchBuild,
): HeroBuild {
  const { path, options, counters = [], situational, abilityOrder } = content;
  const everything = [
    ...allItems(path),
    ...Object.values(options).flat(),
    ...hyperItems(content),
    ...counters,
    ...situational,
  ];
  // The longest notes with which the whole build stays inside what the game takes.
  const limits = [...(match ? [MAX_MATCH_NOTE_BYTES, 300] : []), MAX_ANNOTATION_BYTES, 180, 120, 60];
  const limit =
    limits.find(
      (own) =>
        everything.reduce((sum, entry) => sum + bytesOf(itemNote(entry, assets, match, own)), 0) <=
        MAX_MATCH_NOTES_BYTES,
    ) ?? limits[limits.length - 1];
  const mods = (entries: readonly BuildItem[]): BuildCategory["mods"] =>
    entries.map((entry) => {
      const note = itemNote(entry, assets, match, limit);
      const { itemId, imbueAbilityId } = entry;
      return { itemId, ...(note ? { note } : {}), ...(imbueAbilityId === undefined ? {} : { imbueAbilityId }) };
    });
  // The game loses the description of a pasted build, but keeps the text of its categories.
  const first = STEPS.find((step) => (step === "hyper" ? hyperItems(content) : path[step]).length > 0);
  const taught = (step: Step): string => {
    const text = `${step === "early" ? phaseText(step) : stepText(step, content, assets)} ${lessonText(step)}`;
    return match && step === first ? `${changesText(match, assets)} ${text}` : text;
  };
  return {
    heroId,
    name: name.slice(0, MAX_NAME_CHARS),
    description,
    language: 0,
    categories: [
      ...line("early", mods(path.early), mods(options.early), taught("early")),
      ...line("mid", mods(path.mid), mods(options.mid), taught("mid")),
      ...line("late", mods(path.late), mods(options.late), taught("late")),
      ...line("hyper", mods(hyperItems(content)), mods(counters), taught("hyper")),
      ...(situational.length > 0
        ? [
            category(t("Any time"), mods(situational), Math.min(Math.max(situational.length, 4), CATEGORY_ROW), {
              optional: true,
              description: optionalText(),
            }),
          ]
        : []),
    ],
    abilitySteps: abilitySteps(abilityOrder),
    ...(tags && tags.length > 0 ? { tags } : {}),
  };
}

/** Explicit focus ability (for sub-builds), or the first ability of the hero to reach 4 points. */
export function focusAbilityId(
  base: Pick<BaseBuild, "heroId" | "abilityOrder" | "focus">,
  assets?: Pick<Assets, "heroes">,
): number | undefined {
  if (base.focus !== undefined) return base.focus;
  const own = assets?.heroes.find(({ id }) => id === base.heroId)?.abilities;
  const valid = own && own.length > 0 ? new Set(own) : null;
  const counts = new Map<number, number>();
  let first: number | undefined;
  for (const id of base.abilityOrder) {
    if (valid && !valid.has(id)) continue;
    first ??= id;
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    if (count >= 4) return id;
  }
  return first;
}

/** Highest-tier, most-bought final item in the path, shown in the 3rd build icon slot. */
export function keyItemId(base: BaseBuild, assets: Pick<Assets, "items">): number | undefined {
  const byId = new Map(assets.items.map((item) => [item.id, item]));
  const all = STEPS.flatMap((step) => base.path[step]);
  const consumed = new Set(all.flatMap(({ itemId }) => byId.get(itemId)?.components ?? []));
  const finals = all.filter(({ itemId }) => !consumed.has(itemId) && byId.has(itemId));
  const pool = finals.length > 0 ? finals : all.filter(({ itemId }) => byId.has(itemId));
  const core = new Set(base.core);
  return pool
    .map((entry) => ({
      id: entry.itemId,
      tier: byId.get(entry.itemId)?.tier ?? 0,
      share: entry.facts?.share ?? 0,
      isCore: core.has(entry.itemId) ? 1 : 0,
    }))
    .sort((a, b) => b.tier - a.tier || b.share - a.share || b.isCore - a.isCore || a.id - b.id)[0]?.id;
}

/** Up to 3 icon tag IDs for CMsgHeroBuild: [style tag, focus ability, key item]. */
export function buildTags(base: BaseBuild, assets: Pick<Assets, "heroes" | "items">): number[] {
  const tags = [STYLE_TAGS[base.style.key], focusAbilityId(base, assets), keyItemId(base, assets)];
  return [...new Set(tags.filter((id): id is number => id !== undefined && id > 0))];
}

function heroOf(assets: Pick<Assets, "heroes">, heroId: number): Hero {
  const hero = assets.heroes.find((entry) => entry.id === heroId);
  if (!hero) throw new Error(`Hero ${heroId} is not in the current list`);
  return hero;
}

/** The marker always survives: only the text before it is cut. */
function describe(text: string, marker: string): string {
  return `${cut(text, MAX_DESCRIPTION_BYTES - marker.length - 1)}\n${marker}`;
}

/** Where a base without a published build comes from. */
export function computedText({ anchor }: BuildSource, { items }: Pick<Assets, "items">): string {
  const item = items.find(({ id }) => id === anchor)?.name;
  return item
    ? t(
        "No published build plays this way yet. Based on the players who bought {item} early in the last {days} days.",
        {
          item,
          days: NEW_STYLE_DAYS,
        },
      )
    : t("Based on item results, because no published build has enough matches.");
}

export function baseHeroBuild(base: BaseBuild, assets: Assets, isMain = true): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  const id = String(base.source.buildId);
  const { also = [] } = base.source;
  const source =
    base.source.kind === "published"
      ? also.length > 0
        ? t("Based on {count} published builds, starting with {id}.", { count: also.length + 1, id })
        : t("Based on published build {id}.", { id })
      : computedText(base.source, assets);
  const mains = base.mains ? ` ${mainsText(base.mains, hero.name)}` : "";
  const text = `${t("{style} build, updated every day.", { style: t(base.style.name) })} ${closed(sampleText(assets, base.sample))} ${source}${mains}`;
  return toHeroBuild(
    hero.id,
    baseName(hero, base, assets, isMain),
    describe(text, baseMarker(hero.id, slotKey(base))),
    base,
    assets,
    buildTags(base, assets),
  );
}

/**
 * "✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed" (Base) and "✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed" (Match).
 * The style badge and ending stay intact; long focus/hero names give way so every name fits within MAX_NAME_CHARS. Both
 * are cut at the same place, because the mod finds the base of a match build by what comes before the ending.
 */
function named(hero: string, focus: string | undefined, style: StyleKey, isMatch: boolean, isMain: boolean): string {
  const prefix = `${isMain ? MAIN_STAR : ALT_STAR} `;
  const longest = ` ${STYLE_MARK[style]}${MATCH_MARK}${NAME_SUFFIX}`;
  const ending = isMatch ? longest : ` ${STYLE_MARK[style]}${NAME_SUFFIX}`;
  const budget = MAX_NAME_CHARS - prefix.length - longest.length;
  const full = focus ? `${focus} ${hero}` : hero;
  if (full.length <= budget) return `${prefix}${full}${ending}`;
  if (focus && focus.length <= budget) return `${prefix}${focus}${ending}`;
  const label = focus ?? hero;
  const trimmed = budget > 1 ? `${label.slice(0, budget - 1).trimEnd()}…` : label.slice(0, Math.max(0, budget));
  return `${prefix}${trimmed}${ending}`;
}
function focusNameOf(
  base: Pick<BaseBuild, "heroId" | "abilityOrder" | "focus">,
  assets?: Pick<Assets, "heroes" | "abilities">,
): string | undefined {
  const id = focusAbilityId(base, assets);
  return id === undefined ? undefined : assets?.abilities.find((ability) => ability.id === id)?.name;
}
export const baseName = (
  hero: Pick<Hero, "name">,
  base: BaseBuild,
  assets?: Pick<Assets, "heroes" | "abilities">,
  isMain = true,
): string => named(hero.name, focusNameOf(base, assets), base.style.key, false, isMain);
/** One name per style, so a hero that is played in more than one way has more than one match build. */
export const matchName = (
  hero: Pick<Hero, "name">,
  base: BaseBuild,
  assets?: Pick<Assets, "heroes" | "abilities">,
  isMain = true,
): string => named(hero.name, focusNameOf(base, assets), base.style.key, true, isMain);

/** A match build before the first match: same items as its base, so that it can always be selected. */
export function seedHeroBuild(base: BaseBuild, assets: Assets, isMain = true): HeroBuild {
  const hero = heroOf(assets, base.heroId);
  // The game can keep this text after a match filled the build, so it has to stay true.
  const text = t(
    "Hexed fits this build to the enemy team in each match. The first text of the build says what changed.",
  );
  return toHeroBuild(
    hero.id,
    matchName(hero, base, assets, isMain),
    describe(text, matchMarker(slotKey(base), EMPTY_MATCH)),
    base,
    assets,
    buildTags(base, assets),
  );
}

const MAX_SHOP_COUNTERS = 6;
const cleanTarget = (name: string): string => name.replace(/[|:,[\]\r\n]+/g, " ").trim();
/** Compact list of counter items and target enemies for the in-shop HUD: "[mf:c:1234S:Haze|5678M:Dynamo,Lady Geist]". */
function counterTag({ swaps, counters = [] }: MatchBuild, heroes: Assets["heroes"]): string {
  const seen = new Set<number>();
  const picked: string[] = [];
  const add = (id: number, kind: "S" | "L" | "M" | "C", targets: readonly number[] = []): void => {
    if (seen.has(id) || picked.length >= MAX_SHOP_COUNTERS) return;
    seen.add(id);
    const names = [...new Set(targets)]
      .slice(0, 2)
      .map((heroId) => cleanTarget(nameOf(heroes, heroId, "hero")))
      .filter(Boolean);
    picked.push(names.length > 0 ? `${id}${kind}:${names.join(",")}` : `${id}${kind}`);
  };
  for (const swap of swaps) if (swap.strong?.length) add(swap.inItemId, "S", swap.strong);
  for (const swap of swaps)
    if (!swap.strong?.length && swap.team.lane?.length)
      add(
        swap.inItemId,
        "L",
        swap.team.lane.map(({ heroId }) => heroId),
      );
  for (const swap of swaps) add(swap.inItemId, "M", swap.team.top ?? []);
  for (const entry of counters)
    add(entry.itemId, "C", entry.team?.top ?? entry.against?.map(({ heroId }) => heroId) ?? []);
  return picked.length > 0 ? `[mf:c:${picked.join("|")}]` : "";
}

export function matchHeroBuild(build: MatchBuild, assets: Assets, isMain = true): HeroBuild {
  const names = build.enemies.map((id) => nameOf(assets.heroes, id, "hero"));
  const against = t("Against {heroes}.", { heroes: list(names) });
  const text = `${against} ${changesText(build, assets)} ${closed(sampleText(assets, build.base.sample))}`;
  const hero = heroOf(assets, build.heroId);
  const content = { ...build, abilityOrder: build.base.abilityOrder };
  const tags = counterTag(build, assets.heroes);
  const marker = tags
    ? `${tags}\n${matchMarker(slotKey(build.base), build.matchId)}`
    : matchMarker(slotKey(build.base), build.matchId);
  return toHeroBuild(
    hero.id,
    matchName(hero, build.base, assets, isMain),
    describe(text, marker),
    content,
    assets,
    buildTags(build.base, assets),
    build,
  );
}
