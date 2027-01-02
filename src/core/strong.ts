/** The middle of the match: an enemy who is far ahead in souls makes the answers to that enemy the next purchases. */
import {
  KEEP_TIER,
  MAX_HYPER,
  MAX_STRONG_SWAPS,
  MIN_LIFT,
  MIN_STRONG_LIFT,
  STAPLE_SHARE,
  STRONG_KILLS,
  STRONG_KILLS_RATIO,
  STRONG_SOULS,
  STRONG_WEIGHT,
} from "./config.ts";
import { factsOf, type HeroData, liftAgainst, popularity, teamLift, tierDrift } from "./heroData.ts";
import { callsFor, isAnswer } from "./match.ts";
import {
  allItems,
  componentsOf,
  consumed,
  mapGroups,
  paidFor,
  type Path,
  sellOrder,
  usualItems,
  walk,
  withTarget,
} from "./path.ts";
import { type BuildItem, type Item, type MatchBuild, PHASES, type Phase, type Step, type Swap } from "./types.ts";

/** Enemies who are far ahead of the average of the match in souls or in kills. */
export function strongEnemies(
  souls: ReadonlyMap<number, number>,
  enemies: readonly number[],
  kills?: ReadonlyMap<number, number>,
): number[] {
  const all = [...souls.values()];
  const mean = all.reduce((sum, own) => sum + own, 0) / all.length;
  const allKills = kills && kills.size > 0 ? [...kills.values()] : [];
  const meanKills = allKills.length > 0 ? allKills.reduce((sum, own) => sum + own, 0) / allKills.length : Infinity;
  return enemies
    .filter((id) => {
      if ((souls.get(id) ?? 0) >= STRONG_SOULS * mean) return true;
      const ownKills = kills?.get(id);
      return ownKills !== undefined && ownKills >= STRONG_KILLS && ownKills >= STRONG_KILLS_RATIO * meanKills;
    })
    .sort((a, b) => a - b);
}

interface Candidate {
  item: Item;
  entry: BuildItem;
  /** Enemies who are the reason, and how much the whole team calls for it with them in front. */
  who: number[];
  push: number;
  score: number;
}

/**
 * The same build with up to MAX_STRONG_SWAPS answers to the enemies who got strong as the next things to buy. An answer
 * that was planned for later comes sooner. One that was not in the path takes the time of the least bought item that is
 * left, which waits. What the player has paid for never moves, and without a real answer the path stays the same object.
 */
