/**
 * Purchase path: one order that the game's Quick Buy queue can follow from the first item to the last.
 * Both builds go through here after any change to their items.
 */
import {
  EARLY_END_S,
  BUDGET_SLACK_S,
  CORE_SELL_RATE,
  CORE_SHARE,
  FINAL_SLOTS,
  KEEP_TIER,
  LANE_SLOTS,
  LATE_EXTRA_S,
  LATE_LEAD_S,
  MAX_ACTIVE,
  MAX_OPTIONS,
  MAX_REPLACED,
  MIN_HYPER,
  MAX_SELL_ITEMS,
  MAX_SITUATIONAL,
  MIN_KEPT_SHARE,
  MIN_PATH_SHARE,
  MIN_SALES_MATCHES,
  SELL_REFUND,
  SIMILAR_BUY_TIME_S,
  STAPLE_SHARE,
} from "./config.ts";
import {
  buyTime,
  type HeroData,
  momentOf,
  phaseAt,
  phaseOf,
  popularity,
  soulsAt,
  timeOf,
  topShare,
} from "./heroData.ts";
import type { BuildContent, BuildItem, Item, Phase, Step, Trade } from "./types.ts";
import { PHASES, STEPS } from "./types.ts";

export type Path = Record<Step, BuildItem[]>;

/** The extra slots come from objectives, and half of the players hold nine items or fewer at the end of the mid game. */
const SLOTS: Record<Step, number> = { early: LANE_SLOTS, mid: LANE_SLOTS, late: FINAL_SLOTS, hyper: FINAL_SLOTS };

/** Every item consumed on the way to an upgrade, through all levels. */
export function componentsOf(items: ReadonlyMap<number, Item>, itemId: number): Set<number> {
  const found = new Set<number>();
  const visit = (id: number): void => {
    for (const component of items.get(id)?.components ?? []) {
      if (found.has(component)) continue;
      found.add(component);
      visit(component);
    }
  };
  visit(itemId);
  return found;
}

/** Items that some item of the list consumes. */
export function consumed(items: ReadonlyMap<number, Item>, list: readonly BuildItem[]): Set<number> {
  const all = new Set<number>();
  for (const { itemId } of list) for (const component of componentsOf(items, itemId)) all.add(component);
  return all;
}

/** Changes every item, group by group. */
export const mapGroups = <K extends string>(
  groups: Readonly<Record<K, readonly BuildItem[]>>,
  change: (entry: BuildItem) => BuildItem,
): Record<K, BuildItem[]> =>
  Object.fromEntries(
    Object.entries<readonly BuildItem[]>(groups).map(([name, entries]) => [name, entries.map(change)]),
  ) as Record<K, BuildItem[]>;

export const allItems = (path: Path): BuildItem[] => STEPS.flatMap((step) => path[step]);

/** Items of the path that an average match pays for. */
export const usualItems = (path: Path): BuildItem[] => PHASES.flatMap((phase) => path[phase]);

/** Souls to pay for an item, and what is left in the slots after it consumes its components. */
function buy({ items }: HeroData, owned: readonly number[], itemId: number): { price: number; owned: number[] } {
  const parts = componentsOf(items, itemId);
  const costOf = (id: number): number => items.get(id)?.cost ?? 0;
  const paid = owned.filter((id) => parts.has(id)).reduce((sum, id) => sum + costOf(id), 0);
  return { price: costOf(itemId) - paid, owned: [...owned.filter((id) => !parts.has(id)), itemId] };
}

/** When each item of a list can be paid for, one after the other. */
export function pacedTimes(data: HeroData, list: readonly BuildItem[]): Map<number, number> {
  const times = new Map<number, number>();
  let [owned, spent]: [number[], number] = [[], 0];
  for (const { itemId } of list) {
    const next = buy(data, owned, itemId);
    [owned, spent] = [next.owned, spent + next.price];
    const time = timeOf(data, spent);
    if (time !== null) times.set(itemId, time);
  }
  return times;
}

/** The first items of a list that so many souls paid for, the one being saved for included. */
export function paidFor(data: HeroData, list: readonly BuildItem[], souls: number): Set<number> {
  const paid = new Set<number>();
  let [owned, spent]: [number[], number] = [[], 0];
  for (const { itemId } of list) {
    if (spent >= souls) break;
    const next = buy(data, owned, itemId);
    [owned, spent] = [next.owned, spent + next.price];
    paid.add(itemId);
  }
  return paid;
}

