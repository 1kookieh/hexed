import { expect, it, vi } from "vitest";
import { idle, type MatchState } from "../src/core/matchState.ts";
import type { Activity, MatchMode } from "../src/core/presence.ts";
import { createTeller } from "../src/main/presence.ts";
import type { CoreState } from "../src/main/orchestrator.ts";

const ME = 7;
const heroes = [
  { id: 1, className: "hero_viper", name: "Vyper", image: "https://x/viper.webp", hideout: "Coiled Up" },
  { id: 2, className: "hero_atlas", name: "Abrams", image: null },
  { id: 13, className: "hero_haze", name: "Haze", image: "https://x/haze.webp", hideout: "Asleep" },
];
const HIDEOUT = [
  '[Client] Map: "dl_hideout"',
  "[Server] Created physics for dl_hideout",
  "[Server] Loaded hero 1/hero_viper",
];
const LOBBY = "Lobby 900001 for Match 42 created";

function start() {
  const shown: (Activity | null)[] = [];
  const setup = {
    on: true,
    open: true,
    mode: vi.fn<(id: string) => Promise<MatchMode | null>>(() => Promise.resolve("ranked")),
  };
  const teller = createTeller({
    discord: {
      show: (activity) => void shown.push(activity),
      isReady: () => setup.open,
      stop: () => Promise.resolve(),
    },
    now: () => 1000,
    isOn: () => setup.on,
    modeOf: (id) => setup.mode(id),
  });
  const update = (more: { [K in keyof CoreState]?: unknown } = {}): Activity | null | undefined => {
    teller.update({
      gameRunning: true,
      paused: false,
      players: null,
      match: idle,
      assets: { heroes },
      ...more,
    } as CoreState);
    return shown.at(-1);
  };
  const read = (lines: string[], at = 100): void => lines.forEach((line) => teller.line(line, at, ME));
  return { teller, update, read, setup };
}

it("shows the game only while it runs", () => {
  const { update, read } = start();
  read(HIDEOUT);
  expect(update({ gameRunning: false })).toBeNull();
  // The log was of a game that is closed: the next one begins in the menu.
  expect(update()).toEqual({ details: "Main Menu", since: 1000 });
  read(HIDEOUT, 5000);
  expect(update()).toMatchObject({ details: "Coiled Up", since: 5000, picture: { name: "Vyper" } });
  expect(update({ gameRunning: false })).toBeNull();
  expect(update()).toMatchObject({ details: "Main Menu" });
});

it("begins in the middle of a game with what the log says", () => {
  const { update, read } = start();
  // Without a time of its own, the first line gets the time of now.
  read(["Build 1"], 900);
  read(HIDEOUT, 100);
  expect(update()).toMatchObject({ details: "Coiled Up", since: 100 });
});

it("shows the new hero right after a change in the Hideout", () => {
  const { update, read } = start();
  read(HIDEOUT);
  expect(update()).toMatchObject({ details: "Coiled Up", picture: { name: "Vyper" } });
  read(["[Server] Loaded hero 2/hero_viper", "[Server] Loaded hero 1/hero_haze"], 200);
  expect(update()).toMatchObject({ details: "Asleep", since: 100, picture: { name: "Haze" } });
});

it("starts again with a new log", () => {
  const { update, read, teller } = start();
  read(HIDEOUT);
  teller.restarted();
  expect(update()).toMatchObject({ details: "Main Menu" });
});

it("shows nothing while it is off or Hexed is paused, and goes on after", () => {
  const { update, read, setup } = start();
  read(HIDEOUT);
  expect(update({ paused: true })).toBeNull();
  setup.on = false;
  expect(update()).toBeNull();
  setup.on = true;
  expect(update()).toMatchObject({ details: "Coiled Up", since: 100 });
});

it("asks the mode once, after the teams, and never for another match", async () => {
  const { update, read, setup } = start();
  read([...HIDEOUT, LOBBY]);
  const matchId = "42";
  const match = { ...idle, matchId, status: "found", roster: null } as unknown as MatchState;
  const teams = { players: [{}], match: { ...match, roster: { heroId: 2, enemies: [], laneEnemies: [] } } };
  expect(update({ match })).toMatchObject({ details: "In a Match" });
  // With Discord closed nobody would see the answer.
  setup.open = false;
  update(teams);
  expect(setup.mode).not.toHaveBeenCalled();
  setup.open = true;
  expect(update(teams)).toMatchObject({ details: "Deadlock: Abrams" });
  await Promise.resolve();
  expect(update(teams)).toMatchObject({ details: "Ranked: Abrams" });
  update(teams);
  expect(setup.mode.mock.calls).toEqual([[matchId]]);
  // The hero of a match that the log no longer names is not the one of this match.
  expect(update({ ...teams, match: { ...teams.match, matchId: "41" } })).toMatchObject({ details: "Ranked" });
  read(["Lobby 900002 for Match 43 created"], 200);
  expect(update()).toMatchObject({ details: "In a Match" });
});

it("keeps the match without a name when the mode does not come", async () => {
  const { update, read, setup } = start();
  setup.mode = vi.fn(() => Promise.reject(new Error("offline")));
  read([...HIDEOUT, LOBBY]);
  const match = { ...idle, matchId: "42", roster: { heroId: 1, enemies: [], laneEnemies: [] } };
  update({ match, players: [{}] });
  await Promise.resolve();
  expect(update({ match, players: [{}] })).toMatchObject({ details: "Deadlock: Vyper" });
  expect(setup.mode).toHaveBeenCalledTimes(1);
});
