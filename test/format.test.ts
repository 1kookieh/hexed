import { expect, test } from "vitest";
import { dayName, startOfDay } from "../src/renderer/format.ts";

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

test("a day has a name: today, yesterday, or its date, with the year only when it is another one", () => {
  const now = at(2026, 3, 9, 1);
  expect(dayName(at(2026, 3, 9, 0), now)).toBe("today");
  expect(dayName(at(2026, 3, 8, 23), now)).toBe("yesterday");
  expect(dayName(at(2026, 3, 7, 23), now)).toBe("Sat, Mar 7");
  expect(dayName(at(2025, 11, 5), now)).toBe("Wed, Nov 5, 2025");
});

test("matches of one day start at the same midnight", () => {
  expect(startOfDay(at(2026, 3, 8, 1))).toBe(startOfDay(at(2026, 3, 8, 23)));
  expect(startOfDay(at(2026, 3, 8, 23))).not.toBe(startOfDay(at(2026, 3, 9, 0)));
});
