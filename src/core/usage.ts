/**
 * The usage data as cards of Discord: the one that each copy of the app sends once a day, and the summary that
 * scripts/usage.ts makes of them. No import here, because that script runs without the packages.
 */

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
}
/** The names that the channel shows. */
export const USAGE_OPTIONS = {
  modWanted: "Shop mod",
  brokerLabels: "Street Brawl ratings",
  brawlSkills: "Next ability",
  objectiveTimers: "Objective timers",
  ultTimers: "Ultimate timers",
  notify: "Match notification",
  discord: "Discord activity",
  autoUpdate: "Automatic updates",
  startWithWindows: "Start with Windows",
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
      ...(downloads === null ? [] : [field("Downloads on GitHub", String(downloads))]),
    ],
    footer: { text: "Versions, languages and options are of the last 7 days." },
  };
}
