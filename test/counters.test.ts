import { expect, test } from "vitest";
import { toAssets } from "../src/data/assets.ts";
import { itemSchema } from "../src/data/schemas.ts";

const isCounter = (className: string, slot: string, properties: Record<string, string>): boolean | undefined => {
  const raw = itemSchema.parse([
    {
      ...{
        id: 1,
        class_name: className,
        name: "Item",
        type: "upgrade",
        cost: 3200,
        item_tier: 3,
        item_slot_type: slot,
      },
      ...{ shopable: true, is_active_item: false },
      properties: Object.fromEntries(Object.entries(properties).map(([name, value]) => [name, { value }])),
    },
  ]);
  return toAssets([], raw, []).items[0]?.counter;
};

test("a resistance that grows with each hit counts by what it reaches", () => {
  // Escalating Resilience on 2026-12-30.
  const grows = { BulletResistPerStack: "2", BaseAttackDamagePercent: "18", BonusHealth: "75" };
  expect(isCounter("upgrade_reinforcing_casings", "weapon", { ...grows, MaxArmorStacks: "30" })).toBe(true);
  expect(isCounter("upgrade_reinforcing_casings", "weapon", { ...grows, MaxArmorStacks: "2" })).toBe(false);
});

test("an effect without a number in the API is known by the name of its item", () => {
  expect(isCounter("upgrade_aprounds", "weapon", {})).toBe(true);
  expect(isCounter("upgrade_rescue_beam", "vitality", {})).toBe(true);
  expect(isCounter("upgrade_other", "weapon", {})).toBe(false);
});
