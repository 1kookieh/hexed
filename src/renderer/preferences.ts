/** How the app looks for this player. It stays in the window: nothing else of the app needs it. */
import { useSyncExternalStore } from "react";

const DEFAULTS = { size: "100", contrast: "normal", calm: "no", theme: "" } as const;
export type Preference = keyof typeof DEFAULTS;
const listeners = new Set<() => void>();

const read = (name: Preference): string => localStorage.getItem(name) ?? DEFAULTS[name];

/** From the first of December to the sixth of January. */
export const isChristmas = (day: Date): boolean =>
  day.getMonth() === 11 || (day.getMonth() === 0 && day.getDate() <= 6);
/** Without a choice, the season decides. */
export const themeOf = (chosen: string, day: Date): string => chosen || (isChristmas(day) ? "christmas" : "classic");

export function applyPreferences(): void {
  const { dataset, style } = document.documentElement;
  dataset.contrast = read("contrast");
  dataset.theme = themeOf(read("theme"), new Date());
  if (read("calm") === "yes") dataset.calm = "";
  else delete dataset.calm;
  style.setProperty("zoom", `${read("size")}%`);
  for (const listener of listeners) listener();
}

export function setPreference(name: Preference, value: string): void {
  localStorage.setItem(name, value);
  applyPreferences();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const usePreference = (name: Preference): string => useSyncExternalStore(subscribe, () => read(name));
export const useTheme = (): string =>
  useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme ?? "classic");
