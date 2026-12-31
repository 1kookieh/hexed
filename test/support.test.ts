import { expect, test } from "vitest";
import { parseSettings } from "../src/main/store.ts";
import { createSupport, questionOf } from "../src/core/support.ts";

test("asks when the app opens, and later means after the next match", () => {
  const support = createSupport();
  expect(support.isAsking()).toBe(true);
  support.later();
  support.follow(false); // A change that is not the end of a match.
  expect(support.isAsking()).toBe(false);
  support.follow(true);
  expect(support.isAsking()).toBe(false);
  support.follow(false);
  expect(support.isAsking()).toBe(true);
});

test("a no stays until the app starts again", () => {
  const support = createSupport();
  support.close();
  support.follow(true);
  support.follow(false);
  expect(support.isAsking()).toBe(false);
});

test("an app that opens during a match waits for its end", () => {
  const support = createSupport();
  support.follow(true);
  expect(support.isAsking()).toBe(false);
  support.follow(false);
  expect(support.isAsking()).toBe(true);
});

test("who updates is asked about the usage data before the donation, and nothing is on until then", () => {
  // The settings of a version without the option.
  expect(parseSettings({ setupClosed: true })).toMatchObject({ usage: null, usageDay: null });
  const [notice, ...others] = questionOf(true, true);
  expect(others).toEqual([]);
  expect([notice?.action, notice?.answers?.[0]].map((answer) => answer?.action)).toEqual([
    { type: "settings", settings: { usage: true } },
    { type: "settings", settings: { usage: false } },
  ]);
  expect(questionOf(false, true).map(({ id }) => id)).toEqual(["support"]);
  expect(questionOf(false, false)).toEqual([]);
});
