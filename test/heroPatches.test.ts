import { expect, test } from "vitest";
import { heroPatches, localizedHeroPatches, stripLocalizedPrefix, type SteamPatchEvent } from "../src/data/patches.ts";

const abilities = [
  { id: 1, name: "Card Trick" },
  { id: 2, name: "Card" },
];
const note = (title: string, lines: string[], pub_date = "2026-11-28T02:00:00Z") => ({
  title,
  pub_date,
  content: lines.map((line) => `<p class="bb_paragraph">${line}</p>`).join(""),
});
const steam = (gid: string, title: string, lines: string[], rtime = 1793393460): SteamPatchEvent => ({
  gid,
  event_name: title,
  rtime32_start_time: rtime,
  announcement_body: { posttime: rtime, body: lines.map((line) => `[p]${line}[/p]`).join("") },
});

test("the lines of one hero are grouped by ability, the hero itself first", () => {
  const [patch] = heroPatches(
    [
      note("Minor Update - 11-26-2026", [
        "[ Heroes ]",
        "- Wraith: Card Trick - Heal reduced from 60 to 45",
        "- Wraith: Card - Fixed a bug",
        "- Wraith: Move speed reduced from 6.7m to 6.5m",
        "- Wraith: Card Trick T3 now also gives &quot;more&quot; cards",
        "- Wraithling: Card Trick - not this hero",
        "Wraith: a sentence of the story",
      ]),
    ],
    "Wraith",
    abilities,
  );
  expect(patch).toEqual({
    at: Date.UTC(2026, 10, 26, 18) / 1000,
    name: null,
    groups: [
      { abilityId: null, lines: ["Move speed reduced from 6.7m to 6.5m"] },
      { abilityId: 1, lines: ["Heal reduced from 60 to 45", 'T3 now also gives "more" cards'] },
      { abilityId: 2, lines: ["Fixed a bug"] },
    ],
  });
});

test("the newest comes first, with its name, and at most four", () => {
  const notes = [1, 2, 3, 4, 5].map((day) => note(`Minor Update - 11-0${day}-2026`, [`- Seven: change ${day}`]));
  notes.push(note("Halloween 2026 + Gameplay Update", ["- Seven: spooky"], "2026-10-30T10:00:00Z"));
  const patches = heroPatches(notes, "Seven", []);
  expect(patches.map(({ groups }) => groups[0]?.lines[0])).toEqual(["change 5", "change 4", "change 3", "change 2"]);
  expect(heroPatches(notes.slice(5), "Seven", [])[0]?.name).toBe("Halloween 2026");
});

test("a preview of a page, another mode and a patch without the hero are left out", () => {
  const preview = note("08-12-2026 Update", ["- Seven: a part of the list", "Read more"]);
  const brawl = note("Street Brawl Hotfix - 12-19-2026", ["- Seven: brawl only"]);
  expect(heroPatches([preview, brawl, note("Minor Update - 11-26-2026", ["- Haze: other"])], "Seven", [])).toEqual([]);
});

test("no part of a tag is left, not even of one that was cut or put inside another", () => {
  const [patch] = heroPatches(
    [note("Minor Update - 11-26-2026", ["- Seven: Radius <scr<script>increased", "- Seven: Heal reduced <script"])],
    "Seven",
    [],
  );
  expect(patch?.groups).toEqual([{ abilityId: null, lines: ["Radius increased", "Heal reduced"] }]);
});

test("strips localized hero and ability prefixes across Valve's formatting conventions", () => {
  // Portuguese with ⚡3 tier marker
  expect(
    stripLocalizedPrefix(
      "● Bruma — Bomba de Fumaça ⚡3: correção da dissipação de malefícios indissipáveis.",
      ["Bruma", "Haze"],
      ["Bomba de Fumaça", "Smoke Bomb"],
    ),
  ).toBe("T3 Correção da dissipação de malefícios indissipáveis.");

  // Spanish inverted "<Ability> de <Hero>:"
  expect(
    stripLocalizedPrefix(
      "- Embestida de hombro de Abrams: se corrigió que los enemigos aturdidos no se ralentizaran.",
      ["Abrams"],
      ["Embestida de hombro", "Shoulder Charge"],
    ),
  ).toBe("Se corrigió que los enemigos aturdidos no se ralentizaran.");

  // French bracketed hero "[Apollon/Apollo] <Ability> :"
  expect(
    stripLocalizedPrefix(
      "- [Apollon/Apollo] Sceau de désengagement : 11 s de temps de récupération au lieu de 12 s.",
      ["Apollon", "Apollo"],
      ["Sceau de désengagement", "Disengaging Sigil"],
    ),
  ).toBe("11 s de temps de récupération au lieu de 12 s.");

  // Polish comma-separated "Abrams, <Ability>:"
  expect(
    stripLocalizedPrefix(
      "– Abrams, Uderzenie z Bara: naprawiono błąd.",
      ["Abrams"],
      ["Uderzenie z Bara", "Shoulder Charge"],
    ),
  ).toBe("Naprawiono błąd.");

  // Russian keeps the full sentence when the ability is embedded inside it
  expect(
    stripLocalizedPrefix(
      "— Пелена: исправлена ошибка, из-за которой «Дымовая шашка» снимала эффекты.",
      ["Пелена", "Haze"],
      ["Дымовая шашка", "Smoke Bomb"],
    ),
  ).toBe("Исправлена ошибка, из-за которой «Дымовая шашка» снимала эффекты.");

  // Japanese full-width colon
  expect(
    stripLocalizedPrefix(
      "- ヘイズ：スモークボム - T3強化時の不具合が修正されました。",
      ["ヘイズ", "Haze"],
      ["スモークボム", "Smoke Bomb"],
    ),
  ).toBe("T3 強化時の不具合が修正されました。");
});

test("localizedHeroPatches aligns Steam translations even with shifted line counts and falls back when untranslated", () => {
  const en = [
    steam("1", "Halloween 2026 + Gameplay Update", [
      "General",
      "- Mid-Boss: change",
      "- Haze: Smoke Bomb - Fixed T3 dispelling debuffs",
    ]),
    steam("2", "Minor Update - 11-26-2026", ["- Haze: Bullet damage increased from 5 to 6"]),
  ];
  const pt = [
    steam("1", "Halloween de 2026 e atualização de jogabilidade", [
      // Missing header line shifts indices by 1
      "● Chefe do meio: ajuste",
      "● [b]Bruma[/b] — Bomba de Fumaça ⚡3: correção da dissipação de malefícios",
    ]),
    // Patch 2 stayed untranslated (identical to English)
    steam("2", "Minor Update - 11-26-2026", ["- Haze: Bullet damage increased from 5 to 6"]),
  ];

  const patches = localizedHeroPatches({
    englishEvents: en,
    localizedEvents: pt,
    fallbackFeed: [],
    hero: { en: "Haze", local: "Bruma" },
    abilities: [{ id: 2, en: "Smoke Bomb", local: "Bomba de Fumaça" }],
  });

  expect(patches).toHaveLength(2);
  // Newest first (11-26 is untranslated -> marked english: true)
  expect(patches[0]).toEqual({
    at: Date.UTC(2026, 10, 26, 18) / 1000,
    name: null,
    english: true,
    groups: [{ abilityId: null, lines: ["Bullet damage increased from 5 to 6"] }],
  });
  // Older Halloween patch is localized in Portuguese
  expect(patches[1]).toEqual({
    at: 1793393460,
    name: "Halloween de 2026",
    groups: [{ abilityId: 2, lines: ["T3 Correção da dissipação de malefícios"] }],
  });
});
