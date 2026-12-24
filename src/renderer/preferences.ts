/** How the app looks for this player. It stays in the window: nothing else of the app needs it. */
import { useSyncExternalStore } from "react";

const DEFAULTS = { size: "100", contrast: "normal", calm: "no" } as const;
export type Preference = keyof typeof DEFAULTS;
const listeners = new Set<() => void>();

const read = (name: Preference): string => localStorage.getItem(name) ?? DEFAULTS[name];

export function applyPreferences(): void {
  const { dataset, style } = document.documentElement;
  dataset.contrast = read("contrast");
  if (read("calm") === "yes") dataset.calm = "";
  else delete dataset.calm;
  style.setProperty("zoom", `${read("size")}%`);
}

export function setPreference(name: Preference, value: string): void {
  localStorage.setItem(name, value);
  applyPreferences();
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const usePreference = (name: Preference): string => useSyncExternalStore(subscribe, () => read(name));
