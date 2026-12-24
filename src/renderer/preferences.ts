/** How the app looks for this player. The choices are in the settings of the app, like every other one. */
import { appState, onAppState } from "./bridge.ts";
import { isCalm, themeOf } from "./look.ts";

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
}
