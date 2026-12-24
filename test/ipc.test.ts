import { expect, test, vi } from "vitest";
import { type Handlers, registerIpc } from "../src/main/ipc.ts";

type Listener = (event: unknown, request: unknown) => Promise<unknown>;
const listeners = vi.hoisted(() => new Map<string, unknown>());
vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, listener: unknown) => listeners.set(channel, listener) },
}));

/** A window, with its own page as the only frame. */
const sender = (): { mainFrame: object } => ({ mainFrame: {} });
const [main, stranger] = [sender(), sender()];

const act = vi.fn((): Promise<string> => Promise.resolve("Done"));
const handlers = {
  state: () => "state",
  hero: () => Promise.resolve(null),
  history: () => [],
  past: () => null,
  backups: () => Promise.resolve([]),
  profile: (request: unknown) => Promise.resolve(request),
  players: (text: string) => Promise.resolve(text),
  act,
} as unknown as Handlers;
registerIpc(handlers, (page) => (page as unknown) === main);

function call(from: { mainFrame: object }, name: string, request?: unknown, frame: object = from.mainFrame) {
  const channel = [...listeners.keys()].find((key) => key.endsWith(name));
  const listener = listeners.get(channel ?? "") as Listener;
  return listener({ sender: from, senderFrame: frame }, request);
}

test("a page that is not ours, or a frame inside ours, gets nothing", async () => {
  await expect(call(stranger, "state")).rejects.toThrow("Not allowed");
  await expect(call(main, "state", undefined, {})).rejects.toThrow("Not allowed");
  await expect(call(main, "state")).resolves.toBe("state");
});

test("a wrong value never reaches the app", async () => {
  act.mockClear();
  await expect(call(main, "act", { type: "restore", id: "../settings.json" })).resolves.toMatchObject({ ok: false });
  await expect(call(main, "act", { type: "copy-community", buildId: "1" })).resolves.toMatchObject({ ok: false });
  await expect(call(main, "hero", "16; drop")).rejects.toThrow();
  await expect(call(main, "profile", { accountId: "1/../2" })).rejects.toThrow();
  await expect(call(main, "players", " a ")).rejects.toThrow();
  await expect(call(main, "players", "a".repeat(81))).rejects.toThrow();
  expect(act).not.toHaveBeenCalled();
});

test("a search arrives without spaces around it, and a profile without a request is the own one", async () => {
  await expect(call(main, "players", " owl ")).resolves.toBe("owl");
  await expect(call(main, "profile")).resolves.toEqual({});
});
