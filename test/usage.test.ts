import { expect, test } from "vitest";
import { daysBetween, summaryEmbed, type Usage, usageEmbed, type UsageMessage } from "../src/core/usage.ts";

const usage: Usage = {
  version: "2.2.6",
  edition: "setup",
  windows: "10.0.26100",
  language: "en",
  minBadge: 81,
  daysSince: null,
  options: { modWanted: true },
};
const START = Date.parse("2026-12-01");
const dayOf = (index: number): string => new Date(START + index * 86_400_000).toISOString().slice(0, 10);

/** The cards of one copy that was open on these days. */
function copy(days: number[], facts: Partial<Usage> = {}): UsageMessage[] {
  return days.map((day, index) => {
    const before = days[index - 1];
    const daysSince = daysBetween(before === undefined ? null : dayOf(before), dayOf(day));
    return { timestamp: `${dayOf(day)}T12:00:00.000Z`, embeds: [usageEmbed({ ...usage, ...facts, daysSince })] };
  });
}
const factsOf = (messages: UsageMessage[], day: number, downloads: number | null = null): Record<string, string> =>
  Object.fromEntries(
    (summaryEmbed(messages, dayOf(day), downloads).fields ?? []).map(({ name, value }) => [name, value]),
  );

test("a person counts once in a day, in 7 days and in 30 days", () => {
  const messages = [
    ...copy([0, 1, 2, 20, 28, 29, 30], { version: "2.2.7" }),
    ...copy([24, 26, 30]),
    ...copy([5]),
    ...copy([30]),
    // Tomorrow is not in the summary of today.
    ...copy([31]),
  ];
  const facts = factsOf(messages, 30, 1234);
  expect(facts["Day"]).toBe("**3** people\n1 new");
  expect(facts["Last 7 days"]).toBe("**3** people\n2 new");
  expect(facts["Last 30 days"]).toBe("**4** people\n3 new");
  expect(facts["Version"]).toBe("2.2.6: **2 (67%)**\n2.2.7: **1 (33%)**");
  expect(facts["Options on"]).toBe("Shop mod: **3 (100%)**");
  expect(facts["Downloads on GitHub"]).toBe("1234");
});

test("whatever else is in the channel does not count, the summaries included", () => {
  const summary = { timestamp: `${dayOf(1)}T00:20:00.000Z`, embeds: [summaryEmbed(copy([0]), dayOf(0), null)] };
  const facts = factsOf([summary, { timestamp: `${dayOf(1)}T01:00:00.000Z`, embeds: [] }], 1);
  expect(facts["Day"]).toBe("**0** people\n0 new");
  expect(facts["Version"]).toBe("None");
});

test("a pause is told in days, up to 30", () => {
  expect(daysBetween(null, "2026-12-31")).toBeNull();
  expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  expect(daysBetween("2026-01-01", "2026-12-31")).toBe(30);
  // The clock of the computer went back.
  expect(daysBetween("2027-01-05", "2027-01-01")).toBe(1);
});

test("performance metrics are rounded into coarse ranges and summarized with median and p90", () => {
  const messages = [
    ...copy([30], { performance: { startMs: 412, memoryMb: 176, ramGb: 16, cpuThreads: 12, crashes: 0 } }),
    ...copy([30], { performance: { startMs: 1244, memoryMb: 294, ramGb: 32, cpuThreads: 16, crashes: 2 } }),
    ...copy([30], { performance: { startMs: 531, memoryMb: 211, ramGb: 8, cpuThreads: 8, crashes: 0 } }),
  ];
  const card = Object.fromEntries((messages[0]?.embeds[0]?.fields ?? []).map(({ name, value }) => [name, value]));
  expect(card["Performance"]).toBe("Memory: 180 MB\nStart: 410 ms");
  expect(card["PC tier"]).toBe("RAM: 16 GB\nCPU: 12-16 threads");
  const facts = factsOf(messages, 30);
  expect(facts["Performance"]).toBe(
    "Memory: **210 MB** med · **290 MB** p90\nStart: **530 ms** med · **1.2 s** p90\nCrashes: **2**",
  );
  expect(facts["PC tier"]).toContain("16 GB: **1 (33%)**");
  expect(facts["PC tier"]).toContain("12-16 threads: **2 (67%)**");
});
