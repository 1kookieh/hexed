/** Dates, pictures and names as the screens write them. Numbers and words come from src/core/text.ts. */
import { spoken, t } from "../core/text.ts";
import type { HeroMeasure } from "../core/types.ts";

export { compact, count, percent, points } from "../core/text.ts";

export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString(spoken().locale, { hour: "2-digit", minute: "2-digit", hour12: false });

/** "Nov 26" */
export const day = (at: number): string =>
  new Date(at).toLocaleDateString(spoken().locale, { month: "short", day: "numeric" });

const DAY_MS = 86_400_000;
/** "today at 04:12", "yesterday at 23:10" or "December 3 at 20:41". */
export function when(at: number, now = Date.now()): string {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const time = clock(at);
  if (at >= start) return t("today at {time}", { time });
  if (at >= start - DAY_MS) return t("yesterday at {time}", { time });
  const date = new Date(at).toLocaleDateString(spoken().locale, { month: "long", day: "numeric" });
  return t("{day} at {time}", { day: date, time });
}

/** The web prototype carries its own copy of the pictures, because its page cannot load others. */
export const picture = (url: string): string =>
  import.meta.env.MODE === "sample"
    ? `./art/${
        url
          .split("/assets-api-res/")
          .pop()
          ?.replace(/[^\w.]+/g, "-") ?? ""
      }`
    : url;

export const MEASURES: Record<HeroMeasure, string> = {
  kills: t("Kills"),
  deaths: t("Deaths"),
  assists: t("Assists"),
  souls: t("Souls"),
  damage: t("Player damage"),
  objectives: t("Objective damage"),
  lastHits: t("Last hits"),
};