/** Items that everybody buys, with what they are made of. An answer never goes ahead of them. */
function staplesOf(data: HeroData, ids: readonly number[]): Set<number> {
  const staples = ids.filter((id) => popularity(data, id) >= STAPLE_SHARE);
  return new Set(staples.flatMap((id) => [id, ...componentsOf(data.items, id)]));
}

/**
 * An answer to the enemy team only helps while the match is still open, so in the lane and the mid game it goes right
 * after the last item that everybody buys before it, ahead of the ones that few people miss. It moves only as far as
 * two purchase times can be compared.
 */
function advance(data: HeroData, moments: Map<number, number>): void {
  const needed = staplesOf(data, [...moments.keys()]);
  const answers = [...(data.keep ?? [])].filter((id) => moments.has(id) && !needed.has(id));
  for (const [index, id] of answers.entries()) {
    const own = moments.get(id) ?? 0;
    const phase = phaseAt(own);
    if (phase === "late") continue;
    const before = [...moments].filter(([other, at]) => needed.has(other) && phaseAt(at) === phase && at <= own);
    const start = Math.max(phase === "early" ? 0 : EARLY_END_S, own - SIMILAR_BUY_TIME_S);
    // The strongest answer comes first among the ones that land on the same place.
    moments.set(id, Math.min(own, Math.max(start, ...before.map(([, at]) => at)) + (index + 1) / 100));
  }
}

/**
 * The order of the late game is open, so the answers go between the items of the base: one item that makes the hero
 * stronger, one answer, and so on. The hero never stops growing to defend, and never waits for the end to defend.
 */
function interleave(data: HeroData, late: readonly BuildItem[]): BuildItem[] {
  const needed = staplesOf(
    data,
    late.map(({ itemId }) => itemId),
  );
  // One that turns into another item of the phase keeps its place in front of it.
  const used = consumed(data.items, late);
  const answers = late.filter(({ itemId }) => data.keep?.has(itemId) && !needed.has(itemId) && !used.has(itemId));
  const others = late.filter((entry) => !answers.includes(entry));
  const parts = consumed(data.items, answers);
  const shared = consumed(data.items, others);
  // A component goes with its upgrade. One that a base item also needs keeps its place, unless an answer comes sooner.
  const base = others.filter(({ itemId }) => !parts.has(itemId) || shared.has(itemId));
  const step = Math.min(1, base.length / answers.length);
  const mixed: BuildItem[] = [];
  const add = (entries: readonly BuildItem[]): void => {
    mixed.push(...entries.filter((entry) => !mixed.includes(entry)));
  };
  let count = 0;
  for (const [index, answer] of answers.entries()) {
    const due = Math.ceil((index + 1) * step) - count;
    // A component that already came with an answer is not one more item of the base.
    add(base.filter((entry) => !mixed.includes(entry)).slice(0, due));
    count += due;
    const own = componentsOf(data.items, answer.itemId);
    add([...late.filter(({ itemId }) => own.has(itemId)), answer]);
  }
  add(base);
  return mixed;
}

/**
 * Puts the items in purchase order, each with its moment. Ties keep the order of the list. A component that few
 * people buy comes right before its upgrade, because alone it would take the place of a better item. With
 * "together", all of them do, for when there are souls for both. With a "lead", what most players buy comes sooner.
 */
function inOrder(
  data: HeroData,
  list: readonly BuildItem[],
  { together = false, lead = 0 } = {},
): { entry: BuildItem; moment: number }[] {
  const moments = new Map<number, number>();
  let last = 0;
  for (const { itemId } of list) {
    // An item without data stays next to the one the author put before it.
    last = momentOf(data, itemId) ?? last;
    moments.set(itemId, last);
  }
  for (const itemId of consumed(data.items, list)) {
    // The author of a picked build says when to start an upgrade.
    const isRare = !data.ownTimes?.has(itemId) && popularity(data, itemId) < MIN_PATH_SHARE.mid;
    if (moments.has(itemId) && (together || isRare)) moments.set(itemId, Infinity);
  }
  // A component always comes before its upgrade, and before the first one when two upgrades share it. Each round settles one level, and no chain has more than three.
  const settle = (): void => {
    for (let level = 0; level < 4; level++) {
      for (const [itemId, moment] of moments) {
        for (const component of data.items.get(itemId)?.components ?? []) {
          const own = moments.get(component);
          if (component === itemId || own === undefined || own < moment) continue;
          moments.set(component, moment - 0.001);
        }
      }
    }
  };
  settle();
  if (data.keep) {
    advance(data, moments);
    settle();
  }
  if (lead > 0) {
    for (const [itemId, moment] of moments) moments.set(itemId, moment - lead * popularity(data, itemId));
    settle();
  }
  return list.map((entry) => ({ entry, moment: moments.get(entry.itemId) ?? 0 })).sort((a, b) => a.moment - b.moment);
}

