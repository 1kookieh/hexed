/** Daily anonymous usage and performance reporting (opt-in, once per UTC day). */
import { cpus, release, totalmem } from "node:os";
import { app } from "electron";
import { spoken } from "../core/text.ts";
import { daysBetween, USAGE_OPTIONS, type UsageOption } from "../core/usage.ts";
import { sendUsage } from "../data/feedback.ts";
import type { editionOf } from "./edition.ts";
import type { SettingsStore } from "./store.ts";

const USAGE_SETTLE_MS = 30_000;
/** It only sends when the day changed. */
const USAGE_EVERY_MS = 6 * 3_600_000;

export interface UsageReporter {
  /** Records the time until the main window first becomes visible. */
  markShown(): void;
  /** Records an unexpected renderer crash (ignores clean exits and tray sleep). */
  recordCrash(): void;
  /** Sends today's card right away if enabled and not yet sent today. */
  shareNow(): void;
}

export function createUsageReporter(deps: {
  webhook: string;
  edition: ReturnType<typeof editionOf>;
  bootMs: number;
  now(): number;
  settings: SettingsStore;
  log(message: string): void;
}): UsageReporter {
  const { webhook, edition, bootMs, now, settings, log } = deps;
  let startMs: number | null = null;
  let crashes = 0;
  let isSharing = false;

  async function share(): Promise<void> {
    const day = new Date(now()).toISOString().slice(0, 10);
    const { value } = settings;
    if (!webhook || !value.usage || value.usageDay === day || isSharing) return;
    isSharing = true;
    try {
      const names = Object.keys(USAGE_OPTIONS) as UsageOption[];
      const memoryMb = Math.round(
        app.getAppMetrics().reduce((sum, entry) => sum + entry.memory.workingSetSize, 0) / 1024,
      );
      const facts = {
        version: app.getVersion(),
        edition,
        windows: release(),
        language: spoken().code,
        minBadge: value.minBadge,
        daysSince: daysBetween(value.usageDay, day),
        options: Object.fromEntries(names.map((name) => [name, value[name]])),
        performance: {
          startMs,
          memoryMb,
          ramGb: Math.round(totalmem() / 1024 ** 3),
          cpuThreads: cpus().length,
          crashes,
        },
      };
      if (await sendUsage(webhook, facts)) {
        crashes = 0;
        await settings.update({ usageDay: day });
      }
    } finally {
      isSharing = false;
    }
  }

  const shareNow = (): void => void share().catch((error: unknown) => log(`usage: ${String(error)}`));
  // Waits briefly so the main window and renderer memory settle before the daily card goes out.
  setTimeout(shareNow, USAGE_SETTLE_MS).unref();
  setInterval(shareNow, USAGE_EVERY_MS).unref();

  return {
    markShown() {
      startMs ??= Math.round(performance.now() - bootMs);
    },
    recordCrash() {
      crashes += 1;
    },
    shareNow,
  };
}
