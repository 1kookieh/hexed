import { expect, test } from "vitest";
import { averageBadge, friendGroups, type LivePlayer, lobbyOf, type SteamPerson } from "../src/core/lobby.ts";
import type { Assets } from "../src/core/types.ts";

const assets: Assets = { ranks: [{ tier: 8, name: "Oracle" }], heroes: [], items: [], abilities: [] };
const person = (id: number, friends: number[] = []): [number, SteamPerson] => [
  id,
  { name: `Player ${id}`, image: null, friends },
];

test("the mean rank crosses tiers by divisions and leaves out who has none", () => {
  expect(averageBadge([86, 91])).toBe(91);
  expect(averageBadge([81, 0, 83])).toBe(82);
  expect(averageBadge([76, 82])).toBe(81);
  expect(averageBadge([0])).toBeNull();
});

test("friends of friends are one group, and one side of the friendship is enough", () => {
  const people = new Map([person(1, [2]), person(2), person(3, [2]), person(4), person(5, [99])]);
  expect(friendGroups([1, 2, 3, 4, 5], people)).toEqual([[1, 2, 3]]);
});

test("a match has two teams by lane, and never shows an account", () => {
  const players: LivePlayer[] = [
    { accountId: 700001, heroId: 5, isAlly: true, lane: 3 },
    { accountId: 700002, heroId: 4, isAlly: true, lane: 1 },
    { accountId: null, heroId: 3, isAlly: false, lane: 1 },
  ];
  const people = new Map([person(700001, [700002])]);
  const badges = new Map([[700001, 83]]);
  const lobby = lobbyOf(assets, { me: 700001, players, party: [], people, badges });
  expect(lobby.mine.players).toMatchObject([
    { isMe: false, person: null, rank: null, group: 1 },
    { isMe: true, person: { name: "Player 700001" }, rank: { name: "Oracle 3" }, group: 1 },
  ]);
  expect(lobby.mine.average).toMatchObject({ rank: { name: "Oracle 3" }, of: 1 });
  expect(lobby.enemies?.players).toMatchObject([{ isBot: true, group: null }]);
  expect(JSON.stringify({ ...lobby, people: null }).replaceAll("Player 700001", "")).not.toContain("70000");
});

test("friends of the last match join the party that the player came into, and other teammates do not", () => {
  const people = new Map([person(1, [2]), person(2), person(3, [2]), person(4)]);
  const data = { me: 1, players: null, party: [1], allies: [1, 4, 3, 2], people, badges: new Map() };
  const names = lobbyOf(assets, data).mine.players.map(({ person }) => person?.name);
  expect(names).toEqual(["Player 1", "Player 2", "Player 3"]);
});

test("names that did not load leave the heroes, and say that something is missing", () => {
  const data = { me: 1, players: null, party: [1, 2], badges: new Map([[1, 83]]) };
  const lobby = lobbyOf(assets, { ...data, people: null });
  expect(lobby).toMatchObject({
    isPartial: true,
    mine: { players: [{ person: null, rank: { name: "Oracle 3" } }, {}] },
  });
  expect(lobbyOf(assets, { ...data, people: new Map() }).isPartial).toBe(false);
});
