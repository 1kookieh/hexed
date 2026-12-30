import { withoutWaiting } from "./abilities.ts";
import {
  COMMON_BUILD_SHARE,
  COMPUTED_PHASE_ITEMS,
  CORE_ITEMS,
  EFFECT_SCALE,
  K,
  KEEP_TIER,
  KEY_SHARE,
  KEY_TIER,
  MAX_ANCHOR_TIME_S,
  MAX_ANCHORS,
  MAX_CLEANUP,
  MAX_EFFECT,
  MAX_HYPER,
  MIN_ADOPTION,
  MIN_ANCHOR_MATCHES,
  MIN_ANCHOR_SHARE,
  MIN_CANDIDATE_ITEMS,
  MAX_JOINED_BUILDS,
  MAX_STYLE_WR_DROP,
  MIN_JOINED_LIKENESS,
  MIN_BUILD_MATCHES,
  MIN_FOCUS_MATCHES,
  MIN_FOCUS_SHARE,
  MIN_LIFT,
  MIN_PATH_SHARE,
  MIN_PHASE_ITEMS,
  MIN_PROVEN_SHARE,
  MIN_REPLACEMENT_ADOPTION,
  MIN_STYLE_MATCHES,
  MIN_STYLE_WIN_RATE,
  STAPLE_SHARE,
  WORSE_BUILD_Z,
} from "./config.ts";
import {
  belongs,
  clearlyWorse,
  factsOf,
  type HeroData,
  isProven,
  isSideOpening,
  mainShare,
  phaseOf,
  popularity,
  powerOf,
  type Purchases,
  strongestAgainst,
  suitsStyle,
  adoption,
  topShare,
  wantedShare,
} from "./heroData.ts";
import {
  waitingItems,
  arrange,
  catalogue,
  consumed,
  finalItems,
  fits,
  mapGroups,
  pacedTimes,
  sellOrder,
  usualItems,
  withItem,
  withTarget,
} from "./path.ts";
import { rate, shrink, wilson } from "./stats.ts";
import { isAbout, readStyle, styleOf } from "./style.ts";
import type {
  AbilityNode,
  BaseBuild,
  BuildItem,
  Hero,
  Item,
  Mains,
  Phase,
  PublishedBuild,
  Sample,
  StyleKey,
  WinCount,
} from "./types.ts";
import { PHASES } from "./types.ts";

/** One unlock and three upgrades each. */
const STEPS_PER_ABILITY = 4;

const SITUATIONAL =
  /situat|option|counter|against|versus|\bvs\b|if need|maybe|flex|extra|swap|altern|luxur|luxer|sell|defens|pick|test|utilit/i;
const MAIN = /early|lane|laning|start|mid|late|end.?game|final/i;
const LATE = /late|end.?game|final/i;

/** Order of ties everywhere: larger value first, then larger sample, then smaller ID. */
function byValue<T extends { value: number; matches: number; id: number }>(a: T, b: T): number {
  return b.value - a.value || b.matches - a.matches || a.id - b.id;
}

/** Candidates from best to worst: Wilson lower bound, then popularity, then ID. */
export function rankCandidates<T extends WinCount & { buildId: number }>(candidates: readonly T[]): T[] {
  return candidates
    .map((source) => ({
      source,
      value: wilson(source)?.low ?? -1,
      matches: source.matches,
      id: source.buildId,
    }))
    .sort(byValue)
    .map((entry) => entry.source);
}

/** Builds of the mains that are common enough to compare by result: a few good players lift the win rate of a rare one. */
export function commonBuilds<T extends WinCount>(candidates: readonly T[]): T[] {
  const most = Math.max(0, ...candidates.map(({ matches }) => matches));
  return candidates.filter(({ matches }) => matches >= most * COMMON_BUILD_SHARE);
}

/**
 * How close the list of a build is to what all the mains buy now, from 0 to 1: the cosine of both, by souls. A list
 * written before a patch, or for a niche, has items that few buy and misses the ones that most do.
 */
