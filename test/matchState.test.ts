import { expect, test } from "vitest";
import { MAX_IMPORT_ATTEMPTS } from "../src/core/config.ts";
import {
  type MatchEvent,
  type MatchState,
  NOT_IN_LIST,
  STORE_CLOSED,
  idle,
  nextState,
  shouldPaste,
} from "../src/core/matchState.ts";
import type { BaseBuild, MatchBuild, Roster, StyleKey } from "../src/core/types.ts";

const ROSTER: Roster = { heroId: 1, enemies: [2, 3, 4, 5, 6, 7], laneEnemies: [2] };
const NAMES: Record<StyleKey, "Gun" | "Spirit" | "Melee" | "Tank" | "Support"> = {
  gun: "Gun",
  spirit: "Spirit",
  melee: "Melee",
  tank: "Tank",
  support: "Support",
};
const baseOf = (style: StyleKey): BaseBuild => ({
  heroId: 1,
  style: { key: style, name: NAMES[style] },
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
const build = (style: StyleKey): MatchBuild => ({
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
});
const spirit = build("spirit");
const gun = build("gun");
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
const ready = (): MatchState => play([...found, { type: "built", build: gun }]);

test("a match gets one build, and the answer of the game ends the import", () => {
  const state = nextState(ready(), ok, 10);
  expect(state).toMatchObject({ status: "imported", delivery: "imported", build: gun });
  expect(nextState(state, failed, 11)).toBe(state);
});

test("a refused build is asked for again, and three refusals stop the match", () => {
  let state = nextState(ready(), { type: "want-match" }, 20);
  expect(state.wantedAt).toBe(20);
  state = nextState(state, failed, 21);
  expect(state).toMatchObject({ delivery: "none", attempts: 1, wantedAt: null });
  for (let index = 1; index < MAX_IMPORT_ATTEMPTS; index++) state = nextState(state, failed, 30 + index);
  expect(state).toMatchObject({ delivery: "failed", attempts: MAX_IMPORT_ATTEMPTS });
});

test("a build open in the store that is not in the list uses up no attempt, however often the store opens", () => {
  const refused: MatchEvent = { type: "import-done", ok: false, reason: NOT_IN_LIST };
  const state = play(
    Array.from({ length: 10 }, () => refused),
    ready(),
  );
  expect(state).toMatchObject({ delivery: "none", attempts: 0, error: NOT_IN_LIST });
  expect(shouldPaste(nextState(state, { type: "want-match" }, 50), 51)).toBe(true);
});

test("a store closed in the middle of the import uses up no attempt", () => {
  const closed: MatchEvent = { type: "import-done", ok: false, reason: STORE_CLOSED };
  expect(play([closed, closed, closed, closed], ready())).toMatchObject({ delivery: "none", attempts: 0 });
});

test("a build copied by hand still goes in by itself when the store asks for it", () => {
  const copied = play([failed, failed, failed, { type: "copied" }, { type: "want-match" }], ready());
  expect(copied).toMatchObject({ delivery: "copied", attempts: 0 });
  expect(shouldPaste(copied, copied.wantedAt ?? 0)).toBe(true);
  expect(nextState(copied, failed, 60)).toMatchObject({ delivery: "copied", attempts: 1 });
  expect(play([failed, failed, failed], copied).delivery).toBe("failed");
  expect(nextState(copied, ok, 60)).toMatchObject({ status: "imported", delivery: "imported" });
});

test("another build can take the place of one that is already in the game", () => {
  const imported = nextState(ready(), ok, 10);
  const changed: MatchEvent = { type: "roster", matchId: "7", roster: { ...ROSTER, enemies: [2, 3, 4, 5, 6, 8] } };
  expect(nextState(imported, changed, 11)).toBe(imported); // Only the player changes it.
  const again = nextState(imported, { type: "rebuild" }, 12);
  expect(again).toMatchObject({ status: "roster", build: null, delivery: "none", attempts: 0, wantedAt: null });
  const second = play(
    [
      { type: "calculating", matchId: "7" },
      { type: "built", build: spirit },
    ],
    again,
  );
  expect(second).toMatchObject({ status: "ready", delivery: "none", build: spirit });
  expect(nextState(second, ok, 20)).toMatchObject({ status: "imported", build: spirit });
});

test("a build made for the last choice is dropped when it arrives late", () => {
  const calculating = play(found);
  const again = nextState(calculating, { type: "rebuild" }, 10);
  expect(nextState(again, { type: "built", build: gun }, 11)).toBe(again);
});

test("reconnecting to the same match after it ended keeps what the game has", () => {
  const ended = play([{ type: "match-destroyed", matchId: "7" }], nextState(ready(), ok, 10));
  expect(ended.status).toBe("ended");
  const back = nextState(ended, { type: "match-created", matchId: "7" }, 40);
  expect(back).toMatchObject({ status: "imported", build: gun });
});
