/** Calculation thresholds and weights. docs/CALCULATION.md explains each one. */

/** The default. What took off and Street Brawl always count from here. */
export const BADGE_ORACLE = 81;
/** The lowest rank that the builds can start from: Ritualist. builds.yml calculates each one from here up. */
export const BADGE_LOWEST = 61;
/** Ranks published daily by builds.yml, highest first. */
export const PUBLISHED_RANKS: readonly number[] = [111, 101, 91, 81, 71, 61];
/** Order used when the sample is too small: Ascendant, Phantom, Oracle, then one tier at a time. */
export const BADGE_FALLBACK: readonly number[] = [101, 91, 81, 71, 61, 51, 41];
/** A picked build that too few people play at the rank of the app takes its result from the next one with enough. */
export const PICKED_FALLBACK: readonly number[] = [...BADGE_FALLBACK, 31, 21, 11];

export const DAY_S = 86_400;
/** Longest period, also when the last balance patch is older. The API itself limits hero-build-stats to 31 days. */
export const MAX_PERIOD_DAYS = 30;
/** Period used when the long query times out (504). */
export const SHORT_PERIOD_DAYS = 14;
/** Number changes in the patch notes that make a patch count as a balance patch and restart the period. */
export const MAJOR_PATCH_CHANGES = 40;

/** How many candidates to open, best score first, until one is usable. */
export const MAX_CANDIDATES = 6;
/** Purchasable, non-situational items that a candidate must have. */
export const MIN_CANDIDATE_ITEMS = 8;
/** Minimum items per phase in a base. Below this, the most bought items fill the phase. */
export const MIN_PHASE_ITEMS = { early: 4, mid: 4, late: 7 } as const;
/** Items per phase when no published build is good enough and the base comes only from item results. */
export const COMPUTED_PHASE_ITEMS = { early: 7, mid: 7, late: 7 } as const;
export const MAX_SITUATIONAL = 14;
/** How much longer than the average the match is that pays for the Late Game. An average match ends on the way there. */
export const LATE_EXTRA_S = 600;
/** Items for when the Late Game is complete. */
export const MAX_HYPER = 8;
/** Items of the build that Hyper Late shows at least, besides the answers to an enemy team, also when nothing frees a slot for them. */
export const MIN_HYPER = 3;
/** Answers to the enemy team that may go to the start of Hyper Late, when the match has no souls for them before. */
export const MAX_HYPER_ANSWERS = 2;
/** Optional items shown next to each phase. */
export const MAX_OPTIONS = 4;

/** Slots in lane and at the end of the match, and the active item limit (FACTS, I1 and I2). */
export const LANE_SLOTS = 9;
export const FINAL_SLOTS = 12;
export const MAX_ACTIVE = 4;
/** From this tier up, an item stays, except for one of this tier that players do sell, from the late game on. Lower tiers are sold or become a component. */
export const KEEP_TIER = 3;

/** From this share up, an item is part of how the hero is played, and it stays to the end when players do not sell it. */
export const CORE_SHARE = 0.4;
/** Below this share of sales, players do not sell an item. */
export const CORE_SELL_RATE = 0.05;
/** Share of the purchases that must not become an upgrade before the sales of an item say something. */
export const MIN_KEPT_SHARE = 0.2;
/** Purchases by the players of a build at which their sell rate counts alone. With fewer, everybody's fills the rest. */
export const MIN_SALES_MATCHES = 200;
/** Share of an item's cost returned in souls when selling it in the game. */
export const SELL_REFUND = 0.5;
/** Tier 3 items that a build replaces at most. Even after 50 minutes, players sell one in ten. */
export const MAX_REPLACED = 2;
/** Longest list of items to sell. */
export const MAX_SELL_ITEMS = 8;

