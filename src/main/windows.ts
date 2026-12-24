/** Main window and tray. They only show the state. */
import { join } from "node:path";
import { app, BrowserWindow, Menu, nativeImage, Tray } from "electron";
import { type AppState, STATE_CHANNEL } from "../core/contract.ts";

/** The first launch is a small window, like the last step of the installer. */
const SIZE = { app: { width: 1280, height: 820 }, setup: { width: 480, height: 650 } };
const COLORS = { background: "#000000", text: "#f4f1ea" };
const resource = (name: string): string => join(import.meta.dirname, "../../resources", name);

function load(window: BrowserWindow, sample: boolean): void {
  // Our page never navigate and never open windows.
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void window.loadURL(`${devUrl}/index.html${sample ? "?sample" : ""}`);
  else void window.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

const preferences = (sample: boolean) => ({
  // Without the preload, the page shows the sample data.
  ...(sample ? {} : { preload: join(import.meta.dirname, "../preload/preload.cjs") }),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
});

function createMain(sample: boolean): BrowserWindow {
  const window = new BrowserWindow({
    ...SIZE.app,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: COLORS.background,
    title: "Hexed",
    icon: resource("icon.png"),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: COLORS.text, height: 54 },
    webPreferences: preferences(sample),
  });
  load(window, sample);
  return window;
}

/** The window with sample data. Nothing else of the app runs. */
export function openSample(): void {
  const main = createMain(true);
  main.once("ready-to-show", () => main.show());
  main.on("closed", () => app.quit());
}

export interface WindowsDeps {
  setPaused(on: boolean): void;
  /** Closing the window only hides it. */
  staysOpen(): boolean;
}

export interface Windows {
  readonly main: BrowserWindow;
  open(): void;
  apply(state: AppState): void;
  /** After this, closing a window really closes it. */
  release(): void;
}

export function createWindows(deps: WindowsDeps, options: { hidden: boolean; setup: boolean }): Windows {
  let quitting = false;
  const main = createMain(false);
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
  if (!options.hidden) main.once("ready-to-show", () => main.show());
  main.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (deps.staysOpen()) main.hide();
    else app.quit();
  });

  const tray = new Tray(nativeImage.createFromPath(resource("tray.png")));
  const open = (): void => {
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  };
  tray.on("click", open);

  // A hidden window gets nothing, and the last state when it comes back.
  let latest: AppState | null = null;
  const send = (): void => {
    if (latest && !main.isDestroyed()) main.webContents.send(STATE_CHANNEL, latest);
    latest = null;
  };
  main.on("show", send);
  main.on("restore", send);

  let menuFor: boolean | null = null;
  let tip = "";

  return {
    main,
    open,
    apply(state) {
      fit(!state.setup.done);
      latest = state;
      if (!main.isDestroyed() && main.isVisible() && !main.isMinimized()) send();
      if (tip !== state.status) {
        tip = state.status;
        tray.setToolTip(`Hexed\n${tip}`.slice(0, 127)); // Windows cuts it there.
      }
      if (menuFor !== state.paused) {
        menuFor = state.paused;
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: "Open", click: open },
            {
              label: "Pause",
              type: "checkbox",
              checked: state.paused,
              click: ({ checked }) => deps.setPaused(checked),
            },
            { type: "separator" },
            { label: "Quit", click: () => app.quit() },
          ]),
        );
      }
    },
    release() {
      quitting = true;
      tray.destroy();
    },
  };
}
