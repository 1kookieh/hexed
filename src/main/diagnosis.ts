/** The report that a player can save, or send with a message. It is masked as a whole, and never leaves by itself. */
import { release } from "node:os";
import { mask } from "../core/mask.ts";
import type { CoreState } from "./orchestrator.ts";
import type { Settings } from "./store.ts";

/** Lines of the log that go along. */
export const DIAGNOSIS_LINES = 200;

export function diagnosisOf(
  { settings, core, version, log }: { settings: Settings; core: CoreState; version: string; log: readonly string[] },
  words: readonly string[],
): string {
  const { minBadge, language, namesLanguage, theme, paused, autoInstall, modWanted, autoUpdate } = settings;
  const { brokerLabels, brawlSkills, objectiveTimers, ultTimers, shopCounters } = settings;
  const { startWithWindows, notify, discord } = settings;
  const { bases, match, install, gameRunning } = core;
  const facts = {
    version,
    windows: release(),
    ...{
      minBadge,
      language,
      namesLanguage,
      theme,
      paused,
      autoInstall,
      modWanted,
      brokerLabels,
      brawlSkills,
      objectiveTimers,
      ultTimers,
      shopCounters,
      autoUpdate,
      startWithWindows,
      notify,
      discord,
    },
    hasApiKey: settings.apiKey !== null,
    condebug: settings.condebugAdded.length > 0,
    gameFound: core.installation !== null,
    gameRunning,
    install,
    mod: core.modVersion ?? "silent",
    match: match.status,
    bases: bases && `${bases.day}, ${bases.results.length} heroes, ${bases.todo.length} to do`,
    steps: settings.setupSteps.map(({ id, state }) => `${id} ${state}`).join(", "),
  };
  const lines = Object.entries(facts).map(([name, value]) => `${name}: ${String(value)}`);
  return mask([...lines, "", ...log].join("\n"), words);
}
