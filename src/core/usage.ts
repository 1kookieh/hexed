/**
 * The usage data as cards of Discord: the one that each copy of the app sends once a day, and the summary that
 * scripts/usage.ts makes of them. No import here, because that script runs without the packages.
 */

/** Performance and coarse PC tier. Rounded and grouped so nothing identifies one computer from another. */
export interface UsagePerformance {
  /** Milliseconds from process start until the main window was ready, rounded to 10 ms. */
  startMs: number | null;
  /** Total working set of Hexed processes in MB, rounded to 10 MB. */
  memoryMb: number;
  /** Total RAM of the PC in GB (sent only as a coarse range). */
  ramGb: number;
  /** Logical CPU threads (sent only as a coarse range). */
  cpuThreads: number;
  /** Renderer crashes observed in this session before sending. */
  crashes?: number;
}

/** Everything that the usage data has. Nothing here tells who the player is, nor one computer from another. */
export interface Usage {
  version: string;
  edition: string;
  /** As Windows says it, "10.0.26100". */
  windows: string;
  language: string;
  /** The lowest rank of the builds, 81. Its name comes from the API in the language of the app, so it is not sent. */
  minBadge: number;
  /** Days since this copy sent it the last time, null for the first time. It counts people without a number for each. */
  daysSince: number | null;
  options: Partial<Record<UsageOption, boolean>>;
  performance?: UsagePerformance;
}
/** The names that the channel shows. */
export const USAGE_OPTIONS = {
  modWanted: "Shop mod",
  brokerLabels: "Street Brawl ratings",
  brawlSkills: "Next ability",
  objectiveTimers: "Objective timers",
  ultTimers: "Ultimate timers",
  shopCounters: "Shop counters",
  notify: "Match notification",
  discord: "Discord activity",
  autoUpdate: "Automatic updates",
  startWithWindows: "Start with Windows",
  hardwareAcceleration: "Hardware acceleration",
} as const;
export type UsageOption = keyof typeof USAGE_OPTIONS;

export interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}

const TITLE = "Hexed in use";
const DAY_MS = 86_400_000;
/** The longest time that the summary looks at. A longer pause is sent as this one. */
export const USAGE_DAYS = 30;
const [GREEN, BLUE, RED] = [0x4ade80, 0x2fd6ff, 0xff3038];
const EDITIONS: Record<string, string> = { setup: "Installer", portable: "Portable", store: "Microsoft Store" };
const FIRST = "First time";
const NONE = "None";
const TOP = 8;

/** Whole days between two dates such as "2026-12-31", at most USAGE_DAYS. */
export function daysBetween(before: string | null, day: string): number | null {
  const days = before === null ? NaN : Math.round((Date.parse(day) - Date.parse(before)) / DAY_MS);
  return Number.isNaN(days) ? null : Math.min(Math.max(days, 1), USAGE_DAYS);
}

function windowsName(release: string): string {
  const build = Number(release.split(".")[2]);
  return build ? `Windows ${build >= 22_000 ? 11 : 10} (${build})` : release;
}
const languageName = (code: string): string => new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
const lastTime = (days: number | null): string =>
  days === null
    ? FIRST
    : days >= USAGE_DAYS
      ? `${USAGE_DAYS} days ago or more`
      : `${days} ${days === 1 ? "day" : "days"} ago`;

const roundStep = (value: number, step: number): number => Math.max(0, Math.round(value / step) * step);
const formatMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
export const ramBucket = (gb: number): string =>
  gb <= 8 ? "8 GB or less" : gb <= 16 ? "16 GB" : gb <= 32 ? "32 GB" : "64 GB+";
export const cpuBucket = (threads: number): string =>
  threads <= 4 ? "4 or fewer" : threads <= 8 ? "6-8" : threads <= 16 ? "12-16" : "20+";

function performanceFields(performance: UsagePerformance): { name: string; value: string }[] {
  const lines = [`Memory: ${roundStep(performance.memoryMb, 10)} MB`];
  if (performance.startMs !== null) lines.push(`Start: ${formatMs(roundStep(performance.startMs, 10))}`);
  if ((performance.crashes ?? 0) > 0) lines.push(`Crashes: ${performance.crashes}`);
  return [
    { name: "Performance", value: lines.join("\n") },
    {
      name: "PC tier",
      value: `RAM: ${ramBucket(performance.ramGb)}\nCPU: ${cpuBucket(performance.cpuThreads)} threads`,
    },
  ];
}

export function usageEmbed(usage: Usage): Embed {
  const names = (isOn: boolean): string =>
    Object.entries(USAGE_OPTIONS)
      .filter(([key]) => usage.options[key as UsageOption] === isOn)
      .map(([, name]) => name)
      .join("\n") || NONE;
  return {
    title: TITLE,
    color: usage.daysSince === null ? GREEN : BLUE,
    fields: [
      { name: "Version", value: usage.version },
      { name: "Installed from", value: EDITIONS[usage.edition] ?? usage.edition },
      { name: "Last seen", value: lastTime(usage.daysSince) },
      { name: "Windows", value: windowsName(usage.windows) },
      { name: "Language", value: languageName(usage.language) },
      { name: "Builds from", value: `Rank ${Math.floor(usage.minBadge / 10)}+` },
      ...(usage.performance ? performanceFields(usage.performance) : []),
      { name: "On", value: names(true) },
      { name: "Off", value: names(false) },
    ].map((field) => ({ ...field, inline: true })),
  };
}

