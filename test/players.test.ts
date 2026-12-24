import { expect, test } from "vitest";
import { accountIn, type FoundPlayer, namedLike, playersOf } from "../src/core/players.ts";
import type { Assets } from "../src/core/types.ts";
import { createApi } from "../src/data/api.ts";
import { createClient } from "../src/data/client.ts";

const assets = { ranks: [{ tier: 8, name: "Oracle", image: null }] } as unknown as Assets;
const player = (accountId: number, name: string, matches = 10): FoundPlayer => ({
  accountId,
  name,
  image: null,
  matches,
});
const search = (text: string, found: FoundPlayer[], badges: [number, number][] = []) =>
  playersOf(assets, namedLike(text, found), new Map(badges)).map(({ accountId }) => accountId);

test("the best rank comes first, then the most active, then the smaller account", () => {
  const found = [player(4, "owl"), player(3, "owl"), player(2, "owl", 50), player(1, "Owl two"), player(5, "OWL")];
  const badges: [number, number][] = [
    [1, 82],
    [5, 85],
  ];
  expect(search("owl", found, badges)).toEqual([5, 1, 2, 3, 4]);
  expect(playersOf(assets, found, new Map(badges))[0]?.rank?.name).toBe("Oracle 5");
});

test("names that only look like the search stay out, unless there is nothing else", () => {
  expect(search("jose", [player(1, "Jos\u00e9 9"), player(2, "Joss")])).toEqual([1]);
  expect(search("jozze", [player(1, "Joze"), player(2, "Joss")])).toEqual([1, 2]);
  // An account finds its player, whatever the name.
  expect(search("22202", [player(22202, "Somebody"), player(2, "x22202")])).toEqual([2, 22202]);
});

test("an account can be a number, a SteamID64 or the address of a profile", () => {
  expect(accountIn("22202")).toBe(22202);
  expect(accountIn(" 76561197960287930 ")).toBe(22202);
  expect(accountIn("https://steamcommunity.com/profiles/76561197960287930/")).toBe(22202);
  for (const text of ["owl", "0", "9999999999", "https://steamcommunity.com/id/owl", "12 34"])
    expect(accountIn(text)).toBeNull();
});

test("nobody found is an empty list, and another failure is a failure", async () => {
  let status = 404;
  const urls: string[] = [];
  const client = createClient({
    cacheDir: null,
    sleep: () => Promise.resolve(),
    fetch: async (url) => {
      urls.push(String(url));
      return new Response("{}", { status });
    },
  });
  const api = createApi(client);
  expect(await api.findPlayers("nobody")).toEqual([]);
  expect(await api.findPlayers("76561197960287930")).toEqual([]);
  expect(urls[1]).toContain("search_query=22202&");
  expect(urls).toHaveLength(2);
  // A short number is an account and maybe a name.
  expect(await api.findPlayers("2024")).toEqual([]);
  expect(urls.slice(2).map((url) => new URL(url).searchParams.get("limit"))).toEqual(["1", "100"]);
  status = 400;
  await expect(api.findPlayers("other")).rejects.toMatchObject({ status: 400 });
});
