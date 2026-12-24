import { expect, test } from "vitest";
import { baseMarker, matchMarker, readMarker } from "../src/core/present.ts";

test("the base marker and the match marker read back as they were written", () => {
  expect(readMarker(`Text\n${baseMarker(13, "gun")}`)).toEqual({ kind: "base", style: "gun" });
  expect(readMarker(`Text\n${matchMarker("gun", "none")}`)).toEqual({ kind: "match", style: "gun", matchId: "none" });
  expect(readMarker(`Text\n${matchMarker("other", "77")}`)).toEqual({ kind: "match", style: "other", matchId: "77" });
});

test("a marker that is not the last line, or has no style, is not a Hexed marker", () => {
  expect(readMarker(`${baseMarker(13, "gun")}\nmore text`)).toBeNull();
  expect(readMarker("Text\n[mf:match:77]")).toBeNull();
  expect(readMarker(undefined)).toBeNull();
});