/** When an item is paid for. An answer comes up to this much ahead of its usual time, with the souls of that moment. */
const paidAt = (data: HeroData, itemId: number): number =>
  Math.max(0, (buyTime(data, itemId) ?? 0) - (data.keep?.has(itemId) ? SIMILAR_BUY_TIME_S : 0));

/** Items of the mid game that the souls of the moment do not pay for. The least bought ones wait for the late game. */
function waiting(data: HeroData, ordered: readonly { entry: BuildItem; moment: number }[]): Set<number> {
  const waits = new Set<number>();
  const list = ordered.map(({ entry }) => entry.itemId);
  const upgradesOf = (id: number): number[] => list.filter((other) => componentsOf(data.items, other).has(id));
  // A component is worth as much as the best item that it becomes.
  const worthOf = (id: number): number =>
    Math.max(...[id, ...upgradesOf(id)].map((own) => (data.keep?.has(own) ? 2 : popularity(data, own))));
  for (;;) {
    let [owned, spent, clock]: [number[], number, number] = [[], 0, 0];
    const mid: number[] = [];
    let isShort = false;
    for (const { entry, moment } of ordered) {
      const phase = data.placed?.get(entry.itemId) ?? phaseAt(moment);
      if (phase === "late" || waits.has(entry.itemId)) continue;
      const next = buy(data, owned, entry.itemId);
      [owned, spent] = [next.owned, spent + next.price];
      clock = Math.max(clock, paidAt(data, entry.itemId));
      if (phase === "early") continue;
      mid.push(entry.itemId);
      const souls = soulsAt(data, clock + BUDGET_SLACK_S);
      isShort = souls !== null && spent > souls;
      if (isShort) break;
    }
    // A cheap item is of no use in the late game, so an expensive one that not everybody buys waits before it.
    const canWait = (id: number): boolean => (data.items.get(id)?.tier ?? 0) >= KEEP_TIER && worthOf(id) < STAPLE_SHARE;
    const least = mid.sort((a, b) => Number(canWait(b)) - Number(canWait(a)) || worthOf(a) - worthOf(b) || b - a)[0];
    if (!isShort || least === undefined) return waits;
    for (const id of [least, ...upgradesOf(least)]) waits.add(id);
  }
}

/**
 * The order of Hyper Late: the answers to the enemy team first. The slots are full by then, so an upgrade is bought
 * whole: a component alone would take the place of a better item.
 */
function longMatch(data: HeroData, hyper: readonly BuildItem[]): BuildItem[] {
  const parts = consumed(data.items, hyper);
  const isFirst = ({ itemId }: BuildItem): boolean => data.keep?.has(itemId) === true;
  const ordered = inOrder(data, hyper, { together: true })
    .map(({ entry }) => entry)
    .filter((entry) => isFirst(entry) || !parts.has(entry.itemId));
  return [...ordered.filter(isFirst), ...ordered.filter((entry) => !isFirst(entry))];
}

/** Orders the path and cuts it into phases. The items for a long match always come last. */
export function arrange(data: HeroData, list: readonly BuildItem[], hyper: readonly BuildItem[] = []): Path {
  const path: Path = { early: [], mid: [], late: [], hyper: longMatch(data, hyper) };
  const ordered = inOrder(data, list);
  const waits = waiting(data, ordered);
  const phases = new Map<number, number>();
  for (const { entry, moment } of ordered) {
    const { itemId } = entry;
    const own = waits.has(itemId) ? "late" : (data.placed?.get(itemId) ?? phaseAt(moment));
    // Never before what it is made of.
    const parts = [...componentsOf(data.items, itemId)].map((id) => phases.get(id) ?? 0);
    const index = Math.max(PHASES.indexOf(own), ...parts);
    phases.set(itemId, index);
    path[PHASES[index] ?? "late"].push(entry);
  }
  const late = inOrder(data, path.late, { lead: LATE_LEAD_S }).map(({ entry }) => entry);
  return { ...path, late: data.keep?.size ? interleave(data, late) : late };
}

