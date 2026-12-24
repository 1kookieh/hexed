import { expect, test } from "vitest";
import { MAX_IMPORT_ATTEMPTS } from "../src/core/config.ts";
import { type MatchEvent, type MatchState, idle, nextBuild, nextState } from "../src/core/matchState.ts";
import type { BaseBuild, MatchBuild, Roster, StyleKey } from "../src/core/types.ts";

const ROSTER: Roster = { heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [2] };
const baseOf = (style: StyleKey): BaseBuild => ({
  heroId: 1,
  style: { key: style, name: style === "gun" ? "Gun" : "Spirit", gun: style === "gun" ? 1 : 0 },
  source: { kind: "computed" },
  path: { early: [], mid: [], late: [], hyper: [] },
  options: { early: [], mid: [], late: [] },
  situational: [],
  sell: [],
  missing: [],
  abilityOrder: [],
  core: [],
  sample: { wins: 1, matches: 2, minBadge: 81, since: 0, until: 1 },
  cleanup: [],
});
/** A match build of one style. The second style of the hero comes as `alt`. */
const build = (style: StyleKey, alt?: MatchBuild): MatchBuild => ({
  matchId: "7",
  heroId: ROSTER.heroId,
  enemies: ROSTER.enemies,
  laneEnemies: ROSTER.laneEnemies,
  base: baseOf(style),
  path: { early: [], mid: [], late: [], hyper: [] },
  options: { early: [], mid: [], late: [] },
  situational: [],
  sell: [],
  swaps: [],
  partial: false,
  scope: { minBadge: 81, since: 0, until: 1 },
  ...(alt ? { alt } : {}),
});
const gun = build("gun", build("other"));
const ok: MatchEvent = { type: "import-done", ok: true, reason: "" };
const failed: MatchEvent = { type: "import-done", ok: false, reason: "the game did not accept the build" };

/** Runs the events in order, one second apart. */
const play = (events: MatchEvent[], start: MatchState = idle): MatchState =>
  events.reduce((state, event, index) => nextState(state, event, index + 1), start);
const found: MatchEvent[] = [
  { type: "match-created", matchId: "7" },
  { type: "roster", matchId: "7", roster: ROSTER },
  { type: "calculating", matchId: "7" },
];
/** A match whose first build is ready to go to the game. */
const ready = (first: MatchBuild): MatchState => play([...found, { type: "built", build: first }]);
const halfway = (): MatchState => play([...found, { type: "built", build: gun }, ok]);

test("a hero with two styles is imported in two steps, and only the second one ends the match", () => {
  const first = ready(gun);
  expect(nextBuild(first)).toBe(gun);
  const middle = nextState(first, ok, 10);
  expect(middle).toMatchObject({ status: "ready", delivery: "none", isHalfway: true, wantedAt: null });
  expect(nextBuild(middle)).toBe(gun.alt);
  const last = nextState(middle, ok, 11);
  expect(last).toMatchObject({ status: "imported", delivery: "imported" });
});

test("a roster change is ignored while the second build is still to come", () => {
  const state = halfway();
  const changed: MatchEvent = { type: "roster", matchId: "7", roster: { ...ROSTER, enemies: [2, 3, 4, 5, 6, 8] } };
  expect(nextState(state, changed, 20)).toBe(state);
});

test("a second build that is refused is asked for again, and three refusals stop the match", () => {
  let state = nextState(halfway(), { type: "want-match" }, 20);
  expect(state.wantedAt).toBe(20);
  state = nextState(state, failed, 21);
  expect(state).toMatchObject({ isHalfway: true, delivery: "none", attempts: 1, wantedAt: null });
  expect(nextBuild(state)).toBe(gun.alt);
  for (let index = 1; index < MAX_IMPORT_ATTEMPTS; index++) state = nextState(state, failed, 30 + index);
  expect(state).toMatchObject({ delivery: "failed", attempts: MAX_IMPORT_ATTEMPTS, isHalfway: true });
});

test("a first build that is refused is retried, and it does not count as halfway", () => {
  const state = nextState(ready(gun), failed, 10);
  expect(state).toMatchObject({ isHalfway: false, delivery: "none", attempts: 1 });
  expect(nextBuild(state)).toBe(gun);
  expect(nextBuild(nextState(state, ok, 11))).toBe(gun.alt);
});

test("rebuild starts again from the first build, and forgets that it was halfway", () => {
  const state = nextState(halfway(), { type: "rebuild" }, 20);
  expect(state).toMatchObject({ status: "roster", build: null, delivery: "none", isHalfway: false, attempts: 0 });
});

test("reconnecting to the same match after it ended keeps the halfway state", () => {
  const ended = play([{ type: "match-destroyed", matchId: "7" }], halfway());
  expect(ended.status).toBe("ended");
  const back = nextState(ended, { type: "match-created", matchId: "7" }, 40);
  expect(back).toMatchObject({ status: "ready", isHalfway: true });
  expect(nextBuild(back)).toBe(gun.alt);
});

test("a restart after the first build is in the game asks for the second one", () => {
  // The saved match keeps the delivery, and the halfway state must come back with it.
  const restarted = play([
    { type: "match-created", matchId: "7" },
    { type: "restored", build: gun, delivery: "none", isHalfway: true },
  ]);
  expect(nextBuild(restarted)).toBe(gun.alt);
});
