/** Main window and tray. They only show the state. */
import { join } from "node:path";
import { app, BrowserWindow, screen, Tray, type WebContents } from "electron";
import { WINDOWS_ID } from "./edition.ts";
import { PAGES_URL } from "./pages.ts";
import { type CallName, STATE_CHANNEL } from "../core/channels.ts";
import type { AppState } from "../core/contract.ts";

/** The first launch is a small window, like the last step of the installer. */
const SIZE = {
  app: { width: 1280, height: 820 },
  setup: { width: 540, height: 820 },
  opening: { width: 320, height: 360 },
};
const COLORS = { background: "#000000", menu: "#0b0a10" };
/** Between the menu of the tray and the edges of the screen. */
const MENU_GAP = 8;
const MENU_WAIT_MS = 5000;
const ICON = "icon.ico";
const resource = (name: string): string => join(import.meta.dirname, "../../resources", name);

function load(window: BrowserWindow, search: "" | "sample" | "tray" | "opening"): void {
  // Our page never navigate and never open windows.
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void window.loadURL(`${devUrl}/index.html${search && `?${search}`}`);
  else void window.loadURL(`${PAGES_URL}${search && `?${search}`}`);
}

const preferences = (sample: boolean) => ({
  // Without the preload, the page shows the sample data.
  ...(sample ? {} : { preload: join(import.meta.dirname, "../preload/preload.cjs") }),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
});

const CRASH_AGAIN_MS = 10_000;
/** A window that stays closed for this long gives its memory back, 100 to 200 MB. */
const SLEEP_MS = 60_000;

function createMain(sample: boolean, isAsleep = () => false, onCrash?: () => void): BrowserWindow {
  const window = new BrowserWindow({
    ...SIZE.app,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: COLORS.background,
    title: "Hexed",
    icon: resource(ICON),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    webPreferences: preferences(sample),
  });
  load(window, sample ? "sample" : "");
  // The page can crash, as with a bad graphics driver. It opens again, at most once in this time.
  let crashedAt = 0;
  window.webContents.on("render-process-gone", (_event, { reason }) => {
    if (reason === "clean-exit" || isAsleep()) return;
    onCrash?.();
    const wait = Math.max(0, crashedAt + CRASH_AGAIN_MS - Date.now());
    crashedAt = Date.now() + wait;
    setTimeout(() => window.isDestroyed() || window.webContents.reload(), wait);
  });
  return window;
}

function createOpening(): BrowserWindow {
  const window = new BrowserWindow({
    ...SIZE.opening,
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: COLORS.background,
    title: "Hexed",
    icon: resource(ICON),
    webPreferences: preferences(false),
  });
  load(window, "opening");
  window.once("ready-to-show", () => window.show());
  return window;
}

/** The window with sample data. Nothing else of the app runs. */
export function openSample(): void {
  const main = createMain(true);
  main.once("ready-to-show", () => main.show());
  main.on("closed", () => app.quit());
}

export interface WindowsDeps {
  /** Closing the window only hides it. */
  staysOpen(): boolean;
  /** Called on unexpected renderer crashes (excludes clean exit and tray sleep). */
  onCrash?(): void;
}

export interface Windows {
  readonly main: BrowserWindow;
  open(place?: "settings"): void;
  /** Shows the window and leaves the focus where it is, because the player is in the game. */
  reveal(): void;
  /** The small opening leaves and the main window comes. */
  enter(): void;
  /** True for a player who left the opening before it ended. */
  hasSkipped(): boolean;
  isHidden(): boolean;
  /** The buttons of the main window. */
  control(step: "minimize" | "maximize" | "close"): void;
  /** Which page may ask what. The menu of the tray only shows the state and starts actions. */
  isAllowed(page: WebContents, name: CallName): boolean;
  apply(state: AppState): void;
  /** A notification of the icon in the tray, which needs no shortcut in the Start menu. */
  notify(note: { title: string; body: string; silent: boolean }): void;
  /** After this, closing a window really closes it. */
  release(): void;
}