/** Sales and purchases of each item, without the matches where it became an upgrade: the API counts those as sold too. */
function salesIn(items: HeroData["items"], stats: HeroData["stats"]): Map<number, { sold: number; matches: number }> {
  const upgrades = new Map<number, number>();
  for (const { id, components } of items.values()) {
    const matches = stats.get(id)?.matches ?? 0;
    for (const component of components) upgrades.set(component, (upgrades.get(component) ?? 0) + matches);
  }
  const sales = new Map<number, { sold: number; matches: number }>();
  for (const { itemId, matches, sold } of stats.values()) {
    const upgraded = upgrades.get(itemId) ?? 0;
    const own = matches - upgraded;
    if (sold === undefined || !items.has(itemId) || own <= 0 || own < matches * MIN_KEPT_SHARE) continue;
    sales.set(itemId, { sold: Math.max(0, sold - upgraded), matches: own });
  }
  return sales;
}

/**
 * How often players sell each item, among the ones who did not turn it into an upgrade. An item that nearly always
 * becomes an upgrade says nothing by itself, and gets the rate of its tier. The
 * players of the build count more with each purchase, and from MIN_SALES_MATCHES on they decide alone: what is a cheap start in one style is the heart of another. Every walk asks for them, so they are kept.
 */
const knownRates = new WeakMap<HeroData, (itemId: number) => number>();
function sellRates(data: HeroData): (itemId: number) => number {
  const known = knownRates.get(data);
  if (known) return known;
  const everybody = salesIn(data.items, data.stats);
  const own = data.path ? salesIn(data.items, data.path.stats) : null;
  const tiers = new Map<number, { sold: number; matches: number }>();
  for (const [itemId, { sold, matches }] of everybody) {
    const tier = data.items.get(itemId)?.tier ?? 0;
    const total = tiers.get(tier) ?? { sold: 0, matches: 0 };
    tiers.set(tier, { sold: total.sold + sold, matches: total.matches + matches });
  }
  const rateOf = (itemId: number): number => {
    const base = everybody.get(itemId) ?? tiers.get(data.items.get(itemId)?.tier ?? 0);
    const row = own?.get(itemId);
    if (!row) return base ? base.sold / base.matches : 0;
    const rate = row.sold / row.matches;
    const prior = base ? base.sold / base.matches : rate;
    const weight = Math.min(1, row.matches / MIN_SALES_MATCHES);
    return weight * rate + (1 - weight) * prior;
  };
  knownRates.set(data, rateOf);
  return rateOf;
}

/** What many of these players buy and nobody sells is part of how the hero is played. A tier 3 that nobody sells stays, however few buy it. */
function coreOf(data: HeroData, list: readonly BuildItem[]): Set<number> {
  const rateOf = sellRates(data);
  const hasSales = [...data.stats.values()].some(({ sold }) => sold !== undefined);
  const core = list.filter(({ itemId }) => {
    const isCheap = (data.items.get(itemId)?.tier ?? 0) < KEEP_TIER;
    if (isCheap && topShare(data, itemId) < CORE_SHARE) return false;
    return hasSales ? rateOf(itemId) < CORE_SELL_RATE : !isCheap;
  });
  return new Set(core.map(({ itemId }) => itemId));
}

/** Items that give their place to a better one, first to sell first: the ones that players really sell most. The answers to an enemy team go last. */
function sellable(data: HeroData, list: readonly BuildItem[], used: ReadonlySet<number>): BuildItem[] {
  const rateOf = sellRates(data);
  const isAnswer = ({ itemId }: BuildItem): boolean => data.keep?.has(itemId) === true;
  return list
    .flatMap((entry, index) => {
      const tier = data.items.get(entry.itemId)?.tier ?? 0;
      return used.has(entry.itemId) ? [] : [{ entry, index, tier, rate: rateOf(entry.itemId) }];
    })
    .sort((a, b) => b.rate - a.rate || a.tier - b.tier || a.index - b.index)
    .map(({ entry }) => entry)
    .sort((a, b) => Number(isAnswer(a)) - Number(isAnswer(b)));
}

