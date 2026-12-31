import { expect, test } from "vitest";
import { createSupport } from "../src/core/support.ts";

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
