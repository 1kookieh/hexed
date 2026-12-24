import { expect, test } from "vitest";
import { boardOf, type EndedPlayer } from "../src/core/board.ts";
import type { Assets } from "../src/core/types.ts";

const item = (id: number) => ({ id, name: `Item ${id}`, slot: "weapon", image: null });
const assets = {
  ranks: [{ tier: 9, name: "Phantom" }],
  heroes: [{ id: 1, name: "One", image: null }],
  items: [item(10)],
  offers: [item(20)],
  abilities: [],
} as unknown as Assets;
const player = (accountId: number | null, team: number, souls: number): EndedPlayer => ({
  ...{ accountId, team, souls, heroId: 1, kills: 2, deaths: 1, assists: 0 },
  ...{ damage: 5, objectives: 6, healing: 7, itemIds: [10, 999, 20, 10] },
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
  // Steps of abilities are not items, and nothing shows twice.
  expect(mine?.players[1]?.items.map(({ id }) => id)).toEqual([10, 20]);
});

test("without names and ranks the numbers still show", () => {
  const match = { matchId: 1, at: 1, duration: 1, winner: 1, players: [player(1, 0, 5)] };
  expect(boardOf(assets, match, { accountId: 9, people: null, badges: null }).teams[1]?.players[0]).toMatchObject({
    name: null,
    rank: null,
    souls: 5,
  });
});