/** The cheap items, which leave as soon as the slots are full. */
function cheapOnes(data: HeroData, path: Path): number[] {
  const list = allItems(path);
  const cheap = list.filter(({ itemId }) => (data.items.get(itemId)?.tier ?? 0) < KEEP_TIER);
  return sellable(data, cheap, consumed(data.items, list)).map(({ itemId }) => itemId);
}

/** From the late game on, a tier 3 of an earlier phase may give its place to a tier 4, in the same order as the cheap items. */
function replaceable(data: HeroData, path: Path): number[] {
  const tierOf = ({ itemId }: BuildItem): number => data.items.get(itemId)?.tier ?? 0;
  const older = [...path.early, ...path.mid].filter((entry) => tierOf(entry) === KEEP_TIER);
  const cheap = allItems(path).filter((entry) => tierOf(entry) < KEEP_TIER);
  return sellable(data, [...older, ...cheap], consumed(data.items, allItems(path))).map(({ itemId }) => itemId);
}

export interface Walk {
  /** False when the queue would stop: nothing left to sell, or not enough souls for this order. */
  works: boolean;
  /** Sales that the queue needs to go on, in order. */
  trades: Trade[];
}

/** Buys the whole path in order: upgrades consume components, and full slots need something to sell. */
export function walk(data: HeroData, path: Path): Walk {
  const { items } = data;
  const cheap = cheapOnes(data, path);
  const better = replaceable(data, path);
  const core = coreOf(data, allItems(path));
  const isAnswer = (id: number): boolean => data.keep?.has(id) === true;
  // What was bought in the same phase is the last thing to sell in it, and an answer to the enemies never leaves so soon.
  const olderFirst = (step: Step, list: readonly number[]): number[] => {
    const isNew = (id: number): boolean => path[step].some((entry) => entry.itemId === id);
    const place = (id: number): number => (isAnswer(id) ? 2 : isNew(id) ? 1 : 0);
    return list.filter((id) => !(isAnswer(id) && isNew(id))).sort((a, b) => place(a) - place(b));
  };
  const tierOf = (id: number): number => items.get(id)?.tier ?? 0;
  const candidatesFor = (step: Step, itemId: number): number[] => {
    if (step === "early") return [];
    const isLong = step !== "mid" && tierOf(itemId) > KEEP_TIER;
    const replaced = trades.filter(({ out }) => tierOf(out) === KEEP_TIER).length;
    return olderFirst(step, isLong && replaced < MAX_REPLACED ? better : cheap);
  };
  const isActive = (id: number): boolean => items.get(id)?.active === true;
  const trades: Trade[] = [];
  let owned: number[] = [];
  let spent = 0;
  let clock = 0;
  for (const step of STEPS) {
    for (const { itemId } of path[step]) {
      const next = buy(data, owned, itemId);
      owned = next.owned;
      spent += next.price;
      clock = Math.max(clock, paidAt(data, itemId));

      for (;;) {
        const active = owned.filter(isActive);
        const pool = active.length > MAX_ACTIVE ? active : owned.length > SLOTS[step] ? owned : [];
        if (pool.length === 0) break;
        // Selling returns half of the price, so nothing is sold in the lane phase.
        const able = candidatesFor(step, itemId).filter((id) => id !== itemId && pool.includes(id));
        // After all the others, a cheap core item leaves too, but only for one that more of these players buy.
        const isBetter = (id: number): boolean => tierOf(id) < KEEP_TIER && topShare(data, itemId) > topShare(data, id);
        const out = able.find((id) => !core.has(id)) ?? able.find(isBetter);
        if (out === undefined) return { works: false, trades };
        trades.push({ out, in: itemId });
        spent = Math.max(0, spent - Math.floor((items.get(out)?.cost ?? 0) * SELL_REFUND));
        owned = owned.filter((id) => id !== out);
      }

      // Late items only have to fit in a long match: which one comes first depends on the match.
      const end = data.matchLength === undefined ? null : data.matchLength + LATE_EXTRA_S;
      const moment = step === "late" ? end : step === "hyper" ? null : clock + BUDGET_SLACK_S;
      const souls = moment === null ? null : soulsAt(data, moment);
      if (souls !== null && spent > souls) return { works: false, trades };
    }
  }
  return { works: true, trades };
}

/** True when the queue never stops. */
export const fits = (data: HeroData, list: readonly BuildItem[], hyper: readonly BuildItem[] = []): boolean =>
  walk(data, arrange(data, list, hyper)).works;

