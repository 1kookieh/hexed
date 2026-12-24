import { expect, test } from "vitest";
import type { Settings } from "../src/core/contract.ts";
import { isCalm, oldPreferences, themeOf } from "../src/renderer/look.ts";

test("the theme follows the season until the player chooses one", () => {
  const on = (month: number, day: number): string => themeOf("season", new Date(2026, month - 1, day, 12));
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

test("the choices of version 1.3.0 move to the settings, and what was never chosen stays out", () => {
  const old = new Map([
    ["theme", "classic"],
    ["size", "125"],
    ["contrast", "strong"],
    ["calm", "yes"],
    ["heroes", "table"],
  ]);
  const all = { theme: "classic", textSize: 125, strongContrast: true, heroesTable: true };
  expect(oldPreferences((name) => old.get(name) ?? null)).toEqual(all);
  expect(oldPreferences(() => null)).toEqual({});
  expect(oldPreferences((name) => (name === "size" ? "9000" : "no"))).toEqual({});
});

test("the window stops moving with the graphics card off, and only after the restart", () => {
  const on = { hardwareAcceleration: true } as Settings;
  const off = { hardwareAcceleration: false } as Settings;
  expect([isCalm(on, false), isCalm(off, true), isCalm(off, false), isCalm(on, true)]).toEqual([
    false,
    false,
    true,
    true,
  ]);
});
