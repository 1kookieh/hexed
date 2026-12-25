import type { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ windows: [] as FakeWindow[] }));
interface FakeWindow extends EventEmitter {
  url: string;
  isShown: boolean;
  isGone: boolean;
  webContents: object;
  destroy(): void;
}

vi.mock("electron", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  /** As in Electron, a window that is gone refuses every call. */
  class BrowserWindow extends Emitter {
    url = "";
    isShown = false;
    isGone = false;
    webContents = Object.assign(new Emitter(), { setWindowOpenHandler: () => undefined, send: () => undefined });
    constructor() {
      super();
      fake.windows.push(this as unknown as FakeWindow);
    }
    private use(): void {
      if (this.isGone) throw new TypeError("Object has been destroyed");
    }
    loadURL(url: string) {
      this.url = url;
      return Promise.resolve();
    }
    show() {
      this.use();
      this.isShown = true;
      this.emit("show");
      this.emit("focus");
    }
    showInactive() {
      this.use();
      this.isShown = true;
    }
    focus() {
      this.use();
      this.emit("focus");
    }
    isVisible() {
      this.use();
      return this.isShown;
    }
    isMinimized() {
      return false;
    }
    isDestroyed() {
      return this.isGone;
    }
    destroy() {
      this.use();
      this.isGone = true;
      this.emit("closed");
    }
  }
  class Tray extends Emitter {
    destroy() {
      return undefined;
    }
  }
  return { app: { isPackaged: true, quit: vi.fn() }, BrowserWindow, Tray, screen: {} };
});
const { createWindows } = await import("../src/main/windows.ts");

function open(hidden = false) {
  const windows = createWindows({ staysOpen: () => true }, { hidden, setup: false });
  const find = (isOpening: boolean) => fake.windows.find(({ url }) => url.endsWith("?opening") === isOpening);
  const main = find(false);
  if (!main) throw new Error("There is no main window");
  return { windows, main, opening: find(true) };
}
beforeEach(() => void fake.windows.splice(0));

it("shows the main window only when it is ready and the opening has ended", () => {
  const { windows, main, opening } = open();
  windows.enter();
  expect([main.isShown, opening?.isGone]).toEqual([false, false]);
  main.emit("ready-to-show");
  expect([main.isShown, opening?.isGone, windows.hasSkipped()]).toEqual([true, true, false]);
});

it("lets the player leave the opening, and remembers it", () => {
  const { windows, main, opening } = open();
  windows.open();
  expect(main.isShown).toBe(false);
  main.emit("ready-to-show");
  expect([main.isShown, opening?.isGone, windows.hasSkipped()]).toEqual([true, true, true]);
});

it("goes to the settings after the opening, when the tray asked for them during it", () => {
  const { windows, main } = open();
  const run = vi.fn(() => Promise.resolve());
  Object.assign(main.webContents, { executeJavaScript: run });
  windows.open("settings");
  expect(run).not.toHaveBeenCalled();
  main.emit("ready-to-show");
  expect(run).toHaveBeenCalledExactlyOnceWith('location.hash = "#settings"');
});

it("goes on when the opening is closed, before and after the main window is ready", () => {
  for (const isReady of [false, true]) {
    fake.windows.splice(0);
    const { windows, main, opening } = open();
    if (isReady) main.emit("ready-to-show");
    opening?.destroy();
    if (!isReady) main.emit("ready-to-show");
    expect([main.isShown, windows.hasSkipped()]).toEqual([true, true]);
    expect(() => windows.release()).not.toThrow();
  }
});

it("stays in the tray after a hidden start, until the player opens it", () => {
  const { windows, main, opening } = open(true);
  main.emit("ready-to-show");
  windows.enter();
  expect([main.isShown, opening, windows.isHidden()]).toEqual([false, undefined, true]);
  windows.open();
  expect([main.isShown, windows.hasSkipped()]).toEqual([true, false]);
});

it("comes up without the focus for a match, but never during the opening", () => {
  const { windows, main } = open(true);
  const focused = vi.fn();
  main.on("focus", focused);
  windows.reveal();
  expect(main.isShown).toBe(false);
  main.emit("ready-to-show");
  windows.reveal();
  expect(main.isShown).toBe(true);
  expect(focused).not.toHaveBeenCalled();
  fake.windows.splice(0);
  const early = open();
  early.windows.reveal();
  expect(early.main.isShown).toBe(false);
});

it("only lets the opening read the state and start actions", () => {
  const { windows, opening } = open();
  const page = opening?.webContents as Parameters<typeof windows.isAllowed>[0];
  expect((["state", "act", "profile"] as const).map((name) => windows.isAllowed(page, name))).toEqual([
    true,
    true,
    false,
  ]);
});
