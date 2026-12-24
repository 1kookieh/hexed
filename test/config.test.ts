import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as config from "../src/core/config.ts";

test("config.ts and docs/CALCULATION.md hold the same values", () => {
  const doc = readFileSync("docs/CALCULATION.md", "utf8");
  const rows = [...doc.matchAll(/^\| `(\w+)` \| ([\d.]+) \|/gm)];
  expect(rows.length).toBeGreaterThanOrEqual(6);
  for (const [, name, value] of rows) {
    expect([name, config[name as keyof typeof config]]).toEqual([name, Number(value)]);
  }
});
