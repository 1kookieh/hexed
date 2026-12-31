/** The two modes of the game that have numbers of their own, as tabs of Heroes and of the page of a hero. */
import { useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { TierList } from "../../core/tiers.ts";
import { t } from "../../core/text.ts";
import { bridge, morph, remembered, useAppState, useLoaded } from "../bridge.ts";
import "./modes.css";

const MODES = { ranked: t("Ranked"), brawl: t("Street Brawl") };
type Mode = keyof typeof MODES;
// Who plays Street Brawl stays in it, from the list to a hero and from one hero to the next.
const kept = remembered("mode", { mode: "ranked" as Mode });

export function useMode() {
  const [mode, setMode] = useState(kept.mode);
  return { isBrawl: mode === "brawl", mode, choose: (next: Mode) => morph(() => setMode((kept.mode = next))) };
}

export const ModeTabs = ({ mode, choose, label }: Omit<ReturnType<typeof useMode>, "isBrawl"> & { label: string }) => (
  <div className="modes" role="group" aria-label={label}>
    {(Object.keys(MODES) as Mode[]).map((key) => (
      <button key={key} type="button" aria-pressed={key === mode} onClick={() => choose(key)}>
        {MODES[key]}
      </button>
    ))}
  </div>
);

/**
 * The heroes with their numbers in the mode. The builds, their marks and the rank belong to Ranked, so in Street Brawl
 * a hero has none of them. "view" is undefined while the numbers of Street Brawl load, and null when they did not come.
 */
export function useCast(isBrawl: boolean): {
  heroes: HeroRow[];
  scope: string | null;
  view: TierList | null | undefined;
} {
  const { heroes, data } = useAppState();
  // Loaded with Ranked on the screen too: the cards can only travel to numbers that are already here.
  const view = useLoaded(() => bridge.tiers({ heroId: null, patch: null, brawl: true }), data.key, {
    name: "cast",
    about: "brawl",
  });
  if (!isBrawl) return { heroes, scope: data.scope, view: null };
  const byId = new Map(view?.heroes.map((row) => [row.heroId, row]));
  return {
    heroes: heroes.map((hero) => ({ ...hero, numbers: byId.get(hero.id) ?? null, styles: [], base: "installed" })),
    scope: view?.scope ?? null,
    view,
  };
}