/** Matches with the hero in 30 days that make a player a main, and how many mains to follow, most matches first. */
export const MIN_MAIN_MATCHES = 20;
export const MAX_MAINS = 500;
/** Matches that the mains need together before they decide the build and the order. */
export const MIN_MAINS_TOTAL = 1500;
/** What a published build needs among the mains to be a candidate through them. */
export const MIN_MAINS_BUILD_MATCHES = 300;
export const MIN_MAINS_BUILD_PLAYERS = 30;
/** Matches of a common build of the mains, as a share of the matches of their most played one. */
export const COMMON_BUILD_SHARE = 1 / 3;
/** A build only loses to another by result when it is worse with this certainty: one-sided 95%, two proportions. */
export const WORSE_BUILD_Z = 1.645;
/** Share of the mains with the build that must buy an item for it to enter the path. Few matches reach the late items. */
export const MIN_PATH_SHARE = { early: 0.25, mid: 0.25, late: 0.05 } as const;
/** From this share up, an item is a staple: it is placed first, and a better number of another item does not remove it. */
export const STAPLE_SHARE = 0.5;
/** From this share up, an item of the top tier is a key item: it enters right after the staples, and cheaper ones share what is left. */
export const KEY_SHARE = 0.3;
export const KEY_TIER = 4;
/** How far ahead of the hero's average souls the path may spend. */
export const BUDGET_SLACK_S = 90;
/** Purchases at which a smaller group weighs as much as the wider one: mains, and mains with the build. */
export const PATH_K = 200;
/** How much earlier an item that everybody buys is placed than one that nobody buys, with the same average time. */
export const POPULAR_LEAD_S = 120;
/** The same inside the late game, on top of it. Many matches end there, so what most players buy cannot wait for a rare item. */
export const LATE_LEAD_S = 1200;
/** Published builds of a hero that vote on the imbue targets. */
export const POPULAR_BUILDS = 100;
/** Matches against an enemy before the page of a hero shows the result. */
export const MIN_AGAINST_MATCHES = 200;
/** Published builds shown on the page of a hero. */
export const COMMUNITY_BUILDS = 12;
/** Builds on the rise: the last days that count, each against the rest of the month. */
export const RISING_DAYS = [7, 2] as const;
/** What a build needs in those days: matches, share of the matches with the hero, and that share against the one before. */
export const MIN_RISING_MATCHES = 40;
export const MIN_RISING_SHARE = 0.015;
export const MIN_RISING_GROWTH = 1.5;
/** From here on a base is new: before those days, next to nobody played it. */
export const NEW_BUILD_GROWTH = 5;
/**
 * Many players play a style without a published build. It is new too when the items that only this style buys are in
 * this many times more matches than in the month before the last one, from a small share. It needs this many of them.
 */
export const NEW_WAY_GROWTH = 3;
export const NEW_WAY_MAX_BEFORE = 0.05;
export const MIN_WAY_ITEMS = 3;
/** The bases with this many matches that win most, of all heroes, are the top of the meta. */
export const TOP_META = 10;
export const MIN_META_MATCHES = 1000;
/** And how many builds on the rise to show for each hero. */
export const MAX_RISING = 3;
/** Purchases before the effect of an item on the chance to win is used. */
export const MIN_POWER_PURCHASES = 1500;

/** Adoption below which an item counts as abandoned at that rank. */
export const MIN_ADOPTION = 0.03;
/** Minimum adoption of an item that replaces another. */
export const MIN_REPLACEMENT_ADOPTION = 0.08;
/** How far the replacement's worst case must beat the current item's best case. */
export const CLEANUP_MARGIN = 0.01;
export const MAX_CLEANUP = 3;
/** Largest gap between average purchase times for two items to be comparable. */
export const SIMILAR_BUY_TIME_S = 240;
/** Effect worth as much as multiplying adoption by e, when there is no published build to start from. */
export const EFFECT_SCALE = 0.025;
/** Most that the effect counts: as much as buying the item e times as often. Rare items look strong, because only who needs them buys them. */
export const MAX_EFFECT = 1;
/** Highest-adoption items that the match build never swaps, besides the key item. */
export const CORE_ITEMS = 3;

