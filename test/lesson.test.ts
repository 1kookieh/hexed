import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { itemNote } from "../src/core/present.ts";
import type { Assets, Item } from "../src/core/types.ts";
import { toAssets } from "../src/data/assets.ts";
import { itemSchema } from "../src/data/schemas.ts";

const file = JSON.parse(readFileSync("test/fixtures/api-item-values.json", "utf8")) as unknown;
const { items } = toAssets([], itemSchema.parse(file), []);
const find = (name: string): Item => {
  const item = items.find((entry) => entry.name === name);
  if (!item) throw new Error(`No ${name}`);
  return item;
};
const noteOf = (item: Item): string =>
  itemNote({ itemId: item.id } as never, { items, heroes: [], abilities: [] } as unknown as Assets);

describe("what a note teaches", () => {
  it("says of every item of the shop what it does", () => {
    expect(items).toHaveLength(156);
    expect(items.filter((item) => noteOf(item) === "").map(({ name }) => name)).toEqual([]);
  });

  it("puts what matters most first, and leaves small side effects out", () => {
    expect(find("Extended Magazine").gives).toEqual(["ammo"]);
    expect(find("Extra Health").gives).toEqual(["health"]);
    expect(find("Ricochet").gives?.[0]).toBe("chain");
    expect(find("Fury Trance").gives?.[0]).toBe("bulletHeal");
    // It costs speed, so it does not make anybody faster.
    expect(find("Sharpshooter").gives).not.toContain("speed");
  });

  it("says when to use an item only when the player has to use it", () => {
    expect(find("Extra Health").use).toBeUndefined();
    const uses = [
      "Dispel Magic",
      "Warp Stone",
      "Vampiric Burst",
      "Healing Rite",
      "Colossus",
      "Slowing Hex",
      "Refresher",
    ];
    expect(uses.map((name) => find(name).use)).toEqual(["cleanse", "move", "attack", "ally", "guard", "enemy", "any"]);
    expect(items.filter(({ active, use }) => active !== (use !== undefined))).toEqual([]);
  });

  it("does not send a new player into a fight with the wrong habit", () => {
    // Fury Trance silences who uses it, Unstoppable only helps before the stun, and Ethereal Shift is a defense.
    const uses = ["Fury Trance", "Unstoppable", "Ethereal Shift", "Restorative Locket"].map((name) => find(name).use);
    expect(uses).toEqual(["after", "before", "guard", "guard"]);
    expect(noteOf(find("Restorative Locket"))).not.toContain("allies");
  });

  it("explains the match situation in which to buy counter items", () => {
    expect(noteOf(find("Rebuttal"))).toContain("Stronger parry against melee-heavy teams.");
    expect(noteOf(find("Reactive Barrier"))).toContain("Auto-shield when stunned, hooked, or grabbed.");
    expect(noteOf(find("Siphon Bullets"))).toContain("Steals max HP in long fights vs tanks.");
    expect(noteOf(find("Healbane"))).toContain("Cuts enemy healing on ability hits.");
    expect(noteOf(find("Unstoppable"))).toContain("Full stun and silence immunity while active.");
  });

  it("knows the moment by what the active part changes", () => {
    const raw = {
      ...{ id: 1, class_name: "upgrade_new", name: "New", type: "upgrade", shopable: true, is_active_item: true },
      ...{ item_slot_type: "vitality", item_tier: 3, cost: 3200, shop_image: "x/items/new.png" },
    };
    const use = (...properties: string[]): string | undefined =>
      toAssets(
        [],
        itemSchema.parse([
          {
            ...raw,
            tooltip_sections: [
              { section_type: "innate", section_attributes: [{ properties: ["SlowPercent"] }] },
              { section_type: "active", section_attributes: [{ properties }] },
            ],
          },
        ]),
        [],
      ).items[0]?.use;
    expect(use("AbilityCooldown", "ActiveBonusFireRate")).toBe("attack");
    expect(use("CombatBarrier")).toBe("guard");
    expect(use("SlowPercent")).toBe("enemy");
    expect(use("ActiveBonusMoveSpeed")).toBe("move");
    expect(use("AbilityCooldown")).toBe("any");
  });
});
