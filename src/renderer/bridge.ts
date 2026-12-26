/** The only door of the screens to the rest of the app. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Action, ActionResult, AppState, Bridge } from "../core/contract.ts";
import { t } from "../core/text.ts";

declare global {
  interface Window {
    hexed?: Bridge;
  }
}

async function open(): Promise<Bridge> {
  if (window.hexed) return window.hexed;
  // Sample data never goes into the installed app.
  if (import.meta.env.DEV || import.meta.env.MODE === "sample")
    return (await import("./sample/bridge.ts")).openSample();
  throw new Error("The window opened without its connection to the app");
}

export const bridge = await open();
let current = await bridge.state();
const listeners = new Set<() => void>();
bridge.onState((next) => {
  current = next;
  for (const listener of listeners) listener();
});
export const appState = (): AppState => current;
export const onAppState = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useAppState = (): AppState => useSyncExternalStore(onAppState, appState);

/** Choices of a screen, for the next time it opens. The page can end while the window is closed, so they go in its storage. */
export function remembered<T extends object>(name: string, start: T): T {
  addEventListener("visibilitychange", () => {
    if (document.hidden) sessionStorage.setItem(name, JSON.stringify(start));
  });
  return Object.assign(start, JSON.parse(sessionStorage.getItem(name) ?? "{}"));
}

const kept = new Map<string, unknown>();
const KEPT = 60;
/**
 * Loads something that is not in the state. "undefined" while loading. The key says when to load again. With a name,
 * a screen that opens again shows its last answer at once, and "isFixed" says that the answer never changes for a key.
 * "about" is the subject of the answer, such as one hero: while the same subject loads again, its last answer stays.
 */
export function useLoaded<T>(
  load: () => Promise<T>,
  key: string,
  { name, isFixed = false, about }: { name?: string; isFixed?: boolean; about?: string } = {},
): T | null | undefined {
  const id = name && `${name} ${key}`;
  const [entry, setEntry] = useState<{ key: string; about: string | undefined; value: T | null }>();
  useEffect(() => {
    let live = true;
    if (isFixed && id && kept.has(id)) return;
    load().then(
      (value) => {
        if (id && value !== null) keep(id, value);
        if (live) setEntry({ key, about, value });
      },
      () => live && setEntry({ key, about, value: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for everything that "load" reads
  }, [key]);
  // What was loaded under this key was put there by the same name.
  if (entry?.key === key) return entry.value;
  const last = id ? (kept.get(id) as T | undefined) : undefined;
  return last ?? (about !== undefined && entry?.about === about ? entry.value : undefined);
}
function keep(id: string, value: unknown): void {
  kept.delete(id);
  kept.set(id, value);
  const [oldest] = kept.keys();
  if (kept.size > KEPT && oldest !== undefined) kept.delete(oldest);
}

/** Runs an action and keeps its answer, for the button that started it. */
export function useAction(): { run(action: Action): Promise<boolean>; busy: boolean; result: ActionResult | null } {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  return {
    busy,
    result,
    async run(action) {
      setBusy(true);
      setResult(null);
      const answer = await bridge.act(action).catch((error: unknown) => ({
        ok: false,
        text: error instanceof Error ? error.message : t("It did not work. Try again."),
      }));
      setResult(answer);
      setBusy(false);
      return answer.ok;
    },
  };
}

/**
 * A choice that shows at once and saves itself. The app has the last word: when it refuses, the control goes
 * back to what the app has.
 */
export function useChoice<T>(value: T, toAction: (next: T) => Action): { value: T; choose(next: T): void } {
  const { run } = useAction();
  const [wanted, setWanted] = useState<{ value: T; before: T; isSaved: boolean } | null>(null);
  const turn = useRef(0);
  // The new state can come a moment after the answer: until then the old one must not show again.
  if (wanted?.isSaved && (wanted.value === value || wanted.before !== value)) setWanted(null);
  return {
    value: wanted ? wanted.value : value,
    choose(next) {
      const mine = ++turn.current;
      setWanted({ value: next, before: value, isSaved: false });
      void run(toAction(next)).then((ok) => {
        if (mine !== turn.current) return; // A later choice took its place.
        setWanted(ok ? { value: next, before: value, isSaved: true } : null);
      });
    },
  };
}

/**
 * Changes the screen in one move: elements with the same view-transition-name travel to their new place. Each one costs
 * a picture, so between two screens only the few that are on both of them travel.
 */
export function morph(change: () => void, move: "screen" | "list" = "list"): void {
  const { dataset } = document.documentElement;
  if (!("startViewTransition" in document) || document.hidden || dataset.calm !== undefined) return change();
  dataset.move = move;
  // A quick second click skips the move of the first one. The screen has changed all the same.
  document.startViewTransition(() => flushSync(change)).ready.catch(() => undefined);
}
