import { expect, test } from "vitest";
import {
  addAddons,
  addCondebug,
  hasAddons,
  launchOptions,
  removeAddons,
  removeCondebug,
} from "../src/core/gameConfig.ts";
import { findVdf, parseVdf } from "../src/core/vdf.ts";

const config = (app: string): string =>
  `"UserLocalConfigStore"\n{\n\t"apps"\n\t{\n\t\t"1422450"\n\t\t{\n\t\t\t"LaunchOptions"\t\t"decoy"\n\t\t}\n\t}\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"steam"\n\t\t\t{\n\t\t\t\t"apps"\n\t\t\t\t{\n\t\t\t\t\t"1422450"\n\t\t\t\t\t{\n${app}\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n`;
const line = (options: string): string => `\t\t\t\t\t\t"LaunchOptions"\t\t"${options}"\n`;

test("adds -condebug and keeps the other options and every other byte", () => {
  const text = config(line('+exec \\"my file\\" -novid'));
  expect(addCondebug(text, "1422450")).toBe(config(line('+exec \\"my file\\" -novid -condebug')));
  const empty = config('\t\t\t\t\t\t"LastPlayed"\t\t"1"\n');
  const added = addCondebug(empty, "1422450");
  expect(added).toBe(config(`\t\t\t\t\t\t"LastPlayed"\t\t"1"\n${line("-condebug")}`));
  expect(launchOptions(added, "1422450")).toBe("-condebug");
  expect(addCondebug(added, "1422450")).toBe(added);
  expect(addCondebug(config(line("")), "1422450")).toBe(config(line("-condebug")));
  expect(() => addCondebug(empty, "10")).toThrow("Open the game once");
});

const gameinfo = `"GameInfo"\r\n{\r\n\tnomodels 1 // comment { "\r\n\tFileSystem\r\n\t{\r\n\t\tSearchPaths\r\n\t\t{\r\n\t\t\t// Game citadel/addons\r\n\t\t\tGame_LowViolence\tcitadel_lv [$WIN32]\r\n\r\n\t\t\tGame\t\t\t\tcitadel\r\n\t\t\tGame\t\t\t\tcore\r\n\t\t}\r\n\t}\r\n}\r\n`;

const ours = (key: string, folder: string): string => `\t\t\t${key}\t\t\t\t${folder} // Hexed\r\n`;
const base = ours("Mod", "citadel") + ours("Mod", "core") + ours("Write", "citadel") + ours("Write", "core");
const before = (added: string, text = gameinfo): string => text.replace("\t\t\tGame\t\t\t\tcitadel\r\n", `${added}$&`);

test("adds the addons folder with the Mod and Write paths that the game needs to start, and undoes it", () => {
  expect(hasAddons(gameinfo)).toBe(false);
  const added = addAddons(gameinfo);
  expect(added).toBe(before(ours("Game", "citadel/addons") + base));
  expect(hasAddons(added)).toBe(true);
  expect(addAddons(added)).toBe(added);
  expect(removeAddons(added)).toBe(gameinfo);
  expect(() => addAddons('"GameInfo" { }')).toThrow("SearchPaths");
});

test("repairs an addons line that has no Mod and Write paths, and leaves a second line of another program", () => {
  const foreign = before("\t\t\tGame\t\t\t\tcitadel/addons\r\n");
  expect(hasAddons(foreign)).toBe(false);
  const repaired = addAddons(foreign);
  expect(hasAddons(repaired)).toBe(true);
  expect(repaired.match(/Game\t+citadel\/addons/g)).toHaveLength(1);
  // Up to 1.1.0 our own line had no mark.
  expect(removeAddons(repaired)).toBe(gameinfo);
  const both = repaired.replace("\t\t\tGame\t\t\t\tcitadel/addons\r\n", `$&${ours("Game", "citadel/addons")}`);
  expect(removeAddons(both)).toBe(repaired);
});

test("keeps the Mod and Write paths that are already there", () => {
  const complete = before("\t\t\tGame+Mod\t\tcitadel\r\n\t\t\tWrite\t\t\t\tcitadel\r\n");
  const added = addAddons(complete);
  expect(added.match(/\/\/ Hexed/g)).toHaveLength(1);
  expect(removeAddons(added)).toBe(complete);
});

test("refuses text that is cut or unbalanced", () => {
  for (const text of ['"a" {', '"a" { "b" }', "}", '{ "a" "b" }', '"a"']) expect(() => parseVdf(text)).toThrow();
  expect(findVdf(parseVdf('A { "b" "c\\\\d" }'), "a", "B")?.value).toBe("c\\d");
});

test("a hostile text file ends in an error, and quickly", () => {
  const start = performance.now();
  expect(() => parseVdf(`"${'\\"'.repeat(200_000)}`)).toThrow("ends too early");
  expect(() => parseVdf('"a" {'.repeat(100_000))).toThrow("ends too early");
  expect(() => parseVdf(" ".repeat(32 * 1024 * 1024 + 1))).toThrow("too large");
  expect(performance.now() - start).toBeLessThan(3000);
});

test("undoing -condebug leaves what the player wrote before and after it, and a line that did not exist leaves", () => {
  const file = (options: string | null): string =>
    [
      '"UserLocalConfigStore"\n{\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n\t\t\t"Steam"\n\t\t\t{\n\t\t\t\t"apps"\n\t\t\t\t{',
      '\t\t\t\t\t"1422450"\n\t\t\t\t\t{\n\t\t\t\t\t\t"LastPlayed"\t\t"1"',
      ...(options === null ? [] : [`\t\t\t\t\t\t"LaunchOptions"\t\t"${options}"`]),
      "\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n",
    ].join("\n");
  const undo = (text: string): string => removeCondebug(text, "1422450");
  for (const before of [null, "-novid", '-novid +exec \\"my file.cfg\\"'])
    expect(undo(addCondebug(file(before), "1422450"))).toBe(file(before));
  // Changed after Hexed: only our word goes.
  expect(undo(file("-novid -condebug -high"))).toBe(file("-novid -high"));
  expect(undo(file("-condebugger"))).toBe(file("-condebugger"));
});
