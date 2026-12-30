import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

/** Files that a page loads, with what they import. Types are gone when the page runs. */
function loadedBy(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  if (!/\.tsx?$/.test(entry)) return seen;
  const source = readFileSync(entry, "utf8");
  for (const [, words = "", path = ""] of source.matchAll(/^(?:import|export)\s([^;]*?)from "(\.[^"]+)";/gm)) {
    const file = join(dirname(entry), path);
    if (!words.startsWith("type ") && existsSync(file)) loadedBy(file, seen);
  }
  for (const [, path = ""] of source.matchAll(/import\("(\.[^"]+)"\)/g)) {
    const file = join(dirname(entry), path);
    if (existsSync(file)) loadedBy(file, seen);
  }
  return seen;
}

test("the window loads nothing that only works in Node, or it would open empty", () => {
  const files = [...loadedBy(join("src", "renderer", "main.tsx"))].filter((file) => /\.tsx?$/.test(file));
  expect(files).toContain(join("src", "renderer", "screens", "Hero.tsx"));
  expect(files).toContain(join("src", "core", "text.ts"));
  expect(files.filter((file) => /\bBuffer\.|from "node:/.test(readFileSync(file, "utf8")))).toEqual([]);
});