/** Minimum sample of a candidate build. */
export const MIN_BUILD_MATCHES = 100;
/** Minimum number of different players. A build used by a few specialists says more about them than about the build. */
export const MIN_BUILD_PLAYERS = 100;
/** Minimum matches against each enemy before widening the period and then the rank. */
export const MIN_MATCHUP_MATCHES = 2000;
/** Share of the souls for damage that makes a melee build. The store has few items for it. */
export const MELEE_SHARE = 0.3;
/** And the share of all the souls that they need. With less, it is a tank with one or two melee items. */
export const MIN_MELEE_SOULS = 0.12;
/** Share of all the souls that makes a tank, when guns and spirit stay under the share of a clear style. */
export const TANK_SHARE = 0.55;
/** Share of all the souls in ally-healing/barrier support items that makes a support build. */
export const SUPPORT_SHARE = 0.14;
/** Share of the souls for damage in one kind that makes a build a clear example of its style. */
export const MIN_CLEAR_SHARE = 0.55;
/** And share of all the souls. With less, it is a tank with a few items of that kind. */
export const MIN_STYLE_SOULS = 0.25;
/** Two bases that share more of their souls than this are the same build. */
export const MAX_SHARED_SOULS = 0.55;
/** Support and Spirit builds share core spirit/utility items, so they may overlap slightly more before counting as twins. */
export const MAX_SUPPORT_SPIRIT_SHARED = 0.72;
/** Bases of a hero, the main one included. */
export const MAX_STYLES = 3;
/** Share of the players of the build, and of the mains, that must buy an item of the other style. Few matches reach the late items. */
export const MIN_CROSS_SHARE = { early: 0.25, mid: 0.25, late: 0.1 } as const;
/**
 * The same for an item that is proven to raise the chance to win, such as High-Velocity Rounds on some mages, and for
 * an opening to be shown next to the path as an option.
 */
export const MIN_PROVEN_SHARE = 0.15;
/** What another style needs: matches of all its clear builds together. */
export const MIN_STYLE_MATCHES = 300;
/** And the build that it starts from: players, and a win rate that is not a clear loss. */
export const MIN_STYLE_PLAYERS = 30;
export const MIN_STYLE_WIN_RATE = 0.45;
/** Maximum drop below the hero's own win rate for another style, so weak-meta heroes still get valid alternatives. */
export const MAX_STYLE_WR_DROP = 0.04;
/** Second ability focus within the same style (e.g. Grey Talon Charged Shot vs Guided Owl): matches and share of style. */
export const MIN_FOCUS_MATCHES = 1200;
export const MIN_FOCUS_SHARE = 0.15;
/**
 * Builds that the author of Hexed wants a hero to have. They take their places before the ones that the shares find,
 * and follow the list of one player who knows that way to play, because few people play it and the purchases of all the
 * others would turn it into something else. When that build is gone, the best one that maxes "focus" first speaks for
 * it, with MIN_STYLE_MATCHES. The IDs are the ones of the game.
 */
