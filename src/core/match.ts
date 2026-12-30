/**
 * Match build: the base adjusted to the enemies. The signal is what players of this hero buy more often
 * against each enemy, because the effect on the win rate is smaller than its noise (docs/CALCULATION.md).
 */
import {
  KEEP_TIER,
  LANE_WEIGHT,
  MAX_HYPER,
  MAX_HYPER_ANSWERS,
  MAX_OPTIONS,
  MAX_SWAPS,
  MIN_ADOPTION,
  MIN_DEFENSE_ADOPTION,
  MIN_LANE_REASON,
  MIN_LIFT,
  NON_LANE_EARLY_WEIGHT,
  PICKED_BUILDS,
  STAPLE_SHARE,
  STRONG_LIFT,
} from "./config.ts";
import {
  adoption,
  clearlyWorse,
  factsOf,
  type HeroData,
  liftAgainst,
  mainShare,
  phaseOf,
  popularity,
  suitsStyle,
  teamLift,
  tierDrift,
} from "./heroData.ts";
import {
  waitingItems,
  allItems,
  arrange,
  catalogue,
  componentsOf,
  consumed,
  fits,
  mapGroups,
  pacedTimes,
  sellOrder,
  usualItems,
  withItem,
  withTarget,
} from "./path.ts";
import type {
  BaseBuild,
  BuildItem,
  EnemyLift,
  Item,
  MatchBuild,
  Phase,
  Roster,
  StyleKey,
  Swap,
  TeamLift,
} from "./types.ts";
import { PHASES } from "./types.ts";

export interface MatchInput {
  matchId: string;
  roster: Roster;
  partial: boolean;
  base: BaseBuild;
  /** Needs the matchups against the enemies of the roster. */
  data: HeroData;
}

/** How an answer enters: for a wrong defense, into free room, for a weaker item, or before a late item. */
enum Way {
  Correction,
  Room,
  Swap,
  Delay,
}

interface Option {
  swap: Swap;
  next: BuildItem[];
  hyper: BuildItem[];
  /** Score of the item that enters, and how often the other one is bought. */
  own: number;
  leaving: number;
  way: Way;
}

/** The strongest answer first, then the way in that costs least, then the least bought item, then the IDs. */
function compare(a: Option, b: Option): number {
  return (
    b.own - a.own ||
    a.swap.inItemId - b.swap.inItemId ||
    a.way - b.way ||
    a.leaving - b.leaving ||
    (a.swap.outItemId ?? 0) - (b.swap.outItemId ?? 0)
  );
}

/** A defense answers the team and not the hero, so what counts is that some players of the hero do buy it. */
export const isAnswer = (data: HeroData, style: StyleKey, item: Item): boolean =>
  item.counter &&
  (item.slot === "vitality"
    ? Math.max(mainShare(data, item.id), adoption(data, item.id)) >= MIN_DEFENSE_ADOPTION
    : mainShare(data, item.id) >= MIN_ADOPTION && suitsStyle(data, style, item));

/** The enemies who make players buy an item more often, each one alone. */
export const callsFor = (data: HeroData, itemId: number, enemies: readonly number[]): EnemyLift[] =>
  enemies.flatMap((heroId): EnemyLift[] => {
    const lift = liftAgainst(data, itemId, heroId);
    const ratio = Math.exp(lift?.value ?? 0);
    if (!lift || ratio < MIN_LANE_REASON) return [];
    const { matches, everyone } = lift;
    return [{ heroId, ratio, matches, ...(everyone ? { everyone } : {}) }];
  });

