import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { isNewer, isVersion } from "../src/core/version.ts";
import { NOTES } from "../src/renderer/notes.ts";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const changelog = readFileSync("CHANGELOG.md", "utf8");

test("the version of the app has its notes, with its day", () => {
  expect(NOTES.find((notes) => notes.version === version)?.day).toMatch(/^\d{4}-\d\d-\d\d$/);
});

test("the notes start at the newest version, and agree with the changelog", () => {
  for (const [index, notes] of NOTES.entries()) {
    expect(isVersion(notes.version)).toBe(true);
    const older = NOTES[index + 1];
    if (older) expect(isNewer(notes.version, older.version)).toBe(true);
    if (notes.day) expect(changelog).toContain(`## ${notes.version} - ${notes.day}`);
    else expect(isNewer(notes.version, version)).toBe(true); // Only a version that did not come out has no day.
    expect(notes.points.length).toBeGreaterThan(0);
    expect(notes.points.length).toBeLessThanOrEqual(3);
  }
});