/** A message of the channel, as the API of Discord gives it. */
export interface UsageMessage {
  timestamp: string;
  embeds: Embed[];
}

/** The summary of one day, and of the 7 and 30 days that end with it. */
export function summaryEmbed(messages: readonly UsageMessage[], day: string, downloads: number | null): Embed {
  const end = Date.parse(day);
  const cards = messages.flatMap(({ timestamp, embeds }) => {
    const age = Math.round((end - Date.parse(timestamp.slice(0, 10))) / DAY_MS);
    const card = embeds.find(({ title }) => title === TITLE);
    if (!card || !(age >= 0 && age < USAGE_DAYS)) return [];
    const facts = new Map((card.fields ?? []).map(({ name, value }) => [name, value]));
    const last = facts.get("Last seen") ?? "";
    return [{ age, facts, days: last === FIRST ? Infinity : Number.parseInt(last) || 1 }];
  });
  // Who sent it before in the same days was already counted there.
  const people = (length: number) => cards.filter(({ age, days }) => age < length && age + days >= length);
  const [today, week, month] = [people(1), people(7), people(USAGE_DAYS)];
  const isNew = (list: typeof cards): number => list.filter(({ days }) => days === Infinity).length;
  const share = (count: number, of: number): string => `${count} (${Math.round((count / of) * 100)}%)`;
  /** Of the people of the week: one day alone is too few. */
  const top = (name: string): string => {
    const counts = new Map<string, number>();
    for (const { facts } of week)
      for (const value of (facts.get(name) ?? "").split("\n"))
        if (value && value !== NONE) counts.set(value.slice(0, 60), (counts.get(value.slice(0, 60)) ?? 0) + 1);
    const lines = [...counts].toSorted((a, b) => b[1] - a[1]).slice(0, name === "On" ? 20 : TOP);
    return lines.map(([value, count]) => `${value}: **${share(count, week.length)}**`).join("\n") || NONE;
  };
  const percentile = (values: number[], ratio: number): number => {
    const ordered = [...values].sort((a, b) => a - b);
    return ordered[Math.min(ordered.length - 1, Math.max(0, Math.ceil(ordered.length * ratio) - 1))] ?? 0;
  };
  const memory: number[] = [];
  const starts: number[] = [];
  let crashes = 0;
  const rams = new Map<string, number>();
  const cpus = new Map<string, number>();
  for (const { facts } of week) {
    const perf = facts.get("Performance") ?? "";
    const mem = /Memory:\s*(\d+)\s*MB/.exec(perf);
    if (mem) memory.push(Number(mem[1]));
    const start = /Start:\s*([\d.]+)\s*(ms|s)\b/.exec(perf);
    if (start) starts.push(Math.round(Number(start[1]) * (start[2] === "s" ? 1000 : 1)));
    const crash = /Crashes:\s*(\d+)/.exec(perf);
    if (crash) crashes += Number(crash[1]);
    const tier = facts.get("PC tier") ?? "";
    const ram = /^RAM:\s*(.+)$/m.exec(tier)?.[1]?.trim();
    if (ram) rams.set(ram, (rams.get(ram) ?? 0) + 1);
    const cpu = /^CPU:\s*(.+)$/m.exec(tier)?.[1]?.trim();
    if (cpu) cpus.set(cpu, (cpus.get(cpu) ?? 0) + 1);
  }
  const perfLines: string[] = [];
  if (memory.length > 0)
    perfLines.push(`Memory: **${percentile(memory, 0.5)} MB** med · **${percentile(memory, 0.9)} MB** p90`);
  if (starts.length > 0)
    perfLines.push(
      `Start: **${formatMs(percentile(starts, 0.5))}** med · **${formatMs(percentile(starts, 0.9))}** p90`,
    );
  if (memory.length > 0 || starts.length > 0 || crashes > 0) perfLines.push(`Crashes: **${crashes}**`);
  const shareMap = (counts: Map<string, number>, total: number): string =>
    [...counts]
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, TOP)
      .map(([value, count]) => `${value}: **${share(count, total)}**`)
      .join("\n");
  const tierLines = [
    rams.size > 0
      ? shareMap(
          rams,
          [...rams.values()].reduce((a, b) => a + b, 0),
        )
      : "",
    cpus.size > 0
      ? shareMap(
          cpus,
          [...cpus.values()].reduce((a, b) => a + b, 0),
        )
      : "",
  ].filter(Boolean);
  const field = (name: string, value: string) => ({ name, value: value.slice(0, 1024), inline: true });
  return {
    title: `Summary of ${day}`,
    color: RED,
    description: "People who share the usage data. Who said no is not counted, so the real number is higher.",
    fields: [
      field("Day", `**${today.length}** people\n${isNew(today)} new`),
      field("Last 7 days", `**${week.length}** people\n${isNew(cards.filter(({ age }) => age < 7))} new`),
      field("Last 30 days", `**${month.length}** people\n${isNew(cards)} new`),
      ...["Version", "Installed from", "Language", "Windows", "Builds from", "On"].map((name) =>
        field(name === "On" ? "Options on" : name, top(name)),
      ),
      ...(perfLines.length > 0 ? [field("Performance", perfLines.join("\n"))] : []),
      ...(tierLines.length > 0 ? [field("PC tier", tierLines.join("\n"))] : []),
      ...(downloads === null ? [] : [field("Downloads on GitHub", String(downloads))]),
    ],
    footer: { text: "Versions, languages, options and performance are of the last 7 days." },
  };
}
