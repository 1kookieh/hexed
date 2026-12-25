import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { itemText, textParts, withGameWords } from "../src/core/itemText.ts";
import type { ItemText, RawItemText, RawProperty } from "../src/core/itemText.ts";

const span = (name: string, text: string, color = ""): string =>
  `<span class="${name}"${color && ` style="color: ${color};"`}>${text}</span>`;

describe("textParts", () => {
  it("keeps the space between parts of different tones", () => {
    expect(textParts(`deals ${span("highlight", "spirit damage")} to`)).toEqual([
      { text: "deals " },
      { text: "spirit damage", tone: "strong" },
      { text: " to" },
    ]);
    expect(textParts(`${span("highlight", "a ")}${span("diminish", "b")}`)).toEqual([
      { text: "a", tone: "strong" },
      { text: " " },
      { text: "b", tone: "dim" },
    ]);
  });

  it("takes the tone from the class and the color, the inner span winning", () => {
    const tone = (color: string): unknown => textParts(span("inline-attribute-label X", "x", color))[0]?.tone;
    expect(["#EC9719", "#ec9719", "#0F9", "#CE90FF", "#123", ""].map(tone)).toEqual([
      "weapon",
      "weapon",
      "vitality",
      "spirit",
      "strong",
      "strong",
    ]);
    expect(textParts(span("highlight", `a ${span("diminish", "b")} c`))).toEqual([
      { text: "a", tone: "strong" },
      { text: " " },
      { text: "b", tone: "dim" },
      { text: " " },
      { text: "c", tone: "strong" },
    ]);
  });

  it("joins neighbours of the same tone", () => {
    expect(textParts(`${span("highlight", "a")} ${span("highlight", "b")}`)).toEqual([{ text: "a b", tone: "strong" }]);
  });

  it("drops icons, unknown tags and placeholders, keeping the text", () => {
    const html = `deals <span class="highlight"><svg><path d="M1"/></svg>\ndamage<svg><title>t</title></svg></span><img src="x.svg"> <b>now</b> {s:x}{g:x:'y'}`;
    expect(textParts(html)).toEqual([{ text: "deals " }, { text: "damage", tone: "strong" }, { text: " now" }]);
    expect(textParts(`<svg a="1"/>x <svg><path/></svg>y`)).toEqual([{ text: "x y" }]);
  });

  it("collapses white space and keeps at most one empty line", () => {
    expect(textParts("<br> a \n\t b <br> c<br><br><br>d <br>")).toEqual([{ text: "a b\nc\n\nd" }]);
  });

  it("decodes entities once", () => {
    expect(textParts("&lt;a&gt; &amp;lt; &quot;b&#39; c&nbsp;d")).toEqual([{ text: `<a> &lt; "b' c d` }]);
  });

  it("never leaks a tag that is not closed", () => {
    expect(textParts(`a <span class="highlight">b`)).toEqual([{ text: "a " }, { text: "b", tone: "strong" }]);
    expect(textParts(`a <span class="highli`)).toEqual([{ text: "a" }]);
    expect(textParts(`a <svg><path d="M1"`)).toEqual([{ text: "a" }]);
    expect(textParts("a</span></span> b")).toEqual([{ text: "a b" }]);
    for (const cut of ["a <", "a </", "a <!-- b"]) expect(textParts(cut)).toEqual([{ text: "a" }]);
    expect(textParts("a <!-- b --> < 5")).toEqual([{ text: "a < 5" }]);
  });

  it("writes a distance with one unit", () => {
    expect(textParts("within 32mm range")).toEqual([{ text: "within 32m range" }]);
  });
});

/** One section with one block that lists the properties by name under `properties`. */
const one = (properties: Record<string, RawProperty>, type = "active"): ItemText =>
  itemText({
    tooltip_sections: [{ section_type: type, section_attributes: [{ properties: Object.keys(properties) }] }],
    properties,
  });
