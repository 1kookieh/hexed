import type { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  windows: [] as FakeWindow[],
  details: vi.fn(),
  balloon: vi.fn(),
  tray: null as unknown,
}));
const MINUTE = 60_000;
interface FakeWindow extends EventEmitter {
  url: string;
  isShown: boolean;
  isGone: boolean;
  webContents: object;
  destroy(): void;
  hide(): void;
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
      this.emit("show");
    }
    hide() {
      this.use();
      this.isShown = false;
      this.emit("hide");
    }
    focus() {
      this.use();
      this.emit("focus");
    }
    isVisible() {
      this.use();
      return this.isShown;
    }
    setAppDetails = fake.details;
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
    displayBalloon = fake.balloon;
    constructor() {
      super();
      fake.tray = this;
    }
    destroy() {
      return undefined;
    }
  }
  return { app: { isPackaged: true, quit: vi.fn() }, BrowserWindow, Tray, screen: {} };
});
const { createWindows } = await import("../src/main/windows.ts");

function open(hidden = false, portable: string | null = null) {
  const windows = createWindows({ staysOpen: () => true }, { hidden, setup: false, portable });
  const find = (isOpening: boolean) => fake.windows.find(({ url }) => url.endsWith("?opening") === isOpening);
  const main = find(false);
  if (!main) throw new Error("There is no main window");
  return { windows, main, opening: find(true) };
}
beforeEach(() => {
  fake.windows.splice(0);
  vi.clearAllMocks();
});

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

it("ends the page of a window that stays closed, and loads it again when it is opened", () => {
  vi.useFakeTimers();
  try {
    const { windows, main } = open(true);
    const page = main.webContents as EventEmitter;
    const calls: string[] = [];
    Object.assign(page, {
      forcefullyCrashRenderer: () => {
        calls.push("end");
        setTimeout(() => page.emit("render-process-gone", {}, { reason: "killed" }), 0);
      },
      reload: () => calls.push("load"),
    });
    main.emit("ready-to-show");
    vi.advanceTimersByTime(6 * MINUTE);
    expect(calls).toEqual(["end"]);

    windows.open();
    expect([calls, main.isShown]).toEqual([["end", "load"], false]);
    page.emit("did-stop-loading");
    expect([main.isShown, windows.isHidden()]).toEqual([true, false]);

    // Closed for a short time, it stays as it was.
    main.hide();
    vi.advanceTimersByTime(MINUTE / 2);
    windows.open();
    vi.advanceTimersByTime(10 * MINUTE);
    expect([calls.length, main.isShown]).toEqual([2, true]);

    // For a match, it comes back without the focus.
    main.hide();
    vi.advanceTimersByTime(6 * MINUTE);
    const focused = vi.fn();
    main.on("focus", focused);
    windows.reveal();
    windows.reveal();
    expect(calls).toEqual(["end", "load", "end", "load"]);
    page.emit("did-stop-loading");
    expect([main.isShown, focused.mock.calls.length]).toEqual([true, 0]);

    // The menu of the tray asks for the settings while the page is gone.
    main.hide();
    vi.advanceTimersByTime(6 * MINUTE);
    const run = vi.fn(() => Promise.resolve());
    Object.assign(page, { executeJavaScript: run });
    windows.open("settings");
    expect(run).not.toHaveBeenCalled();
    page.emit("did-stop-loading");
    expect([main.isShown, run.mock.calls.length]).toEqual([true, 1]);

    // A page that crashes by itself still opens again.
    page.emit("render-process-gone", {}, { reason: "crashed" });
    vi.advanceTimersByTime(0);
    expect(calls).toHaveLength(7);
  } finally {
    vi.useRealTimers();
  }
});

it("notifies from the tray, and what is pinned to the taskbar is the file of the portable version", () => {
  open();
  expect(fake.details).not.toHaveBeenCalled();
  fake.windows.splice(0);
  const { windows, main } = open(false, "D:\\Games\\Hexed portable.exe");
  expect(fake.details).toHaveBeenCalledTimes(2); // The opening too: it is the first one in the taskbar.
  expect(fake.details).toHaveBeenCalledWith(
    expect.objectContaining({ relaunchCommand: '"D:\\Games\\Hexed portable.exe"', relaunchDisplayName: "Hexed" }),
  );
  main.emit("ready-to-show");
  windows.notify({ title: "Haze", body: "Ready.", silent: true });
  expect(fake.balloon).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Haze", content: "Ready.", noSound: true }),
  );
  (fake.tray as EventEmitter).emit("balloon-click");
  expect(main.isShown).toBe(true);
});
