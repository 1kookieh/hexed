import { expect, it, vi } from "vitest";
import { type MatchState, idle } from "../src/core/matchState.ts";
import type { MatchBuild } from "../src/core/types.ts";
import { createAnnouncer } from "../src/main/announce.ts";

const MINUTE = 60_000;
const ready = (more: Partial<MatchState> = {}): MatchState => ({
  ...idle,
  status: "ready",
  matchId: "1",
  build: {} as MatchBuild,
  ...more,
});
function start(options: { notify?: boolean; notifySound?: boolean; showOnMatch?: boolean } = {}) {
  const reveal = vi.fn();
  const notify = vi.fn();
  const settings = { notify: true, notifySound: true, showOnMatch: false, ...options };
  const announce = createAnnouncer({ now: () => 60 * MINUTE, settings: () => settings, reveal, notify });
  return { reveal, notify, settings, announce };
}

it("says once per match that the build is ready", () => {
  const { announce, notify, reveal } = start();
  announce(ready({ build: null }), 60 * MINUTE);
  announce(ready({ matchId: null }), 60 * MINUTE);
  expect(notify).not.toHaveBeenCalled();
  announce(ready(), 60 * MINUTE);
  announce(ready({ attempts: 1 }), 60 * MINUTE);
  expect(notify.mock.calls).toEqual([[{ silent: false }]]);
  announce(ready({ matchId: "2" }), 60 * MINUTE);
  expect(notify).toHaveBeenCalledTimes(2);
  expect(reveal).not.toHaveBeenCalled();
});

it("follows each setting alone, also when it changes with the app open", () => {
  const { announce, notify, reveal, settings } = start({ notify: false, showOnMatch: true });
  announce(ready(), 60 * MINUTE);
  expect([notify.mock.calls.length, reveal.mock.calls.length]).toEqual([0, 1]);
  Object.assign(settings, { notify: true, notifySound: false, showOnMatch: false });
  announce(ready({ matchId: "2" }), 60 * MINUTE);
  expect([notify.mock.calls, reveal.mock.calls.length]).toEqual([[[{ silent: true }]], 1]);
});

it("stays quiet about a match that ended or started long before the app", () => {
  const { announce, notify, reveal } = start({ showOnMatch: true });
  announce(ready({ status: "ended" }), 60 * MINUTE);
  announce(ready({ matchId: "2" }), 49 * MINUTE);
  announce(ready({ matchId: "2" }), 60 * MINUTE);
  expect([notify.mock.calls.length, reveal.mock.calls.length]).toEqual([0, 0]);
});