export function likeness(
  build: PublishedBuild,
  mains: { matches: number; stats: ReadonlyMap<number, WinCount> },
  items: ReadonlyMap<number, Item>,
): number {
  const listed = new Set(classify(items, build).main.map(({ itemId }) => itemId));
  let [both, own, all] = [0, 0, 0];
  for (const { id, cost } of items.values()) {
    const share = (mains.stats.get(id)?.matches ?? 0) / mains.matches;
    all += cost * share ** 2;
    if (!listed.has(id)) continue;
    own += cost;
    both += cost * share;
  }
  return own > 0 && all > 0 ? both / Math.sqrt(own * all) : 0;
}

/** True when the lower win rate of "entry" is more than chance. */
function isWorse(entry: WinCount, best: WinCount): boolean {
  const [low, high] = [entry.wins / entry.matches, best.wins / best.matches];
  const variance = (low * (1 - low)) / entry.matches + (high * (1 - high)) / best.matches;
  return high - low > WORSE_BUILD_Z * Math.sqrt(variance);
}

/**
 * Builds of the mains. Among the common ones, the results that the sample cannot tell from the best come first, the
 * one closest to what the mains buy ahead. The rare ones go last, most played first.
 */
export function rankMainsBuilds<T extends WinCount & { buildId: number }>(
  candidates: readonly T[],
  closeness: ReadonlyMap<number, number> = new Map(),
): T[] {
  const common = rankCandidates(commonBuilds(candidates));
  const best = common[0];
  const isTied = (entry: T): boolean => best !== undefined && !isWorse(entry, best);
  const close = ({ buildId }: T): number => closeness.get(buildId) ?? 0;
  const rare = candidates.filter((entry) => !common.includes(entry));
  return [
    // The sort is stable: without a difference, the order by result stays.
    ...common.filter(isTied).sort((a, b) => close(b) - close(a)),
    ...common.filter((entry) => !isTied(entry)),
    ...rare.sort((a, b) => b.matches - a.matches || b.wins - a.wins || a.buildId - b.buildId),
  ];
}

/** Weight of an effect on the chance to win, next to the logarithm of how common the item is. */
const effectWeight = (effect: number): number => Math.max(-MAX_EFFECT, Math.min(MAX_EFFECT, effect / EFFECT_SCALE));

/** Average win rate of the items of each tier, to compare items of similar cost. */
function tierRates(data: HeroData): Map<number, number> {
  const totals = new Map<number, WinCount>();
  for (const stat of data.stats.values()) {
    const tier = data.items.get(stat.itemId)?.tier;
    if (tier === undefined) continue;
    const total = totals.get(tier) ?? { wins: 0, matches: 0 };
    totals.set(tier, { wins: total.wins + stat.wins, matches: total.matches + stat.matches });
  }
  return new Map([...totals].map(([tier, total]) => [tier, rate(total) ?? 0]));
}

/**
 * Items worth buying in this data, best first. The score joins adoption and result:
 * ln(adoption / MIN_ADOPTION) + effect / EFFECT_SCALE, up to MAX_EFFECT (idea from deadlock-build-sync, MIT).
 */
function rankItems(data: HeroData, style: StyleKey): { item: Item; entry: BuildItem; phase: Phase }[] {
  const average = tierRates(data);
  const scored = [];
  for (const stat of data.stats.values()) {
    const item = data.items.get(stat.itemId);
    const entry = withTarget(data, { itemId: stat.itemId });
    const share = popularity(data, stat.itemId);
    const wins = rate(stat);
    if (!item || !entry || wins === null || share < MIN_ADOPTION || !suitsStyle(data, style, item)) continue;
    const effect = powerOf(data, item.id)?.value ?? shrink(wins - (average.get(item.tier) ?? wins), stat.matches, K);
    const value = Math.log(share / MIN_ADOPTION) + effectWeight(effect);
    scored.push({ item, entry, phase: phaseOf(data, item), value, matches: stat.matches, id: item.id });
  }
  return scored.sort(byValue);
}