export const PICKED_BUILDS: readonly {
  heroId: number;
  style: "gun" | "spirit" | "melee" | "support";
  buildId: number;
  focus?: number;
}[] = [
  { heroId: 13, style: "gun", buildId: 817820, focus: 1080948381 }, // Haze with Fixation, beside Sleep Dagger.
  { heroId: 79, style: "spirit", buildId: 682315, focus: 3692321247 }, // Rem with the damage of Pillow Toss.
  { heroId: 52, style: "spirit", buildId: 1016029, focus: 2221949202 }, // Mirage with the damage of Djinn's Mark.
  { heroId: 1, style: "melee", buildId: 804845 }, // Melee Infernus.
  { heroId: 76, style: "spirit", buildId: 744908, focus: 2001589780 }, // Graves with Grasping Hands, then her ultimate.
  { heroId: 76, style: "spirit", buildId: 987837, focus: 3214055642 }, // Graves with Jar of Dead.
  { heroId: 77, style: "melee", buildId: 985760 }, // Melee Apollo. Few people play it, so the next one stands in.
  { heroId: 77, style: "melee", buildId: 737952 },
  { heroId: 77, style: "gun", buildId: 941113 }, // Gun Apollo. Few people play it, so the next one stands in.
  { heroId: 77, style: "gun", buildId: 458693 },
  { heroId: 65, style: "melee", buildId: 850350 }, // Melee Venator.
  { heroId: 65, style: "melee", buildId: 419435 },
  { heroId: 20, style: "support", buildId: 376689 }, // Support Ivy.
  { heroId: 88, style: "melee", buildId: 855826 }, // Melee Baba.
];
/** A style that has no published build yet shows in the purchases of the last days first. */
export const NEW_STYLE_DAYS = 7;
/** What the item that stands for it needs in those days: matches, share of the matches of the hero, and an early purchase. */
export const MIN_ANCHOR_MATCHES = 300;
export const MIN_ANCHOR_SHARE = 0.05;
export const MAX_ANCHOR_TIME_S = 900;
/** Items to try for each style. */
export const MAX_ANCHORS = 4;
/** How many published builds of a hero to open when looking for other styles, most used first. */
export const MAX_STYLE_CANDIDATES = 40;
/** Published builds of one style that a base joins. */
export const MAX_JOINED_BUILDS = 5;
/** How close the list of another build is to what the players of the first one buy (cosine), to join it. */
export const MIN_JOINED_LIKENESS = 0.5;
/** The base of another style stays this long without a new one, so that it does not come and go with the sample. */
export const KEEP_STYLE_MS = 7 * 86_400_000;
/** Matches that halve the effect of an item on the win rate. */
export const K = 500;
/** Expected purchases that halve the lift of an item against one enemy. */
export const LIFT_K = 200;
/** The API leaves out an item with fewer purchases than this. */
export const API_MIN_PURCHASES = 20;
/** Purchases that one hero should have against an enemy before it counts in the answers of all heroes. */
export const MIN_POOL_EXPECTED = 50;
/** Heroes that a daily run needs for its answers to replace the saved ones. */
export const MIN_POOL_HEROES = 20;
/** Share of the hero's players that must buy a vitality item for it to answer a team. Few people buy each defense in an average match. */
export const MIN_DEFENSE_ADOPTION = 0.01;
/** Resistance, in percent, from which an item counts as a defense. Outside vitality a small one is only a side effect. */
export const MIN_RESIST = { vitality: 10, other: 20 } as const;
/** Weapon damage, in percent, from which a weapon item is bought for the damage, whatever else it does. */
export const BIG_WEAPON_DAMAGE = 20;
/** Distance in score at which the right defense takes the place of one that this team does not call for. */
export const STRONG_LIFT = 0.4;
/** Minimum score, and minimum score difference, to swap an item. The score is a sum over the enemies. */
export const MIN_LIFT = 0.2;
/** Items of a tier with a lift against an enemy, from which their mean says what the whole tier does there. */
export const MIN_DRIFT_ITEMS = 8;
export const MAX_SWAPS = 6;
/** Weight of the lane enemies for early items. It only ranks the items and never shows up in a number. */
export const LANE_WEIGHT = 2;
/** Reduced positive weight of enemies outside the player's lane for early-game items, so other lanes never cancel a lane counter. */
export const NON_LANE_EARLY_WEIGHT = 0.25;
/** How much more often an item is bought against an enemy of the lane, at least, to name that enemy as the reason. */
export const MIN_LANE_REASON = 1.05;
/**
 * Souls of an enemy, against the average of the match, from which the build answers that enemy more than the others. In
 * 150 matches from Oracle up, one team in three has such a player at any moment, and two of them only 2% of the time.
 */
export const STRONG_SOULS = 1.25;
/** Or an enemy with at least this many kills and this share of the average kills of the match. */
export const STRONG_KILLS = 5;
export const STRONG_KILLS_RATIO = 2;
/** How much more than the others a strong enemy weighs. */
export const STRONG_WEIGHT = 2;
/** How much more often an item is bought against a strong enemy, at least, to be the next purchase. */
export const MIN_STRONG_LIFT = 1.15;
/** Items that may change each time that another enemy gets strong. */
export const MAX_STRONG_SWAPS = 2;
/** Enemies in a complete roster. */
export const TEAM_SIZE = 6;
/** Imports that the app accepts to fail before it asks for a manual copy. */
export const MAX_IMPORT_ATTEMPTS = 3;
/** Time to read the roster, counted from the clock. The lobby opens up to 91 s before it. */
export const ROSTER_LIMIT_MOD_MS = 90_000;
export const ROSTER_LIMIT_MS = 180_000;
export const LOBBY_TO_CLOCK_MS = 120_000;
/** The mod waits for the code only while the shop is open. */
export const WANT_FRESH_MS = 8000;

/** 95% z for the Wilson lower bound. */
export const WILSON_Z = 1.96;

/** End of the lane phase and of the mid game, in seconds. */
export const EARLY_END_S = 600;
export const MID_END_S = 1500;

