/** The two small changes in Steam and game settings. Every other byte stays the same. */
import { escapeVdf, findVdf, parseVdf, type VdfNode } from "./vdf.ts";
import { t } from "./text.ts";

const FLAG = "-condebug";
const ADDONS = "citadel/addons";

const newlineOf = (text: string): string => (text.includes("\r\n") ? "\r\n" : "\n");
const lineStart = (text: string, at: number): number => text.lastIndexOf("\n", at - 1) + 1;
const insert = (text: string, at: number, added: string): string => text.slice(0, at) + added + text.slice(at);

function appBlock(text: string, appId: string): VdfNode {
  const block = findVdf(parseVdf(text), "UserLocalConfigStore", "Software", "Valve", "Steam", "apps", appId);
  if (!block?.children) throw new Error(t("This Steam account has never started Deadlock. Open the game once."));
  return block;
}

/** Null when the game has no launch options at all. */
export const launchOptions = (text: string, appId: string): string | null =>
  findVdf(appBlock(text, appId).children ?? [], "LaunchOptions")?.value ?? null;

export const hasCondebug = (options: string): boolean => options.toLowerCase().split(/\s+/).includes(FLAG);

/** Changes the launch options of the game and nothing else. Null takes the line out. */
export function setLaunchOptions(text: string, appId: string, options: string | null): string {
  const block = appBlock(text, appId);
  const option = findVdf(block.children ?? [], "LaunchOptions");
  if (option && options === null) {
    const next = text.indexOf("\n", option.end);
    return text.slice(0, lineStart(text, option.start)) + (next < 0 ? "" : text.slice(next + 1));
  }
  if (options === null) return text;
  if (option) return `${text.slice(0, option.start)}"${escapeVdf(options)}"${text.slice(option.end)}`;
  // Right before the line of the closing brace, with one more level of indentation.
  const closing = lineStart(text, block.end);
  const indent = text.slice(closing, block.end);
  const line = `${indent}\t"LaunchOptions"\t\t"${escapeVdf(options)}"${newlineOf(text)}`;
  if (indent.trim() !== "") throw new Error(t("localconfig.vdf has an unknown layout"));
  return insert(text, closing, line);
}

/** Adds -condebug to the launch options and keeps the existing ones. */
export function addCondebug(text: string, appId: string): string {
  const current = launchOptions(text, appId) ?? "";
  if (hasCondebug(current)) return text;
  return setLaunchOptions(text, appId, `${current.trimEnd()} ${FLAG}`.trimStart());
}

/** Undoes addCondebug. What the player wrote before or after it stays. */
export function removeCondebug(text: string, appId: string): string {
  const current = launchOptions(text, appId);
  if (current === null || !hasCondebug(current)) return text;
  const rest = current.replace(/(^|\s+)-condebug(?=\s|$)/gi, "").trimStart();
  return setLaunchOptions(text, appId, rest || null);
}

function searchPaths(text: string): VdfNode {
  const block = findVdf(parseVdf(text), "GameInfo", "FileSystem", "SearchPaths");
  if (!block?.children) throw new Error("gameinfo.gi has no SearchPaths. Verify the game files in Steam.");
  return block;
}

const MARK = "// Hexed";
/**
 * Without a "Mod" and a "Write" key the game takes the first "Game" folder for both. That would be the addons folder,
 * and then Deadlock does not start: "Unable to read default keybinding configuration". Valve's own file has neither.
 */
const BASE_KEYS = ["Mod", "Write"] as const;
const BASE_FOLDERS = ["citadel", "core"] as const;

const isAddons = ({ key, value }: VdfNode): boolean => key.toLowerCase() === "game" && value?.toLowerCase() === ADDONS;
const missingKeys = (paths: readonly VdfNode[]): readonly string[] =>
  BASE_KEYS.filter((name) => !paths.some(({ key }) => key.toLowerCase().split("+").includes(name.toLowerCase())));

/** The file names the addons folder. The game may still not start with it. */
export const namesAddons = (text: string): boolean => (searchPaths(text).children ?? []).some(isAddons);

/** The game loads the addons folder, and starts with it. */
export function hasAddons(text: string): boolean {
  const paths = searchPaths(text).children ?? [];
  return paths.some(isAddons) && missingKeys(paths).length === 0;
}

/** Adds the lines that make the game load the addons folder, before the game's own paths. */
export function addAddons(text: string): string {
  if (hasAddons(text)) return text;
  const paths = searchPaths(text).children ?? [];
  const first = paths.find(({ key }) => !/^game_/i.test(key));
  if (!first) throw new Error("gameinfo.gi has no game paths. Verify the game files in Steam.");
  const at = lineStart(text, first.start);
  const indent = /^\s*/.exec(text.slice(at))?.[0] ?? "";
  const lines = [
    ...(paths.some(isAddons) ? [] : [["Game", ADDONS]]),
    ...missingKeys(paths).flatMap((key) => BASE_FOLDERS.map((folder) => [key, folder])),
  ];
  const added = lines.map(([key, folder]) => `${indent}${key}\t\t\t\t${folder} ${MARK}${newlineOf(text)}`);
  return insert(text, at, added.join(""));
}

/**
 * Undoes addAddons. Call it only for a file where Hexed added the addons line. Up to version 1.1.0 that line had no mark.
 * Next to a marked line, one without the mark is of another program. It stays, and the game still needs Mod and Write.
 */
export function removeAddons(text: string): string {
  const paths = searchPaths(text).children ?? [];
  const lineOf = ({ start, end }: VdfNode): [number, number] => {
    const next = text.indexOf("\n", end);
    return [lineStart(text, start), next < 0 ? text.length : next + 1];
  };
  const isOurs = (path: VdfNode): boolean =>
    text
      .slice(...lineOf(path))
      .trimEnd()
      .endsWith(MARK);
  const [marked, unmarked] = [true, false].map((mark) => paths.some((path) => isAddons(path) && isOurs(path) === mark));
  const isUndone = (path: VdfNode): boolean =>
    marked && unmarked ? isAddons(path) && isOurs(path) : isAddons(path) || isOurs(path);
  return paths.filter(isUndone).reduceRight((rest, path) => {
    const [start, end] = lineOf(path);
    return rest.slice(0, start) + rest.slice(end);
  }, text);
}