/** Splits the author's categories into the path and the situational items. */
function classify(items: HeroData["items"], build: PublishedBuild): { main: BuildItem[]; situational: BuildItem[] } {
  const main: BuildItem[] = [];
  const situational: BuildItem[] = [];
  const seen = new Set<number>();
  let sawLate = false;
  for (const category of build.categories) {
    // "e a r l y" and "#Citadel_HeroBuilds_EarlyGame" are both real category names.
    const name = category.name.replace(/\b(\w) (?=\w\b)/g, "$1");
    // Unnamed groups after the late game are the author's extras.
    const extra = category.optional || SITUATIONAL.test(name) || (!MAIN.test(name) && sawLate);
    if (LATE.test(name) && !extra) sawLate = true;
    for (const { itemId } of category.mods) {
      if (!items.has(itemId) || seen.has(itemId)) continue;
      seen.add(itemId);
      (extra ? situational : main).push({ itemId });
    }
  }
  return { main, situational };
}

const itemsOf = (data: Pick<HeroData, "items">, list: readonly BuildItem[]): Item[] =>
  list.flatMap(({ itemId }) => data.items.get(itemId) ?? []);

/** Minimum win rate for a secondary style or ability variant: drops with weak-meta heroes so they keep valid builds. */
export function styleWinFloor(data: Pick<HeroData, "heroTotal">): number {
  const heroRate = rate(data.heroTotal);
  return heroRate === null ? MIN_STYLE_WIN_RATE : Math.min(MIN_STYLE_WIN_RATE, heroRate - MAX_STYLE_WR_DROP);
}

/** First ability belonging to the hero that reaches 4 points (unlock + 3 upgrades) in an ability order. */
export function firstMaxedAbility(hero: Pick<Hero, "abilities">, order: readonly number[]): number | undefined {
  const own = new Set(hero.abilities);
  const counts = new Map<number, number>();
  for (const id of order) {
    if (own.size > 0 && !own.has(id)) continue;
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    if (count >= STEPS_PER_ABILITY) return id;
  }
  return undefined;
}

/**
 * The other ways to play the hero, the most played first, with the published builds that are a clear example of each
 * one: the common ones by result, and then the rest. A style is left out when all its builds together have too few
 * matches: then it is an experiment, and not a way that people play the hero.
 */
