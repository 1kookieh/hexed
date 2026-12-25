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
  // Drawings that move stand still while the player is in another window, such as the game.
  const { dataset } = document.documentElement;
  const follow = (): void => void (document.hasFocus() ? delete dataset.away : (dataset.away = ""));
  follow();
  for (const event of ["focus", "blur"]) addEventListener(event, follow);
}
