/** How the app looks for this player. The choices are in the settings of the app, like every other one. */
import { appState, bridge, onAppState } from "./bridge.ts";
import { isCalm, oldPreferences, themeOf } from "./look.ts";

export function applyPreferences(): void {
  const { settings, needsRestart } = appState();
  const { theme, textSize, strongContrast } = settings;
  const { dataset, style } = document.documentElement;
  dataset.contrast = strongContrast ? "strong" : "normal";
  dataset.theme = themeOf(theme, new Date());
  if (isCalm(settings, needsRestart)) dataset.calm = "";
  else delete dataset.calm;
  style.setProperty("zoom", `${textSize}%`);
}

export function keepPreferences(): void {
  applyPreferences();
  onAppState(applyPreferences);
  // The app stays open for days: the season can end meanwhile.
  addEventListener("focus", applyPreferences);
  void moveOldPreferences();
}

/** Versions up to 1.3.0 kept these in the window, where nothing else of the app could read them. */
async function moveOldPreferences(): Promise<void> {
  const settings = oldPreferences((name) => localStorage.getItem(name));
  if (Object.keys(settings).length > 0) {
    const { ok } = await bridge.act({ type: "settings", settings });
    if (!ok) return; // They stay in the window for the next start.
  }
  for (const name of ["theme", "size", "contrast", "calm", "heroes"]) localStorage.removeItem(name);
}
