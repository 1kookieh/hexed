/** Target ability of the imbue items, from what the authors of the hero's builds choose. */
import type { Hero, Item, PublishedBuild } from "./types.ts";

type Votes = Map<number, number>;
const add = (votes: Votes, abilityId: number): Votes => votes.set(abilityId, (votes.get(abilityId) ?? 0) + 1);

/** The fourth ability is the ultimate, which some items cannot target. */
export const canTarget = (hero: Hero, item: Item, abilityId: number): boolean =>
  hero.abilities.includes(abilityId) && !(item.imbue === "non-ultimate" && hero.abilities[3] === abilityId);

/**
 * For each imbue item: the target in the chosen build, or the one most authors use, one vote each. Ties go
 * to the ability that the chosen build imbues elsewhere, and then to the one it finishes first. An item that
 * no build uses takes the hero's most common target.
 */
export function imbueTargets(
  hero: Hero,
  items: ReadonlyMap<number, Item>,
  builds: readonly PublishedBuild[],
  chosen?: PublishedBuild,
): Map<number, number> {
  const byItem = new Map<number, Votes>();
  const overall: Votes = new Map();
  const own = new Map<number, number>();
  const ownUse: Votes = new Map();
  const voted = new Set<string>();
  for (const build of chosen ? [chosen, ...builds] : builds) {
    for (const { itemId, imbueAbilityId } of build.categories.flatMap(({ mods }) => mods)) {
      const item = items.get(itemId);
      if (!item?.imbue || imbueAbilityId === undefined || !canTarget(hero, item, imbueAbilityId)) continue;
      if (build === chosen && !own.has(itemId)) {
        own.set(itemId, imbueAbilityId);
        add(ownUse, imbueAbilityId);
      }
      const voter = `${build.authorId ?? `build-${build.buildId}`}:${itemId}`;
      if (voted.has(voter)) continue;
      voted.add(voter);
      byItem.set(itemId, add(byItem.get(itemId) ?? new Map<number, number>(), imbueAbilityId));
      add(overall, imbueAbilityId);
    }
  }
  /** Position of the last point spent on the ability: smaller means finished earlier. */
  const finished = (id: number): number => {
    const index = chosen?.abilityOrder.lastIndexOf(id) ?? -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const targets = new Map<number, number>();
  for (const item of items.values()) {
    if (!item.imbue) continue;
    const votes = byItem.get(item.id) ?? overall;
    const best = [...votes]
      .filter(([id]) => canTarget(hero, item, id))
      .sort(
        ([a, x], [b, y]) => y - x || (ownUse.get(b) ?? 0) - (ownUse.get(a) ?? 0) || finished(a) - finished(b) || a - b,
      )[0];
    const target = own.get(item.id) ?? best?.[0];
    if (target !== undefined) targets.set(item.id, target);
  }
  return targets;
}
