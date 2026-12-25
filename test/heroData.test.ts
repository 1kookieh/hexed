import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import { LIFT_K } from "../src/core/config.ts";
import { type HeroData, liftAgainst, type Matchup, teamLift } from "../src/core/heroData.ts";
import type { Hero, Item, ItemStat } from "../src/core/types.ts";

const hero: Hero = { id: 1, name: "Me", className: "Me", image: null, art: NO_ART, abilities: [1, 2, 3, 4] };
const item: Item = {
  id: 20,
  tier: 3,
  name: "Item 20",
  className: "i20",
  cost: 1,
  slot: "spirit",
  active: false,
  melee: false,
  counter: true,
  imbue: false,
  components: [],
  image: null,
};
const row: ItemStat = { itemId: 20, matches: 1000, wins: 500, buyTime: 1000 };

/** 10,000 matches of the hero, and item 20 in 1,000 of them: its usual share is 10%. */
const data: HeroData = {
  hero,
  items: new Map([[20, item]]),
  stats: new Map([[20, row]]),
  heroTotal: { wins: 5000, matches: 10_000, minBadge: 81, since: 0, until: 1 },
};

/** Results against one enemy: 1,000 matches, and the item bought in `bought` of them. */
const against = (bought: number): Matchup => ({
  result: { wins: 500, matches: 1000 },
  items: new Map([[20, { ...row, matches: bought }]]),
});

test("the team ratio multiplies the pulled ratios of all enemies, and shows the largest sample", () => {
  // Enemy 2 buys the item twice as often as usual, enemy 3 four times less often.
  const matchups = new Map([
    [2, against(200)],
    [3, against(25)],
  ]);
  const lift = teamLift({ ...data, matchups }, 20, [2, 3]);
  // Each enemy expects 100 purchases, so its log is pulled by 100 / (100 + LIFT_K).
  const pulled = 100 / (100 + LIFT_K);
  expect(lift?.ratio).toBeCloseTo(Math.exp((Math.log(2) + Math.log(0.25)) * pulled), 9);
  expect(lift?.ratio).toBeLessThan(1);
  expect(lift?.matches).toBe(1000);
  expect(lift?.everyone).toBeUndefined();
});

test("an enemy with a negative effect lowers the team number", () => {
  const matchups = new Map([
    [2, against(200)],
    [3, against(25)],
  ]);
  const withBoth = teamLift({ ...data, matchups }, 20, [2, 3]);
  const onlyGood = teamLift({ ...data, matchups: new Map([[2, against(200)]]) }, 20, [2]);
  expect(withBoth?.ratio).toBeLessThan(onlyGood?.ratio ?? 0);
  expect(onlyGood?.matches).toBe(1000);
});

test("an enemy without data adds nothing, neither to the ratio nor to the matches", () => {
  const matchups = new Map([[2, against(200)]]);
  const alone = teamLift({ ...data, matchups }, 20, [2]);
  // Enemy 3 has no matchup and no pool: it is simply not in the sum.
  const withMissing = teamLift({ ...data, matchups }, 20, [2, 3]);
  expect(withMissing).toEqual(alone);
  expect(liftAgainst({ ...data, matchups }, 20, 3)).toBeNull();
});

test("no enemy with data means no team number at all", () => {
  expect(teamLift({ ...data, matchups: new Map() }, 20, [2, 3])).toBeNull();
  // An item that the hero never buys has no usual share, so it has no lift either.
  expect(teamLift({ ...data, matchups: new Map([[2, against(200)]]) }, 999, [2])).toBeNull();
});