export function buildMatch(input: MatchInput): MatchBuild {
  const { base, matchId, partial } = input;
  const answers = new Set<number>();
  const placed = new Map(PHASES.flatMap((phase) => base.path[phase].map(({ itemId }) => [itemId, phase] as const)));
  // A picked build keeps the times of its own players here too.
  const isPicked = PICKED_BUILDS.some(
    ({ heroId, buildId }) => heroId === base.heroId && buildId === base.source.buildId,
  );
  const data: HeroData = {
    ...input.data,
    keep: answers,
    placed,
    ...(isPicked ? { ownTimes: pacedTimes(input.data, usualItems(base.path)) } : {}),
  };
  // Sorted, so that the order in which the enemies were read never changes the build.
  const enemies = [...new Set(input.roster.enemies)].sort((a, b) => a - b);
  const laneEnemies = enemies.filter((id) => input.roster.laneEnemies.includes(id));
  let list = usualItems(base.path);
  let { hyper } = base.path;
  let aside = [...(base.waiting ?? []), ...PHASES.flatMap((phase) => base.options[phase]), ...base.situational];
  const swaps: Swap[] = [];

  const drifts = new Map(enemies.map((enemy) => [enemy, tierDrift(data, enemy)]));
  /**
   * Sum over the enemies: a real answer to one or two heroes must not be diluted by the other four. What the whole tier
   * does against an enemy comes off, because it is no reason to pick this item of it.
   */
  const score = (itemId: number, phase: Phase): number => {
    const tier = data.items.get(itemId)?.tier ?? 0;
    // The lane only matters while the players are in it.
    const isLane = phase === "early" && laneEnemies.length > 0;
    return enemies.reduce((sum, enemy) => {
      const lift = liftAgainst(data, itemId, enemy);
      if (!lift) return sum;
      const net = lift.value - (drifts.get(enemy)?.get(tier) ?? 0);
      if (!isLane) return sum + net;
      return sum + (laneEnemies.includes(enemy) ? LANE_WEIGHT * net : Math.max(0, NON_LANE_EARLY_WEIGHT * net));
    }, 0);
  };
  /** Why an item answers this team: the enemies of the lane, when the team as a whole does not call for it. */
  const reasonFor = (itemId: number): TeamLift | null => {
    const team = teamLift(data, itemId, enemies);
    const item = data.items.get(itemId);
    if (!item || phaseOf(data, item) !== "early") return team;
    if (!team || Math.log(team.ratio) >= MIN_LIFT) return team;
    const lane = callsFor(data, itemId, laneEnemies);
    // Only when the lane says more than the whole team.
    return lane.reduce((product, { ratio }) => product * ratio, 1) > Math.max(1, team.ratio) ? { ...team, lane } : team;
  };
  /**
   * Share of the matches against this whole team in which the item would be bought, without what the whole tier does.
   * The lane never counts here.
   */
  const expected = (itemId: number): number => {
    const tier = data.items.get(itemId)?.tier ?? 0;
    return (
      popularity(data, itemId) *
      Math.exp(
        enemies.reduce((sum, enemy) => {
          const lift = liftAgainst(data, itemId, enemy);
          return lift ? sum + lift.value - (drifts.get(enemy)?.get(tier) ?? 0) : sum;
        }, 0),
      )
    );
  };

  /** Cuts Hyper Late to its size: the last items leave, each with the components that only it uses. */
  const shorten = (long: readonly BuildItem[], size = MAX_HYPER): BuildItem[] => {
    let kept = [...long];
    while (kept.length > size) {
      const last = kept.findLast(({ itemId }) => !answers.has(itemId)) ?? kept.at(-1);
      kept = kept.filter((entry) => entry !== last);
      const [parts, needed] = [componentsOf(data.items, last?.itemId ?? 0), consumed(data.items, kept)];
      kept = kept.filter(({ itemId }) => !parts.has(itemId) || needed.has(itemId));
    }
    return kept;
  };

  /** Items that could enter: optional ones, and others that players of this hero buy. */
  const entering = (): { item: Item; entry: BuildItem }[] => {
    const offered = [...hyper, ...aside];
    const known = new Set(offered.map(({ itemId }) => itemId));
    const others = [...data.stats.keys()].filter((id) => !known.has(id)).map((itemId): BuildItem => ({ itemId }));
    return [...offered, ...others].flatMap((candidate) => {
      const item = data.items.get(candidate.itemId);
      const entry = withTarget(data, candidate);
      return item && entry && isAnswer(data, base.style.key, item) ? [{ item, entry }] : [];
    });
  };

  const bestSwap = (): Option | undefined => {
    const inBuild = new Set(list.map(({ itemId }) => itemId));
    const used = consumed(data.items, [...list, ...hyper]);
    const leaving = list.flatMap((entry) => {
      const item = data.items.get(entry.itemId);
      if (!item || base.core.includes(item.id) || used.has(item.id)) return [];
      if (popularity(data, item.id) >= STAPLE_SHARE) return [];
      // An upgrade already started stays, and so does an item that has just entered.
      if (item.components.some((id) => inBuild.has(id)) || swaps.some((swap) => swap.inItemId === item.id)) return [];
      return [{ entry, item, phase: placed.get(item.id) ?? phaseOf(data, item), share: expected(item.id) }];
    });
    const found: Option[] = [];
    // An item that already gave its place does not come back as a part of another one.
    const isBack = ({ itemId }: BuildItem): boolean =>
      !inBuild.has(itemId) && swaps.some(({ outItemId }) => outItemId === itemId);
    for (const { item, entry } of entering()) {
      if (inBuild.has(item.id) || used.has(item.id)) continue;
      const phase = phaseOf(data, item);
      const own = score(item.id, phase);
      const share = expected(item.id);
      if (own < MIN_LIFT) continue;
      const parts = componentsOf(data.items, item.id);
      // An item planned for a long match can come forward, and its components with it.
      const rest = hyper.filter(({ itemId }) => itemId !== item.id && !parts.has(itemId));
      const team = reasonFor(item.id);
      if (!team) continue;
      const add = (way: Way, out?: (typeof leaving)[number]): void => {
        const later = way === Way.Delay;
        const plain = out ? list.map((old) => (old === out.entry ? entry : old)) : [...list, entry];
        const expanded = out
          ? withItem(
              data,
              list.filter((old) => old !== out.entry),
              entry,
            )
          : withItem(data, list, entry);
        const after = out && later ? shorten([out.entry, ...rest]) : rest;
        const swap: Swap = { phase, inItemId: item.id, score: own, team, later };
        if (out) swap.outItemId = out.item.id;
        answers.add(item.id);
        // Prefer bringing missing components so the player gets the early step, falling back to the direct upgrade when slots are full.
        const chosen =
          expanded.length > plain.length && !expanded.some(isBack) && fits(data, expanded, after)
            ? expanded
            : fits(data, plain, after)
              ? plain
              : null;
        if (chosen) found.push({ swap, next: chosen, hyper: after, own, leaving: out?.share ?? 0, way });
        answers.delete(item.id);
      };
      add(Way.Room);
      for (const out of leaving) {
        if (parts.has(out.item.id)) continue; // The new item is made of it, so it cannot come later.
        const isAlike = out.phase === phase && out.item.tier === item.tier && !clearlyWorse(data, item.id, out.item.id);
        const worst = score(out.item.id, phase);
        // The wrong defense for this team gives its place to the right one, however few people buy each of them.
        const isWrong =
          item.slot === "vitality" && out.item.slot === "vitality" && worst < 0 && own - worst >= STRONG_LIFT;
        if (isAlike && isWrong) add(Way.Correction, out);
        else if (isAlike && out.share <= share && own - worst >= MIN_LIFT) add(Way.Swap, out);
        // Players add an answer and buy the last items later, more often than they give one up.
        // An item that answers this team itself does not wait.
        if (out.phase === "late" && worst < MIN_LIFT) add(Way.Delay, out);
      }
    }
    return found.sort(compare)[0];
  };

  while (swaps.length < MAX_SWAPS) {
    const best = bestSwap();
    if (!best) break;
    const out = list.find(({ itemId }) => itemId === best.swap.outItemId);
    answers.add(best.swap.inItemId);
    // Hyper Late is short: what no longer fits stays at hand as an option.
    aside.push(...hyper.filter((old) => !best.hyper.includes(old) && old.itemId !== best.swap.inItemId));
    list = best.next;
    hyper = best.hyper;
    aside = aside.filter(({ itemId }) => itemId !== best.swap.inItemId);
    if (out && !best.swap.later) aside.unshift(out);
    swaps.push(best.swap);
  }

  // An answer that the souls of the match do not pay for is the first thing to buy in Hyper Late.
  const inList = new Set(list.map(({ itemId }) => itemId));
  const waiting = entering()
    .filter(({ item }) => item.tier >= KEEP_TIER && !inList.has(item.id) && !consumed(data.items, list).has(item.id))
    .filter(({ item }) => !swaps.some(({ outItemId, later }) => outItemId === item.id && !later))
    .map((answer) => ({ ...answer, score: score(answer.item.id, phaseOf(data, answer.item)) }))
    .filter((answer) => answer.score >= MIN_LIFT)
    .sort((a, b) => b.score - a.score || a.item.id - b.item.id);
  for (const { item, entry, score: own } of waiting) {
    if (swaps.filter(({ phase }) => phase === "hyper").length >= MAX_HYPER_ANSWERS) break;
    const rest = hyper.filter(({ itemId }) => itemId !== item.id);
    // Every slot has something to keep by now, so the last items leave until the answer fits.
    let next = shorten([entry, ...rest]);
    answers.add(item.id);
    while (next.length > 1 && !fits(data, list, next)) next = shorten(next, next.length - 1);
    // One answer never pushes out another that came before it.
    const isWhole = swaps.every(({ phase, inItemId }) => phase !== "hyper" || next.some((o) => o.itemId === inItemId));
    if (!next.includes(entry) || !isWhole || !fits(data, list, next)) {
      answers.delete(item.id);
      continue;
    }
    hyper = next;
    aside = aside.filter(({ itemId }) => itemId !== item.id);
    aside.push(...rest.filter((old) => !next.includes(old)));
    const team = teamLift(data, item.id, enemies);
    if (team) swaps.push({ phase: "hyper", inItemId: item.id, score: own, team, later: false });
  }

  // Without swaps, the base stays exactly as it is, even if the data has changed since.
  const path = swaps.length > 0 ? arrange(data, list, hyper) : base.path;
  const inPath = allItems(path);
  const taken = new Set([...inPath.map(({ itemId }) => itemId), ...consumed(data.items, inPath)]);
  // An answer that found no place is still the first thing to look at in the options.
  const spare = entering()
    .filter(({ item }) => !taken.has(item.id) && !swaps.some(({ outItemId }) => outItemId === item.id))
    .map(({ item, entry }) => ({ entry, itemId: item.id, score: score(item.id, phaseOf(data, item)) }))
    .filter((answer) => answer.score >= MIN_LIFT)
    .sort((a, b) => b.score - a.score || a.itemId - b.itemId)
    .map(({ entry }) => entry);
  // The most expensive ones are for a long match: the player decides what leaves for them, because players keep the rest.
  const counters = spare.filter(({ itemId }) => (data.items.get(itemId)?.tier ?? 0) > KEEP_TIER).slice(0, MAX_OPTIONS);

  const entered = new Set(swaps.map(({ inItemId }) => inItemId));
  /** The base names enemies that may not be here, so the reason is written again for this team. */
  const describe = ({ itemId, imbueAbilityId }: BuildItem): BuildItem => {
    const team = data.items.get(itemId)?.counter ? reasonFor(itemId) : null;
    const facts = factsOf(data, itemId);
    return {
      itemId,
      ...(imbueAbilityId === undefined ? {} : { imbueAbilityId }),
      ...(team && (entered.has(itemId) || Math.log(team.ratio) >= MIN_LIFT) ? { team } : {}),
      ...(facts ? { facts } : {}),
    };
  };
  const isIn = (list: readonly BuildItem[], { itemId }: BuildItem): boolean =>
    list.some((entry) => entry.itemId === itemId);
  // What had to leave Hyper Late, and the items that already waited there, stay part of the build. What an answer replaced does not.
  const last = waitingItems(
    data,
    path,
    [...base.path.hyper, ...aside].filter(
      (entry) => !isIn(counters, entry) && !swaps.some(({ outItemId, later }) => outItemId === entry.itemId && !later),
    ),
  );
  // The answers to this team come first, then what a swap took out, then the options of the base.
  const others = [...spare, ...aside].filter((entry) => !isIn(counters, entry) && !isIn(last, entry));
  const { options, situational } = catalogue(data, path, others);
  const { minBadge, since, until } = data.heroTotal;
  return {
    matchId,
    heroId: base.heroId,
    enemies,
    laneEnemies,
    base,
    path: mapGroups(path, describe),
    ...(last.length > 0 ? { waiting: last.map(describe) } : {}),
    options: mapGroups(options, describe),
    ...(counters.length > 0 ? { counters: counters.map(describe) } : {}),
    situational: situational.map(describe),
    ...(swaps.length > 0 ? sellOrder(data, path) : { sell: base.sell, trades: base.trades ?? [] }),
    swaps,
    partial,
    scope: { minBadge, since, until },
  };
}
