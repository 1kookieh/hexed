import { expect, test } from "vitest";
import { boardOf, type EndedPlayer } from "../src/core/board.ts";
import { matchSummary } from "../src/core/matchSummary.ts";
import type { Assets } from "../src/core/types.ts";

const item = (id: number, components: number[] = []) => ({
  ...{ id, components, name: `Item ${id}`, slot: "weapon", image: null, tier: 1, cost: 800 },
});
const buy = (id: number, at: number, soldAt: number | null = null) => ({ id, at, soldAt });
const assets = {
  ranks: [{ tier: 9, name: "Phantom" }],
  heroes: [{ id: 1, name: "One", image: null, abilities: [70, 71] }],
  items: [item(10), item(11, [10])],
  offers: [item(20)],
  abilities: [{ id: 71, name: "Jump", image: null }],
} as unknown as Assets;
const player = (accountId: number | null, team: number, souls: number): EndedPlayer => ({
  ...{ accountId, team, souls, heroId: 1, kills: 2, deaths: 1, assists: 0 },
  ...{ damage: 5, objectives: 6, healing: 7 },
  buys: [buy(71, 5), buy(10, 10, 30), buy(999, 12), buy(20, 20, 50), buy(71, 25), buy(11, 30)],
  worth: [{ at: 180, souls: souls / 5 }, ...(accountId ? [{ at: 360, souls }] : [])],
});

test("the team of the player comes first, with the items that exist", () => {
  const match = {
    ...{ matchId: 1, at: 100, duration: 60, winner: 0 },
    players: [player(1, 0, 5), player(2, 1, 10), player(null, 1, 30)],
  };
  const board = boardOf(assets, match, {
    accountId: 2,
    people: new Map([[2, { name: "Somebody", image: null }]]),
    badges: new Map([[2, 91]]),
  });
  const [mine, enemies] = board.teams;
  expect(mine).toMatchObject({ name: "Archmother", won: false, kills: 4, souls: 40 });
  expect(enemies).toMatchObject({ name: "Hidden King", won: true });
  expect(mine?.players.map(({ name, isShown }) => [name, isShown])).toEqual([
    [null, false],
    ["Somebody", true],
  ]);
  expect(mine?.players[1]?.rank?.name).toBe("Phantom 1");
  // Steps of abilities are not items. Item 10 became a part of item 11, and 20 was sold.
  const { items, abilities } = mine?.players[1] ?? {};
  expect(items?.map(({ id, soldAt, isPart }) => [id, soldAt, isPart])).toEqual([
    [10, null, true],
    [20, 50, false],
    [11, null, false],
  ]);
  // The tip of an item shows both.
  expect(items?.[0]).toMatchObject({ tier: 1, price: 800 });
  expect(abilities?.map(({ name, slot }) => [name, slot])).toEqual([
    ["Jump", 2],
    ["Jump", 2],
  ]);
  // The one who left early keeps the last number.
  expect(board.worth).toEqual([
    { at: 0, souls: [0, 0] },
    { at: 180, souls: [8, 1] },
    { at: 360, souls: [16, 5] },
  ]);
});

test("without names and ranks the numbers still show", () => {
  const match = { matchId: 1, at: 1, duration: 1, winner: 1, players: [player(1, 0, 5)] };
  expect(boardOf(assets, match, { accountId: 9, people: null, badges: null }).teams[1]?.players[0]).toMatchObject({
    name: null,
    rank: null,
    souls: 5,
  });
});

test("marks the highest-impact player on the winning team as MVP", () => {
  const star = { ...player(10, 1, 48_000), kills: 12, deaths: 1, assists: 8, damage: 58_000, objectives: 9_000 };
  const teammate = { ...player(11, 1, 41_000), kills: 2, deaths: 3, assists: 5, damage: 25_000, objectives: 3_800 };
  const enemy = { ...player(12, 0, 50_000), kills: 15, deaths: 0, assists: 10, damage: 70_000, objectives: 12_000 };
  const board = boardOf(
    assets,
    { matchId: 2, at: 100, duration: 1800, winner: 1, players: [star, teammate, enemy] },
    { accountId: 11, people: null, badges: null },
  );
  expect(board.teams[0]?.players.map(({ accountId, isMvp }) => [accountId, Boolean(isMvp)])).toEqual([
    [10, true],
    [11, false],
  ]);
  expect(board.teams[1]?.players.every(({ isMvp }) => !isMvp)).toBe(true);
});

test("matchSummary grades performance and surfaces strengths and gaps", () => {
  const star = { ...player(10, 1, 48_000), kills: 12, deaths: 1, assists: 8, damage: 58_000, objectives: 9_000 };
  const behind = { ...player(11, 1, 20_000), kills: 1, deaths: 9, assists: 2, damage: 12_000, objectives: 800 };
  const enemy = { ...player(12, 0, 34_000), kills: 6, deaths: 4, assists: 5, damage: 32_000, objectives: 4_500 };
  const board = boardOf(
    assets,
    { matchId: 3, at: 100, duration: 1800, winner: 1, players: [star, behind, enemy] },
    { accountId: 10, people: null, badges: null },
  );
  const [mvp, low] = board.teams[0]?.players ?? [];
  if (!mvp || !low) throw new Error("Expected two players");
  const topSummary = matchSummary(board, mvp);
  expect(topSummary.grade).toBe("S+");
  expect(topSummary.spm).toBe(1600);
  expect(topSummary.good.length).toBeGreaterThan(0);
  expect(topSummary.missed).toEqual([]);
  const lowSummary = matchSummary(board, low);
  expect(lowSummary.score).toBeLessThan(topSummary.score);
  expect(lowSummary.missed.length).toBeGreaterThan(0);
});