/** Limits of a build in the game: whole message, title, description and item note. */
export const MAX_BUILD_BYTES = 16_000;
export const MAX_NAME_CHARS = 50;
export const MAX_DESCRIPTION_BYTES = 1024;
export const MAX_ANNOTATION_BYTES = 240;
/** A match build says more: popular builds of the game have notes of 361 bytes, and more text than this in all. */
export const MAX_MATCH_NOTE_BYTES = 360;
export const MAX_MATCH_NOTES_BYTES = 11_000;
/** What changed in a match build, in the text of its first category. */
export const MAX_CHANGES_BYTES = 480;
/** What an item does, in its note: that many sentences. */
export const MAX_NOTE_EFFECTS = 2;
/** Longest note accepted from the build of another player. Real ones go past 360 bytes. */
export const MAX_COPIED_NOTE_BYTES = 1024;
/** Local build IDs that the game uses in "My Builds". */
export const MAX_LOCAL_ID = 1000;
/** Official Deadlock build tag IDs (from /v1/assets/build-tags) for the first icon slot of a build. */
export const STYLE_TAGS = {
  gun: 47026193,
  spirit: 36498494,
  melee: 3401565923,
  tank: 4213205702,
  support: 38758251,
} as const;

/**
 * Category size in the build editor, measured on published builds and on a picture of the game: one row holds up to 11
 * items in one or two categories. The items start under the head, which grows with each line of the description.
 */
export const CATEGORY_ROW = 11;
export const CATEGORY_ITEM_WIDTH = 90;
export const CATEGORY_PADDING = 24;
export const CATEGORY_ROW_HEIGHT = 120;
export const CATEGORY_HEAD = 26;
export const CATEGORY_LINE_HEIGHT = 19;
/** What the name and the margins take from the width of the description, and the "Optional" tag of the game. */
export const CATEGORY_NAME_MARGINS = 32;
export const CATEGORY_TAG_WIDTH = 80;
/** Width of a letter, a little more than in the game (15 px semi-bold): Latin, Cyrillic, and Chinese, Japanese and Korean. */
export const LETTER_WIDTHS = { latin: 7.4, cyrillic: 8.5, wide: 15.5 };

/** Hour of the day from which the bases of all heroes are calculated again. */
export const DAILY_HOUR = 4;
/** Each installation waits up to this long after it, always the same time. */
export const DAILY_SPREAD_MIN = 180;
/** Limits of the API per IP, in megabytes read from its database (docs/API.md). */
export const API_MINUTE = 26_000;
export const API_HOUR = 65_000;
/** Part of those limits that this app uses: everything, and the daily run, which leaves room for matches. */
export const API_SHARE = 0.85;
export const API_DAILY_SHARE = 0.75;
/** Cost of a call that was never made before, until its answer tells. */
export const UNKNOWN_COST = 500;
/** Older answers are used, but they do not count as today's. */
export const MAX_DATA_AGE_MS = 12 * 3_600_000;
/**
 * How often the app looks for the game among the programs. Windows starts a program for each look, so not too often.
 * During a game, a log that grows answers in its place.
 */
export const PROCESS_CHECK_MS = 10_000;
/** Steam may still be sending the file to the cloud right after the game closes. */
export const SETTLE_MS = 10_000;
/** Steam writes who signed in to a file and to the registry, and not at the same moment. */
export const LOGIN_SETTLE_MS = 60_000;
/** Longest time the build code stays in the clipboard. The mod gives up long before this. */
export const LEASE_MS = 20_000;
/** How often a base is offered in the Hideout before it waits for the game to close. */
export const MAX_BASE_TRIES = 2;
/** The mod asks every 4 s. One that still asks this long after the loan does not see the code: the store was not just closed. */
export const UNSEEN_MS = 5000;
/** When to ask the API for the teams: without the mod, and with it when it has not reported them. */
export const LIVE_AFTER_FOUND_MS = 30_000;
export const LIVE_AFTER_CLOCK_MS = 45_000;
/** Until this long after the clock starts, the lane can change the first items. Later the player has bought them. */
export const LANE_UNTIL_MS = 120_000;
/** After this, a match without teams keeps the build that is already in the game. */
export const LIVE_STOP_MS = 480_000;
/** How often the app looks for new builds of the project, and how old the ones it has can get before it calculates. */
export const PUBLISHED_CHECK_MS = 2 * 3_600_000;
export const PUBLISHED_KEEP_MS = 36 * 3_600_000;
/** A rank that loads faster than this changes the screens without a word. */
export const RANK_QUIET_MS = 1000;
/** Wait after a failure of each kind of work. */
export const RETRY_MS = {
  locate: 60_000,
  assets: 60_000,
  bases: 30 * 60_000,
  install: 60_000,
  mod: 60_000,
  match: 15_000,
  meta: 5 * 60_000,
  live: 30_000,
  copy: 3000,
} as const;
/** When a setting could not be written to its file, how long until the next try. */
export const SAVE_AGAIN_MS = 5000;
/** Times in a row that every base disappears before the app stops writing. */
export const MAX_CLOUD_STRIKES = 2;
/** Matches in the form of the player, and on each page of the list below it. */
export const PROFILE_FORM = 20;
/** Matches that a player needs before "top 10%" means something, and how many players it compares with. */
export const MIN_CROWD_MATCHES = 20;
export const CROWD_PLAYERS = 2000;
/** Updates that the tier lists can go back to, and how close together two updates count as one. */
export const PATCHES_SHOWN = 6;
export const PATCH_GROUP_DAYS = 7;
/** Patches that the page of a hero shows, of those that changed the hero. */
export const HERO_PATCHES_SHOWN = 4;
export const PROFILE_PAGE = 10;
/** Players that one search asks for. Each one also counts as one question about a rank. */
export const PLAYERS_FOUND = 100;
/** Letters of a player search. */
export const SEARCH_LENGTH = { min: 2, max: 80 };

