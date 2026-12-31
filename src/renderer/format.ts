/** Dates, pictures and names as the screens write them. Numbers and words come from src/core/text.ts. */
import { spoken, t } from "../core/text.ts";
import type { HeroMeasure } from "../core/types.ts";

export { compact, count, percent, points } from "../core/text.ts";

/** "20:41" */
export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString(spoken().locale, { hour: "2-digit", minute: "2-digit", hour12: false });

/** "Nov 26" */
export const day = (at: number): string =>
  new Date(at).toLocaleDateString(spoken().locale, { month: "short", day: "numeric" });

/** "Nov 26, 2026" */
export const fullDay = (at: number): string =>
  new Date(at).toLocaleDateString(spoken().locale, { year: "numeric", month: "short", day: "numeric" });

const DAY_MS = 86_400_000;
export const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
/** "today", "yesterday" or "Wed, Nov 5", with the year when it is another one. */
export function dayName(at: number, now = Date.now()): string {
  const { locale } = spoken();
  // Rounded, because a day has 23 or 25 hours when the clock changes.
  const ago = Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS);
  if (ago === 0 || ago === 1) return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-ago, "day");
  const isThisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString(locale, {
    ...{ weekday: "short", month: "short", day: "numeric" },
    ...(isThisYear ? {} : { year: "numeric" }),
  });
}
/** "today at 04:12", "yesterday at 23:10" or "Dec 3 at 20:41". */
export function when(at: number, now = Date.now()): string {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const time = clock(at);
  if (at >= start) return t("today at {time}", { time });
  if (at >= start - DAY_MS) return t("yesterday at {time}", { time });
  return t("{day} at {time}", { day: day(at), time });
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

/** The ways to play a hero, each one once: two builds of one style differ only in the ability. */
export const styleNames = (styles: readonly { name: string }[]): string[] => [
  ...new Set(styles.map(({ name }) => t(name))),
];
