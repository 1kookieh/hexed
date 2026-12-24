import { expect, test } from "vitest";
import { themeOf } from "../src/renderer/preferences.ts";

test("the theme follows the season until the player chooses one", () => {
  const on = (month: number, day: number): string => themeOf("", new Date(2026, month - 1, day, 12));
  expect([on(11, 30), on(12, 1), on(12, 31), on(1, 6), on(1, 7)]).toEqual([
    "classic",
    "christmas",
    "christmas",
    "christmas",
    "classic",
  ]);
  expect(themeOf("classic", new Date(2026, 11, 25))).toBe("classic");
  expect(themeOf("christmas", new Date(2026, 6, 1))).toBe("christmas");
});