// ---- Broker

/**
 * The Broker is in the game. Valve took him out on 2026-12-25, so the app shows nothing of him and asks for nothing.
 * What the mod already has stays in it: the game never opens his window. When he comes back, this is all to change.
 */
export const BROKER_IS_OPEN: boolean = false;

/** Picks of all heroes together below which an item gets no grade. */
export const BROKER_MIN_PICKS = 50;
/** Win rate that an item gains in its grade for each time that players take it over the usual share of its tier. */
export const BROKER_PICK_WORTH = 0.015;
/** Picks of a hero that count as much as what the item does for all heroes. */
export const BROKER_STRENGTH = 200;
/** The query reads every purchase since this many days, for all heroes at once. */
export const BROKER_DAYS = 7;
/** Picks of a hero in one tier that the labels in the game need. Below this they use the next lower rank. */
export const BROKER_MIN_TIER = 400;
/** Picks of a hero in all tiers below which the next lower rank is asked for too. */
export const BROKER_MIN_HERO = 4 * BROKER_MIN_TIER;

// ---- Street Brawl

/** The same as BROKER_DAYS, for the drafts of Street Brawl: about 175 MB of the hourly limit of the API for each call. */
export const BRAWL_DAYS = 7;
/**
 * The same as BROKER_PICK_WORTH. A tier has up to 46 items here and hundreds of thousands of picks, so the results
 * speak for themselves: with the value of the Broker, 18% of the S and A went to items that win less than usual.
 */
export const BRAWL_PICK_WORTH = 0.003;
/** Part of the usual share of its tier below which an item does not reach S. */
export const BRAWL_COMMON_SHARE = 0.5;
/**
 * A step of the ability order needs this many matches, and this part of the matches of the most common one. Between
 * those, the results decide: the first point of Haze is a tie in matches (75,053 and 73,837) with 50.4% and 55.4% won.
 */
export const BRAWL_STEP_MATCHES = 200;
export const BRAWL_STEP_SHARE = 0.5;

// ---- Tier list

/** Where S, A, B, C and D begin, in usual distances from the middle of the group. The rest is F. */
export const GRADE_CUTS: readonly number[] = [1, 0.4, -0.3, -0.9, -1.5];
/** Results that a group needs before it is a comparison. */
export const MIN_GRADED_GROUP = 3;
/** Standard errors that come off a result before it gets a grade. */
export const GRADE_DOUBT = 0.3;
/** Turns the median distance into a standard deviation, for a normal distribution. */
export const NORMAL_MAD = 1.4826;
/**
 * Win rate that a hero in every match would get over a hero in none. Rare heroes win more because mostly their mains
 * play them, so the same win rate says more about a popular one.
 */
export const PICK_WORTH = 0.03;
/** Part of the matches below which something does not reach S. */
export const S_MIN_PICK = { hero: 0.05, item: 0.02, offer: 0.03 } as const;
/** Matches of a hero, or purchases of an item, below which there is no grade. */
export const MIN_GRADED_PICKS = 300;

// ---- Items screen

/** Below this change, players do not change their mind about an item because of an enemy. */
export const MIN_NOTABLE_AGAINST = 0.05;
