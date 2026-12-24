/** What the choices of the player mean. No window here, so that the tests can use it. */
import type { Settings } from "../core/contract.ts";

type Theme = "christmas" | "classic";

/** From the first of December to the sixth of January. */
const isChristmas = (day: Date): boolean => day.getMonth() === 11 || (day.getMonth() === 0 && day.getDate() <= 6);
export const themeOf = (chosen: Settings["theme"], day: Date): Theme =>
  chosen === "season" ? (isChristmas(day) ? "christmas" : "classic") : chosen;

/**
 * Without the graphics card the processor draws every frame, and the game needs it. So the snow and the moves stop.
 * The choice counts from the next start, and until then the window is still the old one.
 */
export const isCalm = (settings: Settings, needsRestart: boolean): boolean =>
  settings.hardwareAcceleration === needsRestart;

/** Versions up to 1.3.0 kept these in the window, where nothing else of the app could read them. */
export function oldPreferences(read: (name: string) => string | null): Partial<Settings> {
  const [theme, size] = [read("theme"), Number(read("size"))];
  return {
    ...(theme === "christmas" || theme === "classic" ? { theme } : {}),
    ...(size === 112 || size === 125 ? { textSize: size } : {}),
    ...(read("contrast") === "strong" ? { strongContrast: true } : {}),
    ...(read("heroes") === "table" ? { heroesTable: true } : {}),
  };
}
