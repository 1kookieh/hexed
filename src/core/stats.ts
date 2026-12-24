import { WILSON_Z } from "./config.ts";
import type { WinCount } from "./types.ts";

/** Win rate, or null without matches. Never 0% or 50% for lack of data. */
export function rate(sample: WinCount | undefined): number | null {
  return sample && sample.matches > 0 ? sample.wins / sample.matches : null;
}

/** 95% Wilson interval of the win rate. */
export function wilson({ wins, matches }: WinCount): { low: number; high: number } | null {
  if (matches <= 0) return null;
  const p = wins / matches;
  const zz = WILSON_Z ** 2;
  const center = p + zz / (2 * matches);
  const margin = WILSON_Z * Math.sqrt((p * (1 - p)) / matches + zz / (4 * matches ** 2));
  const scale = 1 + zz / matches;
  return { low: (center - margin) / scale, high: (center + margin) / scale };
}

/** Pulls an effect towards zero when the sample is small. "strength" is the sample that halves it. */
export function shrink(effect: number, sample: number, strength: number): number {
  return (effect * sample) / (sample + strength);
}
