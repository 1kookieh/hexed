/** When the ability points of an order can be spent. The game gives unlocks and points at fixed levels. */

/** What a hero has received in total at a level. */
export interface Level {
  level: number;
  souls: number;
  unlocks: number;
  points: number;
}

/** The first point of an ability unlocks it. The next three cost this much. */
export const UPGRADE_COSTS = [1, 2, 5] as const;

/** Level at which each step of the order can be taken, in order. Null past the last level of the table. */
export function levelsOf(order: readonly number[], table: readonly Level[]): (number | null)[] {
  const taken = new Map<number, number>();
  let [unlocks, points] = [0, 0];
  return order.map((id) => {
    const count = taken.get(id) ?? 0;
    taken.set(id, count + 1);
    if (count === 0) unlocks++;
    else points += UPGRADE_COSTS[count - 1] ?? 0;
    return table.find((row) => row.unlocks >= unlocks && row.points >= points)?.level ?? null;
  });
}

/**
 * The same order without points that wait for an unlock: each ability is unlocked at the level that gives the unlock,
 * and the upgrades between them go to what is already open. Saving for an upgrade that costs more stays as it is.
 */
export function withoutWaiting(order: readonly number[], table: readonly Level[]): number[] {
  if (table.length === 0) return [...order];
  const unlocks = [...new Set(order)];
  const seen = new Set<number>();
  const upgrades = order.filter((id) => seen.has(id) || !seen.add(id));
  const taken = new Map<number, number>();
  const result: number[] = [];
  let [spent, open] = [0, 0];
  for (const row of table) {
    while (open < Math.min(row.unlocks, unlocks.length)) result.push(unlocks[open++] as number);
    for (;;) {
      const at = upgrades.findIndex((id) => unlocks.indexOf(id) < open);
      const id = upgrades[at];
      if (id === undefined) break;
      const cost = UPGRADE_COSTS[taken.get(id) ?? 0] ?? 0;
      if (spent + cost > row.points) break;
      spent += cost;
      taken.set(id, (taken.get(id) ?? 0) + 1);
      upgrades.splice(at, 1);
      result.push(id);
    }
  }
  // A table that ends early still gives a whole order.
  return [...result, ...unlocks.slice(open), ...upgrades];
}
