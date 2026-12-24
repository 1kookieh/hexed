import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PROFILE_FORM } from "../src/core/config.ts";
import { type PlayedMatch, profileOf } from "../src/core/profile.ts";
import type { Assets } from "../src/core/types.ts";
import { scopeText } from "../src/core/view.ts";
import { createApi } from "../src/data/api.ts";
import { createClient } from "../src/data/client.ts";

const assets: Assets = { ranks: [{ tier: 8, name: "Oracle" }], heroes: [], items: [], abilities: [] };
const played = (matchId: number, change: Partial<PlayedMatch> = {}): PlayedMatch => ({
  ...{ matchId, heroId: 1, at: matchId * 1000, duration: 600, won: true, kills: 4, deaths: 2, assists: 6 },
  ...{ souls: 10_000, ranked: false, change: null },
  ...change,
});
const of = (matches: PlayedMatch[], badge: number | null = 85) => profileOf(assets, { person: null, badge, matches });

test("a match that did not count is in the list and in no number", () => {
  const profile = of([played(1), played(2, { won: false }), played(3, { won: null, kills: 90, souls: 900_000 })]);
  expect(profile.list.map(({ matchId }) => matchId)).toEqual([3, 2, 1]);
  expect(profile.form).toEqual({ wins: 1, matches: 2, kda: 5, soulsPerMinute: 1000, since: 1000 });
  expect(profile.heroes).toMatchObject([{ hero: { id: 1 }, matches: 2 }]);
});

test("the form uses the newest matches that counted, and the total uses all of them", () => {
  const old = Array.from({ length: 5 }, (_, index) => played(index + 1, { won: false }));
  const recent = Array.from({ length: PROFILE_FORM }, (_, index) => played(index + 10));
  const { form, all } = of([...old, ...recent, played(99, { won: null })]);
  expect(form).toMatchObject({ wins: PROFILE_FORM, matches: PROFILE_FORM });
  expect(all).toMatchObject({ wins: PROFILE_FORM, matches: PROFILE_FORM + 5 });
});

test("heroes go by matches, and a tie ends on the ID", () => {
  const { heroes } = of([
    played(1, { heroId: 7 }),
    played(2, { heroId: 3 }),
    played(3, { heroId: 9 }),
    played(4, { heroId: 9 }),
  ]);
  expect(heroes.map(({ hero }) => hero.id)).toEqual([9, 3, 7]);
});

test("no match that counted means no number, and no badge means no rank", () => {
  expect(of([played(1, { won: null })], null)).toMatchObject({ form: null, all: null, heroes: [], rank: null });
  expect(of([]).rank).toEqual({ name: "Oracle 5", image: null });
});

test("the match history counts only the normal mode, and is read again after ten minutes", async () => {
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
  let [clock, calls, status] = [Date.UTC(2026, 11, 24), 0, 200];
  try {
    const api = createApi(
      createClient({
        cacheDir: folder,
        now: () => clock,
        sleep: async () => undefined,
        fetch: async () => {
          calls++;
          return new Response(JSON.stringify(rows), { status });
        },
      }),
    );
    const read = await api.played(7);
    expect(read.map(({ matchId, won }) => [matchId, won])).toEqual([
      [1, true],
      [2, false],
      [3, true],
      [4, false],
      [5, null],
    ]);
    expect(read[1]).toMatchObject({ ranked: true, change: -12, souls: 30_000 });

    await api.played(7);
    expect(calls).toBe(1);
    clock += 11 * 60_000;
    status = 504;
    // Without an answer, the matches from before stay on the screen.
    expect(await api.played(7)).toEqual(read);
    expect(calls).toBe(2);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test("a period reads as short dates, in UTC", () => {
  const scope = { minBadge: 81, since: Date.UTC(2026, 10, 26) / 1000, until: Date.UTC(2026, 11, 24, 23, 59) / 1000 };
  expect(scopeText(assets, scope)).toMatch(/, Nov 26 to Dec 24$/);
});
