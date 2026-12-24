/** Numbers, dates and names as the screens write them. */
import type { HeroMeasure } from "../core/types.ts";

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export const count = (value: number): string => whole.format(value);
export const compact = (value: number): string => short.format(value);
export const percent = (rate: number, digits = 1): string => `${(rate * 100).toFixed(digits)}%`;
/** With the sign, in percentage points. */
export const points = (change: number): string => `${change > 0 ? "+" : ""}${(change * 100).toFixed(1)}`;
export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });

const DAY_MS = 86_400_000;
/** "today at 04:12", "yesterday at 23:10" or "December 3 at 20:41". */
export function when(at: number, now = Date.now()): string {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const day =
    at >= start
      ? "today"
      : at >= start - DAY_MS
        ? "yesterday"
        : new Date(at).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return `${day} at ${clock(at)}`;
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
  kills: "Kills",
  deaths: "Deaths",
  assists: "Assists",
  souls: "Souls",
  damage: "Player damage",
  objectives: "Objective damage",
  lastHits: "Last hits",
};
