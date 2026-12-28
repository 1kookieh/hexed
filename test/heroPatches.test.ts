import { expect, test } from "vitest";
import { heroPatches } from "../src/data/patches.ts";

const abilities = [
  { id: 1, name: "Card Trick" },
  { id: 2, name: "Card" },
];
const note = (title: string, lines: string[], pub_date = "2026-11-28T02:00:00Z") => ({
  title,
  pub_date,
  content: lines.map((line) => `<p class="bb_paragraph">${line}</p>`).join(""),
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
