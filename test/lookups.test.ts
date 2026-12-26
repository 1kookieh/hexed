import { expect, test, vi } from "vitest";
import type { Api } from "../src/data/api.ts";
import { ApiError } from "../src/data/client.ts";
import { createLookups, type LookupsDeps } from "../src/main/lookups.ts";

const [ME, OTHER] = [11, 22];
const assets = { heroes: [], items: [], ranks: [] } as unknown as NonNullable<
  ReturnType<LookupsDeps["state"]>["assets"]
>;
/** An API whose calls all fail with the same error. It remembers which ones were made. */
function failing(error: Error) {
  const calls: string[] = [];
  const api = new Proxy({} as Api, {
    get: (_, name) => () => {
      calls.push(String(name));
      return Promise.reject(error);
    },
  });
  return { api, calls };
}
function lookupsWith(state: Partial<ReturnType<LookupsDeps["state"]>> = {}) {
  const own = failing(new ApiError("limit", "/own", "own"));
  const others = failing(new Error("a name that must not be logged"));
  const log = vi.fn<(message: string) => void>();
  const lookups = createLookups({
    api: own.api,
    others: others.api,
    crowd: () => Promise.resolve(null),
    state: () => ({ assets, players: null, party: [], allies: [], ...state }),
    myAccount: () => ME,
    log,
  });
  return { lookups, own: own.calls, others: others.calls, lines: () => log.mock.calls.map(([line]) => line) };
}

test("only the own profile uses the API that writes to the disk", async () => {
  const mine = lookupsWith();
  expect(await mine.lookups.profile({})).toBeNull();
  expect(mine.others).toEqual([]);
  expect(mine.own).toContain("profiles");
  expect(new Set(mine.lines())).toEqual(new Set(["profile: limit"]));

  const theirs = lookupsWith();
  expect(await theirs.lookups.profile({ accountId: OTHER })).toBeNull();
  // The seasons are the same for everybody.
  expect(theirs.own).toEqual(["seasons"]);
  expect(theirs.others).toContain("profiles");
});

test("a scoreboard, a search and a lobby never use the API that writes to the disk", async () => {
  const { lookups, own, others, lines } = lookupsWith({ party: [OTHER] });
  expect(await lookups.board({ matchId: 1 })).toBeNull();
  expect(await lookups.players("someone")).toBeNull();
  await lookups.lobby();
  expect(own).toEqual([]);
  expect(others).toEqual(["endedMatch", "findPlayers", "profiles", "badges"]);
  // The log has the kind of error, and nothing about the player or the text of the search.
  expect(lines()).toEqual(["board: failed", "players: failed", "lobby: failed", "lobby: failed"]);
});

test("a party shows the names that came, also without the ranks", async () => {
  const people = new Map([[OTHER, { name: "Someone", image: null, friends: [] }]]);
  const lines: string[] = [];
  const lookups = createLookups({
    api: failing(new Error("own")).api,
    others: {
      profiles: () => Promise.resolve(people),
      badges: () => Promise.reject(new ApiError("limit", "/ranks", "ranks")),
    } as unknown as Api,
    crowd: () => Promise.resolve(null),
    state: () => ({ assets, players: null, party: [ME, OTHER], allies: [] }),
    myAccount: () => ME,
    log: (line) => lines.push(line),
  });
  const lobby = await lookups.lobby();
  expect(lobby).toMatchObject({ kind: "party", isPartial: true, enemies: null });
  expect(lobby?.mine.players.map(({ isMe, person }) => [isMe, person?.name])).toEqual([
    [true, undefined],
    [false, "Someone"],
  ]);
  expect(lines).toEqual(["lobby: limit"]);
});

test("without the data of the game nothing is asked", async () => {
  const { lookups, own, others } = lookupsWith({ assets: null, party: [OTHER] });
  expect([await lookups.profile({}), await lookups.board({ matchId: 1 })]).toEqual([null, null]);
  expect([await lookups.players("someone"), await lookups.lobby()]).toEqual([null, null]);
  expect([...own, ...others]).toEqual([]);
});