export function answerStrong(build: MatchBuild, data: HeroData, strong: readonly number[], souls: number): MatchBuild {
  const all = [...new Set([...(build.strong ?? []), ...strong])].sort((a, b) => a - b);
  const fresh = all.filter((id) => build.enemies.includes(id) && !build.strong?.includes(id));
  const paid = paidFor(data, usualItems(build.path), souls);
  const keep = new Set(build.swaps.map(({ inItemId }) => inItemId));
  const known: HeroData = { ...data, keep };
  const drifts = new Map(build.enemies.map((enemy) => [enemy, tierDrift(data, enemy)]));
  const net = (item: Item, enemy: number): number =>
    (liftAgainst(data, item.id, enemy)?.value ?? 0) - (drifts.get(enemy)?.get(item.tier) ?? 0);

  let path: Path = build.path;
  let swaps: Swap[] = [...build.swaps];
  let aside = [
    ...(build.waiting ?? []),
    ...(build.counters ?? []),
    ...PHASES.flatMap((phase) => build.options[phase]),
    ...build.situational,
  ];
  // A path that never worked for this player's queue is no reason to refuse a better one.
  const mustWork = walk(known, path).works;
  const isIn = (list: readonly BuildItem[], id: number): boolean => list.some(({ itemId }) => itemId === id);

  const candidates = (): Candidate[] => {
    const inPath = allItems(path);
    const used = consumed(data.items, inPath);
    const offered = new Map([...aside, ...inPath].map((entry) => [entry.itemId, entry]));
    return [...new Set([...data.stats.keys(), ...offered.keys()])]
      .flatMap((id): Candidate[] => {
        const item = data.items.get(id);
        const entry = withTarget(data, offered.get(id) ?? { itemId: id });
        if (!item?.counter || !entry || paid.has(id) || used.has(id)) return [];
        // An item that gave its place to another one does not come back.
        if (swaps.some(({ outItemId, later }) => outItemId === id && !later)) return [];
        if (!isIn(inPath, id) && !isAnswer(data, build.base.style.key, item)) return [];
        const who = fresh.filter((enemy) => net(item, enemy) >= Math.log(MIN_STRONG_LIFT));
        const score = build.enemies.reduce(
          (sum, enemy) => sum + (fresh.includes(enemy) ? STRONG_WEIGHT : 1) * net(item, enemy),
          0,
        );
        // The answer to one enemy must not be the wrong item for the team.
        if (who.length === 0 || score < MIN_LIFT) return [];
        return [{ item, entry, who, score, push: Math.max(...who.map((enemy) => net(item, enemy))) }];
      })
      .sort((a, b) => b.push - a.push || a.item.id - b.item.id);
  };

  const next = new Set<number>(); // What comes right after the items that are paid for.
  /** Where the next purchase goes. The lane is over, and nobody has the souls for a tier 4 in the mid game. */
  const placeFor = (item: Item): { phase: Phase; index: number } => {
    const isLeft = ({ itemId }: BuildItem): boolean => !paid.has(itemId) && !next.has(itemId);
    const open = PHASES.find((phase) => phase !== "early" && path[phase].some(isLeft)) ?? "late";
    const phase = item.tier > KEEP_TIER ? "late" : open;
    const index = path[phase].findIndex(isLeft);
    return { phase, index: index < 0 ? path[phase].length : index };
  };
  /** Items with the components that nothing else needs, as they stand in the path and unpaid. */
  const whole = (entry: BuildItem): BuildItem[] => {
    const parts = componentsOf(data.items, entry.itemId);
    const others = allItems(path).filter(({ itemId }) => itemId !== entry.itemId && !parts.has(itemId));
    const needed = consumed(data.items, others);
    return [
      ...allItems(path).filter(({ itemId }) => parts.has(itemId) && !paid.has(itemId) && !needed.has(itemId)),
      entry,
    ];
  };

  const place = ({ item, entry, who, score }: Candidate): boolean => {
    const { phase, index } = placeFor(item);
    if (path[phase][index]?.itemId === item.id) return true; // It is the next one already.
    const wasPlanned = isIn(usualItems(path), item.id);
    const wasInBuild = isIn(allItems(path), item.id) || isIn(build.waiting ?? [], item.id);
    const coming = whole(entry);
    const before = path[phase].slice(0, index).filter(({ itemId }) => !isIn(coming, itemId));
    const used = consumed(data.items, allItems(path));
    // Only what nobody would miss waits, and never an upgrade that the player has started.
    const leaving = PHASES.flatMap((step) => path[step])
      .flatMap(({ itemId }) => data.items.get(itemId) ?? [])
      .filter(({ id, components }) => {
        if (paid.has(id) || next.has(id) || used.has(id) || keep.has(id) || isIn(coming, id)) return false;
        return (
          !build.base.core.includes(id) && popularity(data, id) < STAPLE_SHARE && !components.some((c) => paid.has(c))
        );
      })
      .sort(
        (a, b) =>
          Math.abs(a.tier - item.tier) - Math.abs(b.tier - item.tier) ||
          popularity(data, a.id) - popularity(data, b.id),
      );
    const swapWith = (out: Item | undefined): boolean => {
      const outEntry = out && allItems(path).find(({ itemId }) => itemId === out.id);
      const gone = [...coming, ...(outEntry ? whole(outEntry) : [])];
      const without = (step: Step): BuildItem[] => path[step].filter(({ itemId }) => !isIn(gone, itemId));
      const rest = { early: without("early"), mid: without("mid"), late: without("late"), hyper: without("hyper") };
      const at = rest[phase].findIndex(({ itemId }) => !before.some((own) => own.itemId === itemId));
      rest[phase].splice(at < 0 ? rest[phase].length : at, 0, ...coming);
      const later = out !== undefined && out.tier >= KEEP_TIER;
      const dropped: BuildItem[] = outEntry && !later ? [outEntry] : [];
      if (outEntry && later) {
        const first = rest.hyper.findIndex(({ itemId }) => !keep.has(itemId));
        rest.hyper.splice(first < 0 ? rest.hyper.length : first, 0, outEntry);
        const last = rest.hyper.length > MAX_HYPER ? rest.hyper.findLast(({ itemId }) => !keep.has(itemId)) : undefined;
        if (last) {
          rest.hyper = rest.hyper.filter((own) => own !== last);
          dropped.push(last);
        }
      }
      if (mustWork && !walk({ ...data, keep: new Set([...keep, item.id]) }, rest).works) return false;
      const team = teamLift(data, item.id, build.enemies);
      if (!team) return false;
      const old = swaps.find(({ inItemId }) => inItemId === item.id);
      swaps = swaps.filter((swap) => swap !== old);
      swaps.push({
        phase,
        inItemId: item.id,
        ...(out ? { outItemId: out.id } : old?.outItemId === undefined ? {} : { outItemId: old.outItemId }),
        score,
        later: out ? later : (old?.later ?? false),
        team: { ...team, lane: callsFor(data, item.id, who) },
        strong: who,
        ...(wasInBuild ? { sooner: true as const } : {}),
      });
      path = rest;
      aside = [...dropped, ...aside.filter(({ itemId }) => itemId !== item.id)];
      return true;
    };
    // An item that only moves inside the match costs nothing more.
    const ways = wasPlanned ? [undefined] : [...leaving, undefined];
    if (!ways.some(swapWith)) return false;
    keep.add(item.id);
    for (const { itemId } of coming) next.add(itemId);
    return true;
  };

  let count = 0;
  for (const candidate of candidates()) {
    if (count >= MAX_STRONG_SWAPS) break;
    if (place(candidate)) count++;
  }
  if (path === build.path) return { ...build, strong: all };

  const byId = new Map(swaps.filter((swap) => swap.strong).map((swap) => [swap.inItemId, swap.team]));
  const inPath = allItems(path);
  const taken = new Set([...inPath.map(({ itemId }) => itemId), ...consumed(data.items, inPath)]);
  const left = (list: readonly BuildItem[]): BuildItem[] => list.filter(({ itemId }) => !taken.has(itemId));
  const offered = new Set(
    [...PHASES.flatMap((phase) => build.options[phase]), ...(build.waiting ?? []), ...(build.counters ?? [])].map(
      ({ itemId }) => itemId,
    ),
  );
  const { waiting, counters, ...same } = build;
  return {
    ...same,
    path: mapGroups(path, (entry) => {
      const team = byId.get(entry.itemId);
      const facts = entry.facts ?? factsOf(data, entry.itemId);
      return { ...entry, ...(team ? { team } : {}), ...(facts ? { facts } : {}) };
    }),
    ...(waiting && left(waiting).length > 0 ? { waiting: left(waiting) } : {}),
    options: { early: left(build.options.early), mid: left(build.options.mid), late: left(build.options.late) },
    ...(counters && left(counters).length > 0 ? { counters: left(counters) } : {}),
    situational: left(aside).filter(({ itemId }) => !offered.has(itemId)),
    ...sellOrder({ ...data, keep }, path),
    swaps,
    strong: all,
  };
}