export function createWindows(
  deps: WindowsDeps,
  options: { hidden: boolean; setup: boolean; /** The file of the portable version. */ portable: string | null },
): Windows {
  let quitting = false;
  let isAsleep = false;
  const main = createMain(false, () => isAsleep, deps.onCrash);
  let isSetup = false;
  const fit = (setup: boolean): void => {
    if (setup === isSetup || main.isDestroyed()) return;
    isSetup = setup;
    if (main.isMaximized()) main.unmaximize();
    const { width, height } = SIZE[setup ? "setup" : "app"];
    if (setup) main.setMinimumSize(width, 560);
    else main.setMinimumSize(980, 640);
    main.setMaximizable(!setup);
    main.setSize(width, height);
    main.center();
  };
  fit(options.setup);
  // The opening shows first, while the main window loads behind it.
  let opening = options.hidden ? null : createOpening();
  // What the player pins to the taskbar has to be this file, and not the program in its temporary folder.
  if (options.portable)
    for (const window of [main, opening])
      window?.setAppDetails({
        appId: WINDOWS_ID,
        appIconPath: options.portable,
        relaunchCommand: `"${options.portable}"`,
        relaunchDisplayName: "Hexed",
      });
  let isWanted = false;
  let isReady = false;
  let hasSkipped = false;
  const swap = (): void => {
    if (!isReady || !isWanted) return;
    main.show();
    main.focus();
    const small = opening;
    opening = null;
    small?.destroy();
  };
  /** The player did not wait for the opening. */
  const skip = (): void => {
    if (opening) hasSkipped = true;
    isWanted = true;
    swap();
  };
  opening?.on("closed", () => {
    if (!opening || quitting) return;
    opening = null; // Already gone, so nothing may close it again.
    hasSkipped = true;
    isWanted = true;
    swap();
  });
  let nap: NodeJS.Timeout | undefined;
  /** Ends the page of a closed window. The window stays, with its place and its address. */
  const rest = (): void => {
    clearTimeout(nap);
    nap = setTimeout(() => {
      if (quitting || main.isDestroyed() || main.isVisible() || !isReady) return;
      isAsleep = true;
      isReady = false;
      isWanted = false;
      main.webContents.forcefullyCrashRenderer();
    }, SLEEP_MS);
  };
  const wake = (then?: () => void): void => {
    if (!isAsleep) return;
    isAsleep = false;
    // Also after a load that failed: a window that never comes back would be worse.
    main.webContents.once("did-stop-loading", () => {
      isReady = true;
      swap();
      then?.();
    });
    main.webContents.reload();
  };
  main.on("hide", rest);
  main.on("show", () => clearTimeout(nap));
  main.once("ready-to-show", () => {
    isReady = true;
    swap();
    if (options.hidden && !isWanted) rest();
  });
  main.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (deps.staysOpen()) main.hide();
    else app.quit();
  });

  const tray = new Tray(resource(ICON));
  const open = (place?: "settings"): void => {
    const go = (): void => {
      if (place) void main.webContents.executeJavaScript(`location.hash = "#${place}"`);
    };
    if (opening || !isReady) {
      if (place) main.once("show", go);
      wake();
      return skip();
    }
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    go();
  };
  tray.on("click", () => open());
  tray.on("balloon-click", () => open());

  let menu: BrowserWindow | null = null;
  /** Made on each opening: a hidden window would hold memory all day. */
  async function openMenu(): Promise<void> {
    menu?.destroy();
    const { x, y } = screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint({ x, y }).workArea;
    const window = new BrowserWindow({
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: COLORS.menu,
      title: "Hexed",
      webPreferences: preferences(false),
    });
    menu = window;
    window.on("blur", () => window.close());
    window.on("closed", () => {
      if (menu === window) menu = null;
    });
    load(window, "tray");
    // The page says how large it is, with the text size of the player.
    const size = (await window.webContents
      .executeJavaScript(
        `new Promise((done, fail) => {
      setTimeout(() => fail(new Error("The menu did not load")), ${MENU_WAIT_MS});
      const look = () => {
        const box = document.querySelector(".tray")?.getBoundingClientRect();
        if (box) done([Math.ceil(box.right), Math.ceil(box.bottom)]);
        else setTimeout(look, 10);
      };
      look();
    })`,
      )
      .catch(() => null)) as [number, number] | null;
    if (window.isDestroyed()) return;
    if (!size) return window.destroy();
    const [width, height] = size;
    const within = (at: number, start: number, end: number): number =>
      Math.round(Math.max(start + MENU_GAP, Math.min(at, end - MENU_GAP)));
    window.setBounds({
      x: within(x - width / 2, area.x, area.x + area.width - width),
      y: within(y - height, area.y, area.y + area.height - height),
      width,
      height,
    });
    window.show();
    window.focus();
  }
  // Closing it while it loads ends the question about its size.
  tray.on("right-click", () => void openMenu());

  // A hidden window gets nothing, and the last state when it comes back.
  let latest: AppState | null = null;
  const send = (): void => {
    if (latest && !main.isDestroyed()) main.webContents.send(STATE_CHANNEL, latest);
    latest = null;
  };
  main.on("show", send);
  main.on("restore", send);

  let tip = "";

  return {
    main,
    open,
    reveal() {
      if (isAsleep) wake(() => main.isVisible() || main.showInactive());
      else if (!opening && isReady) main.showInactive();
    },
    enter() {
      if (!opening) return;
      isWanted = true;
      swap();
    },
    hasSkipped: () => hasSkipped,
    isHidden: () => !main.isVisible() && !opening,
    control(step) {
      if (step === "close") main.close();
      else if (step === "minimize") main.minimize();
      else if (main.isMaximized()) main.unmaximize();
      else main.maximize();
    },
    isAllowed: (page, name) =>
      (!main.isDestroyed() && page === main.webContents) ||
      ((name === "state" || name === "act") &&
        [menu, opening].some((small) => small && !small.isDestroyed() && page === small.webContents)),
    apply(state) {
      fit(!state.setup.done);
      latest = state;
      if (!main.isDestroyed() && main.isVisible() && !main.isMinimized()) send();
      for (const small of [menu, opening])
        if (small && !small.isDestroyed()) small.webContents.send(STATE_CHANNEL, state);
      if (tip !== state.status) {
        tip = state.status;
        tray.setToolTip(`Hexed\n${tip}`.slice(0, 127)); // Windows cuts it there.
      }
    },
    notify({ title, body, silent }) {
      tray.displayBalloon({ title, content: body, noSound: silent, icon: resource(ICON) });
    },
    release() {
      quitting = true;
      clearTimeout(nap);
      menu?.destroy();
      opening?.destroy();
      tray.destroy();
    },
  };
}