export function otherStyles<T extends WinCount & { buildId: number; published: PublishedBuild }>(
  data: HeroData,
  first: StyleKey,
  candidates: readonly T[],
): { key: StyleKey; candidates: T[] }[] {
  const groups = new Map<StyleKey, T[]>();
  const floor = styleWinFloor(data);
  for (const candidate of candidates) {
    const { main } = classify(data.items, candidate.published);
    const { key, isClear } = readStyle(itemsOf(data, main));
    if (main.length < MIN_CANDIDATE_ITEMS || !isClear || key === first) continue;
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  const played = (list: readonly T[]): number => list.reduce((sum, { matches }) => sum + matches, 0);
  return [...groups]
    .filter(([, list]) => played(list) >= MIN_STYLE_MATCHES)
    .sort(([, a], [, b]) => played(b) - played(a))
    .map(([key, list]) => {
      const good = list.filter(({ wins, matches }) => wins / matches >= floor);
      const common = commonBuilds(good);
      return {
        key,
        candidates: [...rankCandidates(common), ...rankCandidates(good.filter((c) => !common.includes(c)))],
      };
    });
}

/**
 * Alternative ability-focused builds within the same style (e.g. Grey Talon [4] Guided Owl alongside [1] Charged Shot).
 * Requires enough total matches and share of the style so minor 1-point swaps never split a single build.
 */
export function focusVariants<T extends WinCount & { buildId: number; published: PublishedBuild }>(
  data: HeroData,
  style: StyleKey,
  mainFocus: number | undefined,
  candidates: readonly T[],
): { focus: number; candidates: T[] }[] {
  if (mainFocus === undefined) return [];
  const floor = styleWinFloor(data);
  const groups = new Map<number, T[]>();
  let styleTotal = 0;
  for (const candidate of candidates) {
    const { main } = classify(data.items, candidate.published);
    const { key, isClear } = readStyle(itemsOf(data, main));
    if (main.length < MIN_CANDIDATE_ITEMS || !isClear || key !== style) continue;
    styleTotal += candidate.matches;
    const focus = firstMaxedAbility(data.hero, candidate.published.abilityOrder);
    if (focus === undefined || focus === mainFocus) continue;
    groups.set(focus, [...(groups.get(focus) ?? []), candidate]);
  }
  const played = (list: readonly T[]): number => list.reduce((sum, { matches }) => sum + matches, 0);
  return [...groups]
    .filter(([, list]) => {
      const total = played(list);
      return total >= MIN_FOCUS_MATCHES && total >= styleTotal * MIN_FOCUS_SHARE;
    })
    .sort(([, a], [, b]) => played(b) - played(a))
    .map(([focus, list]) => {
      const good = list.filter(({ wins, matches }) => wins / matches >= floor);
      const common = commonBuilds(good);
      return {
        focus,
        candidates: [...rankCandidates(common), ...rankCandidates(good.filter((c) => !common.includes(c)))],
      };
    });
}

/**
 * The published builds of one style that max one ability first, the best ones first, when enough matches are played
 * so.
 */
export function pickedVariant<T extends WinCount & { buildId: number; published: PublishedBuild }>(
  data: HeroData,
  style: StyleKey,
  focus: number,
  candidates: readonly T[],
): T[] {
  const list = candidates.filter(({ published }) => {
    const { main } = classify(data.items, published);
    const { key, isClear } = readStyle(itemsOf(data, main));
    const isFocus = firstMaxedAbility(data.hero, published.abilityOrder) === focus;
    return main.length >= MIN_CANDIDATE_ITEMS && isClear && key === style && isFocus;
  });
  if (list.reduce((sum, { matches }) => sum + matches, 0) < MIN_STYLE_MATCHES) return [];
  const floor = styleWinFloor(data);
  const good = list.filter(({ wins, matches }) => wins / matches >= floor);
  const common = commonBuilds(good);
  return [...rankCandidates(common), ...rankCandidates(good.filter((c) => !common.includes(c)))];
}

/**
 * Builds that join the one that a base starts from, most played first. They are clear examples of the same style, play
 * it in the same way, and their results are not clearly worse. What only one author likes loses weight, and what they
 * agree on stays.
 */
export function companions<T extends WinCount & { buildId: number; published: PublishedBuild }>(
  data: HeroData,
  style: StyleKey,
  lead: WinCount & { buildId: number; stats: ReadonlyMap<number, WinCount> },
  candidates: readonly T[],
): T[] {
  return candidates
    .filter((candidate) => {
      if (candidate.buildId === lead.buildId || candidate.matches < MIN_BUILD_MATCHES) return false;
      const { main } = classify(data.items, candidate.published);
      const { key, isClear } = readStyle(itemsOf(data, main));
      if (main.length < MIN_CANDIDATE_ITEMS || !isClear || key !== style || isWorse(candidate, lead)) return false;
      return likeness(candidate.published, lead, data.items) >= MIN_JOINED_LIKENESS;
    })
    .sort((a, b) => b.matches - a.matches || a.buildId - b.buildId)
    .slice(0, MAX_JOINED_BUILDS - 1);
}

/**
 * Items that can stand for a style that no published build covers, the most expensive first and then the most bought.
 * Players commit to them early, and enough of them do. An item that everybody buys says nothing about a style, and its
 * group shows that later.
 */
export function anchorsOf(data: Pick<HeroData, "items">, week: Purchases, style: StyleKey): number[] {
  return [...week.stats.values()]
    .flatMap(({ itemId, matches, buyTime }) => {
      const item = data.items.get(itemId);
      const enough = matches >= Math.max(MIN_ANCHOR_MATCHES, MIN_ANCHOR_SHARE * week.matches);
      if (!item || !enough || buyTime > MAX_ANCHOR_TIME_S || styleOf([item]).key !== style) return [];
      return [{ id: itemId, value: item.cost, matches }];
    })
    .sort(byValue)
    .slice(0, MAX_ANCHORS)
    .map(({ id }) => id);
}

/** Each item with what it takes of the souls of these players, from the share of them that buys it. */
const spentOn = (items: HeroData["items"], ids: Iterable<number>, shareOf: (itemId: number) => number): Item[] =>
  [...ids].flatMap((itemId) => {
    const item = items.get(itemId);
    return item ? { ...item, cost: item.cost * shareOf(itemId) } : [];
  });

/** Style of the players behind this data. */
const playedStyle = (data: HeroData): StyleKey =>
  styleOf(spentOn(data.items, data.stats.keys(), (itemId) => popularity(data, itemId))).key;

/** True when a group of players plays the style, and not only buys one item of it. */
export const playsStyle = (items: HeroData["items"], { matches, stats }: Purchases, style: StyleKey): boolean =>
  isAbout(
    style,
    spentOn(items, stats.keys(), (itemId) => (stats.get(itemId)?.matches ?? 0) / matches),
  );

/** True when the path can take one more item. A cheap item in the late game is only worth it as a component. */
function takes(data: HeroData, next: readonly BuildItem[]): boolean {
  if (!fits(data, next)) return false;
  const used = consumed(data.items, next);
  return arrange(data, next).late.every(
    ({ itemId }) => used.has(itemId) || (data.items.get(itemId)?.tier ?? 0) >= KEEP_TIER,
  );
}

/** True for the expensive items that the build is about. */
const isKey = (data: HeroData, itemId: number): boolean =>
  data.items.get(itemId)?.tier === KEY_TIER && popularity(data, itemId) >= KEY_SHARE;

/**
 * Chooses the items of the path. With enough mains on the published build, the items are the ones they buy:
 * the author's list has extras that nobody reaches. Staples enter first, then the key items, and then the others by popularity and
 * effect, while the souls of the moment and the slots allow. What is left out becomes situational. With "authored", the
 * list of the author decides alone, in its order.
 */
function choose(
  data: HeroData,
  main: readonly BuildItem[],
  style: StyleKey,
  authored: boolean,
): { list: BuildItem[]; left: BuildItem[] } {
  const bought =
    data.path && !authored
      ? [...data.path.stats.keys()].flatMap((itemId) => {
          const item = data.items.get(itemId);
          const entry = withTarget(data, { itemId });
          if (!item || !entry) return [];
          const usual = MIN_PATH_SHARE[phaseOf(data, item)];
          const needed = !belongs(style, item) && isProven(data, itemId) ? Math.min(usual, MIN_PROVEN_SHARE) : usual;
          return wantedShare(data, style, item) >= needed ? [entry] : [];
        })
      : main;
  const ranked = bought
    .flatMap((entry, index) => {
      const { itemId: id } = entry;
      const item = data.items.get(id);
      if (item && authored) return { entry, id, value: -index, matches: 0 };
      if (!item || !suitsStyle(data, style, item)) return [];
      const share = wantedShare(data, style, item);
      const value =
        Math.log(Math.max(share, MIN_ADOPTION / 10) / MIN_ADOPTION) + effectWeight(powerOf(data, id)?.value ?? 0);
      return {
        entry,
        id,
        value: share >= STAPLE_SHARE ? 100 + share : isKey(data, id) ? 50 + share : value,
        matches: data.stats.get(id)?.matches ?? 0,
      };
    })
    .sort(byValue);
  let list: BuildItem[] = [];
  const left: BuildItem[] = [];
  for (const { entry } of ranked) {
    const next = withItem(data, list, entry);
    if (takes(data, next)) list = next;
    else left.push(entry);
  }
  // The author's order breaks the ties between items without data.
  const place = new Map(main.map(({ itemId }, index) => [itemId, index]));
  const at = ({ itemId }: BuildItem): number => place.get(itemId) ?? main.length;
  list.sort((a, b) => at(a) - at(b));
  return { list, left };
}

/** True when neither the players of the hero nor those with this build buy the item. */
const isAbandoned = (data: HeroData, itemId: number): boolean =>
  mainShare(data, itemId) < MIN_ADOPTION && popularity(data, itemId) < MIN_REPLACEMENT_ADOPTION;

/** Swaps items that players abandoned, or that clearly lose to a similar item. */
function cleanUp(data: HeroData, start: readonly BuildItem[]): { list: BuildItem[]; cleanup: BaseBuild["cleanup"] } {
  let list = [...start];
  const cleanup: BaseBuild["cleanup"] = [];
  for (const { itemId } of start) {
    if (cleanup.length >= MAX_CLEANUP) break;
    const item = data.items.get(itemId);
    if (!item) continue;
    const inBuild = new Set(list.map((entry) => entry.itemId));
    const used = consumed(data.items, list);
    // A step towards an upgrade, or an upgrade already started, stays.
    if (used.has(item.id) || item.components.some((component) => inBuild.has(component))) continue;

    // What most mains buy stays: they know why, even when the numbers alone do not show it.
    const share = popularity(data, item.id);
    if (share >= STAPLE_SHARE || isKey(data, item.id)) continue;
    const abandoned = isAbandoned(data, item.id);
    const phase = phaseOf(data, item);
    const options = [];
    for (const other of data.stats.values()) {
      const candidate = data.items.get(other.itemId);
      const entry = withTarget(data, { itemId: other.itemId });
      if (!candidate || !entry || inBuild.has(candidate.id) || used.has(candidate.id)) continue;
      if (candidate.tier !== item.tier || candidate.slot !== item.slot || phaseOf(data, candidate) !== phase) continue;
      if (mainShare(data, candidate.id) < MIN_REPLACEMENT_ADOPTION) continue;
      // A rare item wins more because only the matches that call for it have it.
      const isCommon = popularity(data, candidate.id) >= share / 2;
      if (!abandoned && !(isCommon && clearlyWorse(data, item.id, candidate.id))) continue;
      const next = list.map((old) => (old.itemId === item.id ? entry : old));
      if (!fits(data, next)) continue;
      const value = powerOf(data, candidate.id)?.low ?? (wilson(other)?.low ?? 0) - 0.5;
      options.push({ value, matches: other.matches, id: candidate.id, next });
    }
    const best = options.sort(byValue)[0];
    if (!best) continue;
    list = best.next;
    cleanup.push({ outItemId: item.id, inItemId: best.id, reason: abandoned ? "abandoned" : "weaker" });
  }
  return { list, cleanup };
}

/** Completes each phase up to the target with the best items of the ranking that still fit. */
function fill(
  data: HeroData,
  start: readonly BuildItem[],
  target: Readonly<Record<Phase, number>>,
  style: StyleKey,
): BuildItem[] {
  let list = [...start];
  for (const { item, entry, phase } of rankItems(data, style)) {
    if (arrange(data, list)[phase].length >= target[phase]) continue;
    if (list.some(({ itemId }) => itemId === item.id) || consumed(data.items, list).has(item.id)) continue;
    const next = withItem(data, list, entry);
    if (takes(data, next)) list = next;
  }
  return list;
}

/** What to buy when the match outlasts the average: the best late items that the souls did not reach. */
function extend(data: HeroData, list: readonly BuildItem[], ranked: readonly BuildItem[]): BuildItem[] {
  let hyper: BuildItem[] = [];
  for (const entry of ranked) {
    const item = data.items.get(entry.itemId);
    if (!item || item.tier < KEEP_TIER || phaseOf(data, item) !== "late") continue;
    if (consumed(data.items, [...list, ...hyper]).has(item.id)) continue;
    if (list.some(({ itemId }) => itemId === item.id)) continue;
    const next = withItem(data, [...list, ...hyper], entry).slice(list.length);
    if (next.length <= MAX_HYPER && fits(data, list, next)) hyper = next;
  }
  return hyper;
}

/** Items that the match build never swaps: the most bought ones and the key item. */
function protectedItems(data: HeroData, final: readonly BuildItem[]): number[] {
  const ranked = final.map(({ itemId }) => ({
    id: itemId,
    value: popularity(data, itemId),
    matches: data.stats.get(itemId)?.matches ?? 0,
    tier: data.items.get(itemId)?.tier ?? 0,
  }));
  const most = ranked.toSorted(byValue).slice(0, CORE_ITEMS);
  const key = ranked.toSorted((a, b) => b.tier - a.tier || byValue(a, b))[0];
  return [...new Set([...most, ...(key ? [key] : [])].map(({ id }) => id))].sort((a, b) => a - b);
}

/**
 * Ability order of 16 steps: at each step, the one that most players took after the same steps. A list of an author is
 * not a timeline (many unlock everything first, which almost nobody plays), so it only fills what the tree does
 * not reach. What is still left unlocks everything, and then finishes what is more advanced.
 */
export function completeAbilityOrder(hero: Hero, author: readonly number[], tree: readonly AbilityNode[]): number[] {
  const order: number[] = [];
  const steps = new Map(hero.abilities.map((ability) => [ability, 0]));
  const add = (ability: number): boolean => {
    const done = steps.get(ability);
    if (done === undefined || done >= STEPS_PER_ABILITY) return false;
    steps.set(ability, done + 1);
    order.push(ability);
    return true;
  };
  const total = hero.abilities.length * STEPS_PER_ABILITY;
  while (order.length < total) {
    const next = tree
      .filter((node) => node.abilities.length === order.length + 1 && order.every((id, i) => node.abilities[i] === id))
      .map((node) => ({ id: node.abilities[order.length] ?? 0, matches: node.matches, value: node.matches }))
      .sort(byValue)
      .find(({ id }) => add(id));
    if (!next) break;
  }
  const seen = new Map<number, number>();
  for (const ability of author) {
    const count = (seen.get(ability) ?? 0) + 1;
    seen.set(ability, count);
    // The tree already took the first points of this ability.
    if (count > (steps.get(ability) ?? 0)) add(ability);
  }
  while (order.length < total) {
    const open = [...steps].filter(([, done]) => done < STEPS_PER_ABILITY);
    const choice = open.find(([, done]) => done === 0) ?? open.sort(([, a], [, b]) => b - a)[0];
    if (!choice || !add(choice[0])) break;
  }
  return order;
}

/** Builds the base from a published build, or only from item results when there is none. Null when it cannot. */
export function buildBase(
  given: HeroData,
  options: {
    published?: PublishedBuild;
    /** Other builds of the same style, already counted in the purchases. */
    also?: readonly PublishedBuild[];
    sample: Sample;
    mains?: Mains;
    tree?: readonly AbilityNode[];
    /** The item whose buyers are the players in the data, when there is no published build. */
    anchor?: number;
    /** The way to play that is wanted. Without one, it is the way of the players in the data. */
    style?: StyleKey;
    /** The list of the author decides the items, and the players only when each one is bought. */
    authored?: boolean;
    /** Explicit focus ability ID when separating two builds of the same style. */
    focus?: number;
  },
): BaseBuild | null {
  const { published, also = [] } = options;
  const isAuthored = options.authored === true;
  const authored = published ? classify(given.items, published) : { main: [], situational: [] };
  const data = isAuthored ? { ...given, ownTimes: pacedTimes(given, authored.main) } : given;
  const extra = [...authored.situational, ...also.flatMap((build) => classify(data.items, build).situational)];
  const [main, situational] = [authored.main, extra].map((list) =>
    list.flatMap((entry) => withTarget(data, entry) ?? []),
  ) as [BuildItem[], BuildItem[]];
  if (published && main.length < MIN_CANDIDATE_ITEMS) return null;

  const style = options.style ?? playedStyle(data);
  const { list: chosen, left } = choose(data, main, style, isAuthored);
  const { list: clean, cleanup } = published && !isAuthored ? cleanUp(data, chosen) : { list: chosen, cleanup: [] };
  const list = fill(data, clean, published ? MIN_PHASE_ITEMS : COMPUTED_PHASE_ITEMS, style);
  const ranked = rankItems(data, style);
  // The players of one build can agree on so few late items that none is left for a long match: ask all the mains.
  const usual = [...data.items.values()]
    .map((item) => ({ item, id: item.id, value: mainShare(data, item.id), matches: 0 }))
    .filter(({ item, value }) => value >= MIN_ADOPTION && suitsStyle(data, style, item))
    .sort(byValue)
    .flatMap(({ id }) => withTarget(data, { itemId: id }) ?? []);
  const popular = [...left, ...ranked.map(({ entry }) => entry), ...usual];
  // An opening that many players of a mage buy from the gun page is worth seeing next to the path.
  const aSide = [...data.items.values()]
    .filter((item) => isSideOpening(data, style, item))
    .map(({ id }) => ({ id, value: topShare(data, id), matches: 0 }))
    .sort(byValue)
    .flatMap(({ id }) => withTarget(data, { itemId: id }) ?? []);
  const path = arrange(data, list, extend(data, list, popular));
  if (PHASES.some((phase) => path[phase].length === 0)) return null;

  // What players buy comes first. The author's own extras follow, unless nobody buys them any more.
  const extras = situational.filter(({ itemId }) => {
    const item = data.items.get(itemId);
    return item && suitsStyle(data, style, item) && !isAbandoned(data, itemId);
  });
  // Where few people play a style, what everybody buys with the hero completes a long match.
  const common = [...data.items.values()]
    .filter((item) => suitsStyle(data, style, item) && adoption(data, item.id) > 0)
    .map(({ id }) => ({ id, value: adoption(data, id), matches: 0 }))
    .sort(byValue)
    .flatMap(({ id }) => withTarget(data, { itemId: id }) ?? []);
  const waiting = waitingItems(data, path, [...popular, ...common]);
  const isWaiting = ({ itemId }: BuildItem): boolean => waiting.some((entry) => entry.itemId === itemId);
  const strong = ranked.filter(({ item }) => item.tier >= KEEP_TIER).map(({ entry }) => entry);
  const [offered, bottom] = [
    [...aSide, ...popular],
    [...extras, ...strong],
  ].map((group) => group.filter((entry) => !isWaiting(entry))) as [BuildItem[], BuildItem[]];
  const aside = catalogue(data, path, offered, bottom);

  const withFacts = (entry: BuildItem): BuildItem => {
    const facts = factsOf(data, entry.itemId);
    return facts ? { ...entry, facts } : entry;
  };
  const withReason = (entry: BuildItem): BuildItem => {
    const against = strongestAgainst(data, entry.itemId, data.matchups?.keys() ?? [], MIN_LIFT);
    return against.length > 0 ? { ...withFacts(entry), against } : withFacts(entry);
  };
  return {
    heroId: data.hero.id,
    style: styleOf(itemsOf(data, usualItems(path))),
    ...(options.focus === undefined ? {} : { focus: options.focus }),
    source: published
      ? {
          kind: "published",
          buildId: published.buildId,
          name: published.name,
          isBlitz: /blitz\.gg/i.test(published.name),
          ...(also.length > 0 ? { also: also.map(({ buildId }) => buildId) } : {}),
        }
      : { kind: "computed", ...(options.anchor === undefined ? {} : { anchor: options.anchor }) },
    path: mapGroups(path, withFacts),
    ...(waiting.length > 0 ? { waiting: waiting.map(withFacts) } : {}),
    options: mapGroups(aside.options, withReason),
    situational: aside.situational.map(withReason),
    abilityOrder: withoutWaiting(
      completeAbilityOrder(data.hero, published?.abilityOrder ?? [], options.tree ?? []),
      data.hero.levels ?? [],
    ),
    core: protectedItems(data, finalItems(data, path)),
    ...sellOrder(data, path),
    sample: options.sample,
    ...(options.mains ? { mains: options.mains } : {}),
    cleanup,
    missing: data.missing ?? [],
  };
}
