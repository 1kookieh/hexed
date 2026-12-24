/** The only door of the screens to the rest of the app. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Action, ActionResult, AppState, Bridge } from "../core/contract.ts";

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
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useAppState = (): AppState => useSyncExternalStore(subscribe, () => current);

/** Loads something that is not in the state. "undefined" while loading. The key says when to load again. */
export function useLoaded<T>(load: () => Promise<T>, key: string): T | null | undefined {
  const [entry, setEntry] = useState<{ key: string; value: T | null }>();
  useEffect(() => {
    let live = true;
    load().then(
      (value) => live && setEntry({ key, value }),
      () => live && setEntry({ key, value: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for everything that "load" reads
  }, [key]);
  return entry?.key === key ? entry.value : undefined;
}

/** Runs an action and keeps its answer, for the button that started it. */
export function useAction(): { run(action: Action): Promise<void>; busy: boolean; result: ActionResult | null } {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  return {
    busy,
    result,
    async run(action) {
      setBusy(true);
      setResult(null);
      try {
        setResult(await bridge.act(action));
      } catch (error) {
        setResult({ ok: false, text: error instanceof Error ? error.message : "It did not work. Try again." });
      } finally {
        setBusy(false);
      }
    },
  };
}

/** Changes the screen in one move: elements with the same view-transition-name travel to their new place. */
export function morph(change: () => void): void {
  if (!("startViewTransition" in document) || document.hidden) return change();
  document.startViewTransition(() => flushSync(change));
}