const stat = (value: string, label: string) => ({ value, label });
const values = (...properties: Omit<RawProperty, "label">[]): string[] =>
  properties.map((property) => one({ P: { ...property, label: "L" } })[0]?.blocks[0]?.stats[0]?.value ?? "hidden");

describe("itemText", () => {
  it("takes the kind of a section from the activation when it has none", () => {
    const kind = (activation: string): unknown =>
      itemText({ activation, tooltip_sections: [{ section_attributes: [{ loc_string: "x" }] }] })[0]?.kind;
    expect([kind("press"), kind("passive")]).toEqual(["active", "passive"]);
  });

  it("writes each unit once, with a space only where the postfix has one", () => {
    expect(
      values(
        { value: "11m", postfix: "m" },
        { value: "11m" },
        { value: "1.75m", postfix: " m" },
        { value: "4m", postfix: " m/s" },
        { value: "5.0", postfix: "s" },
        { value: 24, postfix: "s" },
      ),
    ).toEqual(["11m", "11m", "1.75 m", "4 m/s", "5s", "24s"]);
  });

  it("reads a value with a long run of spaces at once", () => {
    const start = performance.now();
    values({ value: `1${" ".repeat(5000)}x\ny` });
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("writes the sign once", () => {
    expect(
      values(
        { value: "6", prefix: "{s:sign}" },
        { value: "-6", prefix: "{s:sign}" },
        { value: "60", prefix: "-" },
        { value: "-20", prefix: "-" },
        { value: "-20", prefix: "+" },
        { value: "+5", prefix: "+" },
      ),
    ).toEqual(["+6", "-6", "-60", "-20", "-20", "+5"]);
  });

  it("hides zero, the off value and what has no number", () => {
    expect(
      values(
        { value: "0m", postfix: " m" },
        { value: "-1", disable_value: "-1" },
        { value: "" },
        { value: null },
        { value: "7", disable_value: "" },
      ),
    ).toEqual(["hidden", "hidden", "hidden", "hidden", "7"]);
  });

  it("never shows a property that is missing or has no label, nor the same one twice", () => {
    const [section] = itemText({
      tooltip_sections: [{ section_attributes: [{ properties: ["Gone", "Bare", "P", "P"] }] }],
      properties: { Bare: { value: "1" }, P: { value: "1", label: "L" } },
    });
    expect(section?.blocks[0]?.stats).toEqual([{ value: "1", label: "L" }]);
  });

  it("puts important and icon entries in main, and elevated stats first", () => {
    const [section] = itemText({
      tooltip_sections: [
        {
          section_attributes: [
            {
              properties: ["A", "B"],
              elevated_properties: ["C"],
              important_properties: ["A", "Status"],
              important_properties_with_icon: [
                { name: "Status", localized_name: "Stun" },
                { name: "A", localized_name: "Again" },
              ],
            },
          ],
        },
      ],
      properties: { A: { value: "1", label: "a" }, B: { value: "2", label: "b" }, C: { value: "3", label: "c" } },
    });
    expect(section?.blocks[0]?.main).toEqual([
      { value: "1", label: "a" },
      { value: "", label: "Stun" },
    ]);
    expect(section?.blocks[0]?.stats).toEqual([
      { value: "3", label: "c" },
      { value: "2", label: "b" },
    ]);
  });

  it("names an icon entry by its own label, with the number only when it shows", () => {
    const icon = (value: string): unknown =>
      itemText({
        tooltip_sections: [
          { section_attributes: [{ important_properties_with_icon: [{ name: "P", localized_name: "Slow" }] }] },
        ],
        properties: { P: { value, label: "L", postfix: "s" } },
      })[0]?.blocks[0]?.main;
    expect(["2", "", "0"].map(icon)).toEqual([[stat("2s", "Slow")], [stat("", "Slow")], undefined]);
  });

  it("finds the cooldown in any list of the section", () => {
    for (const list of ["properties", "elevated_properties", "important_properties"]) {
      const [section] = itemText({
        tooltip_sections: [{ section_attributes: [{ loc_string: "x", [list]: ["AbilityCooldown"] }] }],
        properties: { AbilityCooldown: { value: "9", label: "Cooldown", postfix: "s" } },
      });
      expect(section).toEqual({
        kind: "active",
        cooldown: "9s",
        blocks: [{ text: [{ text: "x" }], main: [], stats: [] }],
      });
    }
  });

  it("moves the cooldown to its section, except in an innate one", () => {
    const properties = {
      AbilityCooldown: { value: 24, label: "Cooldown", postfix: "s", disable_value: "0" },
      P: { value: "1", label: "L" },
    };
    const shown = { blocks: [{ text: [], main: [], stats: [{ value: "1", label: "L" }] }] };
    expect(one(properties)).toEqual([{ kind: "active", cooldown: "24s", ...shown }]);
    expect(one(properties, "innate")).toEqual([{ kind: "innate", ...shown }]);
    expect(one({ ...properties, AbilityCooldown: { ...properties.AbilityCooldown, value: 0 } })).toEqual([
      { kind: "active", ...shown },
    ]);
  });

  it("drops empty blocks and sections, a lone cooldown included", () => {
    expect(one({ AbilityCooldown: { value: 24, label: "Cooldown" } })).toEqual([]);
    expect(itemText({})).toEqual([]);
  });
});

const items = JSON.parse(
  readFileSync(new URL("fixtures/api-item-texts.json", import.meta.url), "utf8"),
) as (RawItemText & {
  name: string;
})[];
const read = (name: string): ItemText => itemText(items.find((item) => item.name === name) ?? {});

describe("real items", () => {
  it("reads Restorative Shot", () => {
    expect(read("Restorative Shot")).toEqual([
      { kind: "innate", blocks: [{ text: [], main: [], stats: [stat("+6%", "Weapon Damage")] }] },
      {
        kind: "passive",
        cooldown: "6s",
        blocks: [
          {
            text: [
              { text: "Your next bullet will " },
              { text: "heal", tone: "strong" },
              { text: " you based on what target you hit." },
            ],
            main: [stat("50", "Healing From Heroes"), stat("20", "Healing From NPCs / Orbs")],
            stats: [],
          },
        ],
      },
    ]);
  });

  it("reads Metal Skin", () => {
    expect(read("Metal Skin")).toEqual([
      { kind: "innate", blocks: [{ text: [], main: [], stats: [stat("+12%", "Bullet Resist")] }] },
      {
        kind: "active",
        cooldown: "24s",
        blocks: [
          {
            text: [{ text: "Become " }, { text: "immune to bullets", tone: "strong" }, { text: "." }],
            main: [],
            stats: [
              stat("-1.5m", "Active Movespeed Penalty"),
              stat("+20%", "Gravity Scale"),
              stat("-20%", "Dash Distance"),
              stat("5s", "Duration"),
            ],
          },
        ],
      },
    ]);
  });

  it("reads Capacitor", () => {
    const strong = (text: string) => ({ text, tone: "strong" });
    expect(read("Capacitor")).toEqual([
      { kind: "innate", blocks: [{ text: [], main: [], stats: [stat("+5%", "Fire Rate")] }] },
      {
        kind: "passive",
        blocks: [
          {
            text: [
              { text: "Your bullets have a chance to " },
              strong("shock"),
              { text: " your target. The " },
              strong("shock"),
              { text: " will jump to a nearby enemy." },
            ],
            main: [stat("37", "Shock Damage"), stat("20%", "Proc Chance")],
            stats: [stat("0.2s", "Max Frequency"), stat("6", "Max Jumps"), stat("10m", "Jump Radius")],
          },
        ],
      },
      {
        kind: "active",
        cooldown: "40s",
        blocks: [
          {
            text: [
              { text: "Launch a projectile that deals " },
              strong("damage"),
              { text: ", applies a strong slow that recovers over time, " },
              strong("prevents Stamina usage"),
              { text: " and " },
              strong("Silences"),
              { text: " their " },
              strong("movement-based items and abilities"),
              { text: "." },
            ],
            main: [stat("100", "Damage"), stat("-60%", "Max Move Speed")],
            stats: [stat("3s", "Slow Duration")],
          },
        ],
      },
    ]);
  });

  it("shows a status by its name", () => {
    const main = read("Silencer").flatMap((section) => section.blocks.flatMap((block) => block.main));
    expect(main).toContainEqual(stat("", "Silenced"));
  });

  it("leaks no markup, placeholder, class name or doubled unit", () => {
    for (const item of items) {
      for (const section of itemText(item)) {
        const texts = [
          section.cooldown ?? "",
          ...section.blocks.flatMap((block) => [
            ...block.text.map((part) => part.text),
            ...[...block.main, ...block.stats].flatMap(({ value, label }) => [value, label]),
          ]),
        ];
        for (const text of texts) expect(text, item.name).not.toMatch(/[<>{}]|undefined|NaN|upgrade_|\dmm\b|m m\b/);
      }
    }
  });
});

describe("an active item whose cooldown no list names", () => {
  const raw = (type: string, value: string): RawItemText => ({
    activation: "press",
    properties: {
      AbilityCooldown: { value, label: "Cooldown", postfix: "s" },
      Damage: { value: "5", label: "Damage" },
    },
    tooltip_sections: [{ section_type: type, section_attributes: [{ properties: ["Damage"] }] }],
  });
  it("still shows it, and only there", () => {
    expect(itemText(raw("active", "35"))[0]).toMatchObject({ kind: "active", cooldown: "35s" });
    expect(itemText(raw("active", "0"))[0]).not.toHaveProperty("cooldown");
    expect(itemText(raw("passive", "35"))[0]).not.toHaveProperty("cooldown");
  });
});

describe("withGameWords", () => {
  const raw: RawItemText = {
    activation: "press",
    properties: {
      SnowRange: { value: "20", postfix: "m" },
      AbilityDuration: { value: "3", loc_token_override: "SnowTime" },
      Known: { value: "1", label: "From the API" },
    },
    tooltip_sections: [
      { section_type: "innate", section_attributes: [{ properties: ["Known"] }] },
      { section_type: "active", section_attributes: [{ properties: ["SnowRange", "AbilityDuration"] }] },
    ],
  };
  const words = new Map([
    ["upgrade_snow_choice_desc", "Pick one"],
    ["upgrade_snow_desc", "Throws {s:SnowRange} of snow that deals {g:citadel_inline_attribute:'SpiritDamage'}."],
    ["InlineAttribute_SpiritDamage", "Spirit Damage"],
    ["SnowRange_label", "Snow Range"],
    ["SnowTime_label", "Snow Time"],
    ["SnowTime_postfix", "s"],
    ["AbilityDuration_label", "Duration"],
    ["Known_label", "From the game"],
  ]);
  const read = (tokens: ReadonlyMap<string, string>): ItemText => itemText(withGameWords(raw, "upgrade_snow", tokens));

  it("fills in the sentence, its numbers and the labels, and keeps the words of the API", () => {
    expect(read(words)).toEqual([
      { kind: "innate", blocks: [{ text: [], main: [], stats: [{ value: "1", label: "From the API" }] }] },
      {
        kind: "active",
        blocks: [
          {
            text: [{ text: "Throws 20 of snow that deals " }, { text: "Spirit Damage", tone: "spirit" }, { text: "." }],
            main: [],
            stats: [
              { value: "20m", label: "Snow Range" },
              { value: "3s", label: "Snow Time" },
            ],
          },
        ],
      },
    ]);
  });

  it("changes nothing without the texts of the game", () => {
    expect(read(new Map())).toEqual(itemText(raw));
  });
});