/**
 * What to sell when the slots are full, first to last. After the sales the path needs, the list goes on
 * for a player whose extra slots are still locked.
 */
export function sellOrder(data: HeroData, path: Path): { sell: number[]; trades: Trade[] } {
  const list = allItems(path);
  const { trades } = walk(data, path);
  const sold = trades.map(({ out }) => out);
  const core = coreOf(data, list);
  const rest = cheapOnes(data, path).filter((id) => !sold.includes(id) && !core.has(id));
  const kept = list.length - list.filter(({ itemId }) => consumed(data.items, list).has(itemId)).length;
  const count = Math.max(sold.length, Math.min(kept - LANE_SLOTS, MAX_SELL_ITEMS));
  return { sell: [...sold, ...rest].slice(0, Math.max(0, count)), trades };
}

/** Items that stay to the end: not sold and not consumed. */
export function finalItems(data: HeroData, path: Path): BuildItem[] {
  const list = allItems(path);
  const gone = new Set([...consumed(data.items, list), ...walk(data, path).trades.map(({ out }) => out)]);
  return list.filter(({ itemId }) => !gone.has(itemId));
}

/** Hyper Late as the player sees it. The queue ends with the items that wait for a slot. */
export const hyperItems = ({ path, waiting = [] }: Pick<BuildContent, "path" | "waiting">): BuildItem[] => [
  ...path.hyper,
  ...waiting,
];

/** The best expensive items for a long match that found no slot, up to MIN_HYPER items in Hyper Late besides the answers to an enemy team. */
export function waitingItems(data: HeroData, path: Path, ranked: readonly BuildItem[]): BuildItem[] {
  const waiting: BuildItem[] = [];
  const own = path.hyper.filter(({ itemId }) => !data.keep?.has(itemId)).length;
  for (const entry of ranked) {
    if (own + waiting.length >= MIN_HYPER) break;
    const item = data.items.get(entry.itemId);
    if (!item || item.tier <= KEEP_TIER) continue;
    const list = [...allItems(path), ...waiting];
    if (list.some(({ itemId }) => itemId === item.id) || consumed(data.items, list).has(item.id)) continue;
    waiting.push(entry);
  }
  return waiting;
}

/**
 * Splits the items that stay out of the path: the first ones of each phase go next to it, and the rest goes to
 * the list at the bottom. "bottom" only feeds that list, before what is left over.
 */
export function catalogue(
  data: HeroData,
  path: Path,
  ranked: readonly BuildItem[],
  bottom: readonly BuildItem[] = [],
): Pick<BuildContent, "options" | "situational"> {
  const list = allItems(path);
  const taken = new Set([...list.map(({ itemId }) => itemId), ...consumed(data.items, list)]);
  const options: Record<Phase, BuildItem[]> = { early: [], mid: [], late: [] };
  const situational: BuildItem[] = [];
  const add = (group: BuildItem[], limit: number, entry: BuildItem): void => {
    if (group.length >= limit || taken.has(entry.itemId)) return;
    taken.add(entry.itemId);
    group.push(entry);
  };
  for (const entry of ranked) {
    const item = data.items.get(entry.itemId);
    if (item) add(options[phaseOf(data, item)], MAX_OPTIONS, entry);
  }
  for (const entry of [...bottom, ...ranked]) add(situational, MAX_SITUATIONAL, entry);
  return { options, situational };
}

/** Gives an imbue item its target ability. Null when no target is known: it would enter half configured. */
export function withTarget(data: HeroData, entry: BuildItem): BuildItem | null {
  if (!data.items.get(entry.itemId)?.imbue || entry.imbueAbilityId !== undefined) return entry;
  const imbueAbilityId = data.imbues?.get(entry.itemId);
  return imbueAbilityId === undefined ? null : { ...entry, imbueAbilityId };
}

/**
 * Adds an item and the components it is missing. The upgrade costs what is left after its component, so
 * buying the component first costs the same and gives part of the effect earlier.
 */
export function withItem(data: HeroData, list: readonly BuildItem[], entry: BuildItem): BuildItem[] {
  if (list.some(({ itemId }) => itemId === entry.itemId)) return [...list];
  const parts = [...componentsOf(data.items, entry.itemId)].flatMap((itemId) => {
    if (!data.items.has(itemId) || list.some((other) => other.itemId === itemId)) return [];
    return withTarget(data, { itemId }) ?? [];
  });
  return [...list, ...parts.reverse(), entry];
}
