import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type LastRank, type PlayedMatch, profileOf } from "../src/core/profile.ts";
import { statsOf } from "../src/core/record.ts";
import type { Assets } from "../src/core/types.ts";
import { scopeText } from "../src/core/present.ts";
import { createApi } from "../src/data/api.ts";
import { createClient } from "../src/data/client.ts";

const assets: Assets = { ranks: [{ tier: 8, name: "Oracle" }], heroes: [], items: [], abilities: [] };
const played = (matchId: number, change: Partial<PlayedMatch> = {}): PlayedMatch => ({
  ...{ matchId, heroId: 1, at: matchId * 1000, duration: 600, won: true, kills: 4, deaths: 2, assists: 6 },
  ...{ souls: 10_000, ranked: false, brawl: false, change: null },
  ...change,
});
const season = { id: "s2", name: "Season 2", since: 5000, until: 9000, steps: [1000, 1000, 1000, 1000, 1000, 1500] };
const of = (matches: PlayedMatch[], rank: LastRank | null = { badge: 85, progress: null, at: 6000 }) =>
  profileOf(assets, { person: null, rank, seasons: [season], matches, at: 1 });
const stats = (matches: PlayedMatch[]) => statsOf(of(matches).list);

test("a match that did not count is in the list and in no number", () => {
  const matches = [played(1), played(2, { won: false }), played(3, { won: null, kills: 90, souls: 900_000 })];
  expect(of(matches).list.map(({ matchId }) => matchId)).toEqual([3, 2, 1]);
  expect(stats(matches)).toMatchObject({
    all: { wins: 1, matches: 2, kda: 5, soulsPerMinute: 1000, since: 1000 },
    heroes: [{ hero: { id: 1 }, matches: 2 }],
    ...{ kills: 4, deaths: 2, assists: 6, duration: 600, played: 1200, mostKills: 4, mostSouls: 10_000 },
  });
});

test("streaks count from the newest match, and ranked matches have their own number", () => {
  const results = [true, true, true, false, true, null, false, false];
  const matches = results.map((won, index) => played(index + 1, { won, ranked: index < 4 }));
  expect(stats(matches)).toMatchObject({ streak: -2, bestStreak: 3, ranked: { wins: 3, matches: 4 } });
  expect(stats([played(1), played(2)])).toMatchObject({ streak: 2, bestStreak: 2 });
});

test("heroes go by matches, and a tie ends on the ID", () => {
  const found = stats([7, 3, 9, 9].map((heroId, index) => played(index + 1, { heroId })));
  expect(found?.heroes.map(({ hero }) => hero.id)).toEqual([9, 3, 7]);
});

test("no match that counted means no number, and no badge means no rank", () => {
  expect(stats([played(1, { won: null })])).toBeNull();
  expect(of([], null).rank).toBeNull();
  expect(of([]).rank).toEqual({ name: "Oracle 5", image: null, points: null });
});

test("the points of the rank are the ones inside the division, with the scale of the season of that match", () => {
  const points = (badge: number, progress: number, at = 6000) => of([], { badge, progress, at }).rank?.points ?? null;
  // Real answers of the API on 2026-12-24, on the badges 71 and 52, moved to the one rank of this test.
  expect(points(81, 39_960 + 6500)).toEqual({ have: 960, need: 1000 });
  expect(points(82, 27_000 + 3 * 6500)).toEqual({ have: 0, need: 1000 });
  expect(points(86, 7 * 6500 + 5000 + 1400)).toEqual({ have: 1400, need: 1500 });
  expect(points(81, 100)).toBeNull();
  expect(points(81, 46_460, 20)).toBeNull();
});

test("only the seasons that the player was in show up", () => {
  expect(of([played(6)]).seasons).toMatchObject([{ id: "s2" }]);
  expect(of([played(2), played(9)]).seasons).toEqual([]);
});

test("the match history has the normal mode and Street Brawl apart, and is read again after five minutes", async () => {
  const row = {
    ...{ match_id: 1, hero_id: 1, start_time: 1000, match_duration_s: 1800, player_team: 1, match_result: 1 },
    ...{ player_kills: 5, player_deaths: 2, player_assists: 7, net_worth: 30_000 },
    ...{ game_mode: 1, match_mode: 1, player_match_outcome: 1, ranked_delta: null },
  };
  const rows = [
    row,
    { ...row, match_id: 2, match_mode: 4, player_match_outcome: 2, ranked_delta: -12 },
    // Before the API knew the outcome: the team that won decides.
    { ...row, match_id: 3, player_match_outcome: 0 },
    { ...row, match_id: 4, player_match_outcome: null, match_result: 0 },
    // The match did not count for this player.
    { ...row, match_id: 5, player_match_outcome: 3 },
    // Street Brawl and a private lobby.
    { ...row, match_id: 6, game_mode: 4 },
    { ...row, match_id: 7, match_mode: 2 },
  ];
  const folder = await mkdtemp(join(tmpdir(), "hexed-profile-"));
  const urls: string[] = [];
  let [clock, calls, status] = [Date.UTC(2026, 11, 24), 0, 200];
  try {
    const api = createApi(
      createClient({
        cacheDir: folder,
        now: () => clock,
        sleep: async () => undefined,
        fetch: async (url) => {
          calls++;
          urls.push(String(url));
          return new Response(JSON.stringify(rows), { status });
        },
      }),
    );
    const { matches: read } = await api.played(7);
    expect(read.map(({ matchId, won }) => [matchId, won])).toEqual([
      [1, true],
      [2, false],
      [3, true],
      [4, false],
      [5, null],
      [6, true],
    ]);
    expect(read.filter(({ brawl }) => brawl).map(({ matchId }) => matchId)).toEqual([6]);
    expect(read[1]).toMatchObject({ ranked: true, change: -12, souls: 30_000 });

    await api.played(7);
    expect(calls).toBe(1);
    clock += 6 * 60_000;
    status = 504;
    // Without an answer, the matches from before stay on the screen.
    expect((await api.played(7)).matches).toEqual(read);
    expect(calls).toBe(2);

    // Asking for new data goes to Steam first, and then to what the API has.
    urls.length = 0;
    await api.played(7, true);
    expect(urls.map((url) => url.includes("force_refetch=true"))).toEqual([true, false]);
    status = 200;
    urls.length = 0;
    expect((await api.played(7, true)).at).toBe(clock);
    expect(urls).toHaveLength(1);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test("a period reads as short dates, in UTC", () => {
  const scope = { minBadge: 81, since: Date.UTC(2026, 10, 26) / 1000, until: Date.UTC(2026, 11, 24, 23, 59) / 1000 };
  expect(scopeText(assets, scope)).toMatch(/, Nov 26 to Dec 24$/);
  // A screen that already says the rank only needs the days, and any other rank is still named.
  expect(scopeText(assets, scope, 81)).toBe("Nov 26 to Dec 24");
  expect(scopeText(assets, scope, 91)).toBe(scopeText(assets, scope));
});
