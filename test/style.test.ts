import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { NO_ART } from "./helpers.ts";
import { otherStyle, rankCandidates } from "../src/core/base.ts";
import { MIN_BUILD_PLAYERS } from "../src/core/config.ts";
import type { HeroData } from "../src/core/heroData.ts";
import { styleOf } from "../src/core/style.ts";
import type { Item, PublishedBuild } from "../src/core/types.ts";
import { mergeBases } from "../src/main/store.ts";
import type { BaseBuild, Style } from "../src/core/types.ts";

interface Fixture {
  items: Omit<Item, "className" | "active" | "image">[];
  heroes: {
    id: number;
    name: string;
    abilities: number[];
    builds: {
      buildId: number;
      wins: number;
      matches: number;
      players: number;
      categories: { name: string; optional: boolean; items: number[] }[];
    }[];
  }[];
}
const { items, heroes } = JSON.parse(
  await readFile(new URL("./fixtures/styles.json", import.meta.url), "utf8"),
) as Fixture;

function styles(name: string): { first: Style; others: { buildId: number; style: Style }[] } {
  const hero = heroes.find((entry) => entry.name === name);
  if (!hero) throw new Error(name);
  const data: HeroData = {
    hero: { id: hero.id, name, className: name, image: null, art: NO_ART, abilities: hero.abilities },
    items: new Map(items.map((item) => [item.id, { ...item, className: "", active: false, image: null }])),
    stats: new Map(),
    heroTotal: { wins: 0, matches: 0, minBadge: 81, since: 0, until: 0 },
  };
  const candidates = hero.builds.map(({ categories, ...build }) => {
    const published: PublishedBuild = {
      heroId: hero.id,
      buildId: build.buildId,
      name: "",
      abilityOrder: [],
      categories: categories.map((entry) => ({ ...entry, mods: entry.items.map((itemId) => ({ itemId })) })),
    };
    return { ...build, published };
  });
  const style = ({ published }: (typeof candidates)[number]): Style =>
    styleOf(
      published.categories
        .filter(({ optional }) => !optional)
        .flatMap(({ mods }) => mods.flatMap(({ itemId }) => data.items.get(itemId) ?? [])),
    );
  const [best] = rankCandidates(candidates.filter(({ players }) => players >= MIN_BUILD_PLAYERS));
  if (!best) throw new Error("no candidate");
  const first = style(best);
  return {
    first,
    others: otherStyle(data, first, candidates).map((entry) => ({ buildId: entry.buildId, style: style(entry) })),
  };
}

test("heroes played with guns and without them have both styles, in real data", () => {
  const calico = styles("Calico");
  expect(calico.first.name).toBe("Melee");
  expect(calico.others[0]?.style.name).toBe("Gun");
  const rem = styles("Rem");
  expect(rem.first.name).toBe("Spirit");
  // The best result among the gun builds, and not the most used one, which loses 60% of its matches.
  expect(rem.others[0]).toMatchObject({ buildId: 1069999, style: { name: "Gun" } });
});

test("a hero that everybody plays in one way has one style", () => {
  expect(styles("Seven").others).toEqual([]);
});

test("vitality does not count, and melee items are not guns", () => {
  const make = (slot: Item["slot"], cost: number, melee = false): Item => ({
    id: 1,
    className: "",
    name: "",
    tier: 1,
    cost,
    slot,
    active: false,
    melee,
    imbue: false,
    components: [],
    image: null,
  });
  expect(styleOf([make("weapon", 800), make("spirit", 200), make("vitality", 9000)])).toEqual({
    key: "gun",
    name: "Gun",
    gun: 0.8,
  });
  expect(styleOf([make("weapon", 6400, true), make("weapon", 3200)]).name).toBe("Melee");
  expect(styleOf([]).gun).toBe(0);
});

test("a second style without new data stays for a week, and then leaves", () => {
  const base = (key: Style["key"], day: number) =>
    ({
      heroId: 1,
      style: { key, gun: key === "gun" ? 0.9 : 0.1 },
      sample: { until: day * 86_400 },
    }) as unknown as BaseBuild;
  const [gun, other] = [base("gun", 10), base("other", 10)];
  const old = [{ heroId: 1, build: gun, alt: other }];
  expect(mergeBases(old, [{ heroId: 1, build: base("gun", 12) }])[0]).toMatchObject({ alt: other });
  // The main style changed: the old main one is the second one now.
  expect(mergeBases(old, [{ heroId: 1, build: base("other", 12) }])[0]).toMatchObject({ alt: gun });
  expect(mergeBases(old, [{ heroId: 1, build: base("gun", 18) }])[0]).not.toHaveProperty("alt");
  // From 51% to 49% guns is the same build with another name, and not a second way to play.
  const near = (key: Style["key"], share: number): BaseBuild => ({ ...gun, style: { key, name: "Gun", gun: share } });
  const [flipped] = mergeBases([{ heroId: 1, build: near("gun", 0.51) }], [{ heroId: 1, build: near("other", 0.49) }]);
  expect(flipped).not.toHaveProperty("alt");
});
