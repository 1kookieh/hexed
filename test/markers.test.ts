import { expect, test } from "vitest";
import { STYLE_TAGS } from "../src/core/config.ts";
import {
  ALT_STAR,
  baseHeroBuild,
  baseMarker,
  baseName,
  buildTags,
  CODE_ID,
  MAIN_STAR,
  markerOf,
  matchMarker,
  matchName,
  readMarker,
} from "../src/core/present.ts";
import type { Assets, BaseBuild } from "../src/core/types.ts";

test("the base marker and the match marker read back as they were written", () => {
  expect(readMarker(`Text\n${baseMarker(13, "gun")}`)).toEqual({ kind: "base", style: "gun" });
  expect(readMarker(`Text\n${baseMarker(17, "spirit:548943648")}`)).toEqual({
    kind: "base",
    style: "spirit:548943648",
  });
  expect(readMarker(`Text\n${matchMarker("gun", "none")}`)).toEqual({ kind: "match", style: "gun", matchId: "none" });
  expect(readMarker(`Text\n${matchMarker("spirit:548943648", "77")}`)).toEqual({
    kind: "match",
    style: "spirit:548943648",
    matchId: "77",
  });
  // Versions up to 1.5 wrote "other" for every style without guns.
  expect(readMarker("Text\n[mf:base:13:other:1]")).toEqual({ kind: "base", style: "other" });
  expect(readMarker("Text\n[mf:match:other:77]")).toEqual({ kind: "match", style: "other", matchId: "77" });
});

test("a marker that is not the last line, or has no style, is not a Hexed marker", () => {
  expect(readMarker(`${baseMarker(13, "gun")}\nmore text`)).toBeNull();
  expect(readMarker("Text\n[mf:match:77]")).toBeNull();
  expect(readMarker(undefined)).toBeNull();
});

test("build names use Hexed stars and badges, fit 50 chars, and emit 3 icon tags", () => {
  const assets = {
    ranks: [],
    heroes: [
      {
        id: 17,
        className: "archer",
        name: "Grey Talon",
        image: null,
        art: { card: null, background: null, logo: null, color: null },
        abilities: [101, 102, 103, 104],
      },
    ],
    abilities: [
      { id: 101, className: "a1", name: "Charged Shot", image: null },
      { id: 104, className: "a4", name: "Guided Owl", image: null },
    ],
    items: [
      {
        id: 500,
        className: "i1",
        name: "Mystic Burst",
        tier: 1,
        cost: 800,
        slot: "spirit",
        active: false,
        melee: false,
        counter: false,
        imbue: false,
        components: [],
        image: null,
      },
      {
        id: 900,
        className: "i4",
        name: "Boundless Spirit",
        tier: 4,
        cost: 6400,
        slot: "spirit",
        active: false,
        melee: false,
        counter: false,
        imbue: false,
        components: [500],
        image: null,
      },
    ],
  } satisfies Assets;
  const base = {
    heroId: 17,
    style: { key: "spirit", name: "Spirit" },
    source: { kind: "published", buildId: 1 },
    path: {
      early: [{ itemId: 500 }],
      mid: [],
      late: [{ itemId: 900, facts: { share: 0.7, matches: 1000, group: "build", buyTime: 1600 } }],
      hyper: [],
    },
    options: { early: [], mid: [], late: [] },
    situational: [],
    sell: [],
    abilityOrder: [101, 101, 101, 101, 104],
    core: [900],
    sample: { wins: 50, matches: 100, minBadge: 81, since: 0, until: 100 },
    cleanup: [],
    missing: [],
  } satisfies BaseBuild;

  expect(baseName({ name: "Grey Talon" }, base, assets, true)).toBe(
    `${MAIN_STAR} Charged Shot Grey Talon ❖ SPIRIT | Hexed`,
  );
  expect(baseName({ name: "Grey Talon" }, base, assets, false)).toBe(
    `${ALT_STAR} Charged Shot Grey Talon ❖ SPIRIT | Hexed`,
  );
  const match = matchName({ name: "Grey Talon" }, base, assets, true);
  expect(match).toBe(`${MAIN_STAR} Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed`);
  expect(match.length).toBeLessThanOrEqual(50);
  expect(buildTags(base, assets)).toEqual([STYLE_TAGS.spirit, 101, 900]);
  expect(baseName({ name: "Grey Talon" }, { ...base, style: { key: "gun", name: "Gun" } }, assets, true)).toBe(
    `${MAIN_STAR} Charged Shot Grey Talon ◎ GUN | Hexed`,
  );
  expect(baseName({ name: "Grey Talon" }, { ...base, style: { key: "support", name: "Support" } }, assets, true)).toBe(
    `${MAIN_STAR} Charged Shot ✚ SUPPORT | Hexed`,
  );
  expect(buildTags({ ...base, focus: 104 }, assets)).toEqual([STYLE_TAGS.spirit, 104, 900]);
  expect(baseHeroBuild(base, assets, true).tags).toEqual([STYLE_TAGS.spirit, 101, 900]);
  for (const [key, name] of [
    ["gun", "Gun"],
    ["melee", "Melee"],
    ["tank", "Tank"],
    ["support", "Support"],
  ] as const) {
    const pasted = matchName({ name: "Grey Talon" }, { ...base, style: { key, name } }, assets, true);
    expect(markerOf({ heroId: 17, name: pasted, originId: CODE_ID, categories: [], abilitySteps: [] })).toMatchObject({
      kind: "match",
      style: key,
    });
  }
  expect(markerOf({ heroId: 17, name: match, originId: CODE_ID, categories: [], abilitySteps: [] })).toEqual({
    kind: "match",
    style: "spirit",
    matchId: "pasted",
  });
});

test("a base that was pasted in the game is still a base, with or without its description", () => {
  const pasted = { heroId: 17, name: "✧ Guided Owl ❖ SPIRIT | Hexed", categories: [], abilitySteps: [] };
  expect(markerOf({ ...pasted, originId: CODE_ID })).toEqual({ kind: "base", style: "spirit" });
  const description = `Text\n${baseMarker(17, "spirit:104")}`;
  expect(markerOf({ ...pasted, originId: CODE_ID, description })).toEqual({ kind: "base", style: "spirit:104" });
  // A copy with a word before the star belongs to the player.
  expect(markerOf({ ...pasted, name: `My ${pasted.name}`, originId: CODE_ID })).toBeNull();
});
