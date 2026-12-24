import { expect, test } from "vitest";
import { addAddons, addCondebug, hasAddons, launchOptions, removeAddons } from "../src/core/gameConfig.ts";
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

test("adds the addons line before the game's paths and removes only that line", () => {
  expect(hasAddons(gameinfo)).toBe(false);
  const added = addAddons(gameinfo);
  expect(added).toBe(gameinfo.replace("\t\t\tGame\t\t\t\tcitadel\r\n", "\t\t\tGame\t\t\t\tcitadel/addons\r\n$&"));
  expect(addAddons(added)).toBe(added);
  expect(removeAddons(added)).toBe(gameinfo);
  expect(() => addAddons('"GameInfo" { }')).toThrow("SearchPaths");
});

test("refuses text that is cut or unbalanced", () => {
  for (const text of ['"a" {', '"a" { "b" }', "}", '{ "a" "b" }', '"a"']) expect(() => parseVdf(text)).toThrow();
  expect(findVdf(parseVdf('A { "b" "c\\\\d" }'), "a", "B")?.value).toBe("c\\d");
});
