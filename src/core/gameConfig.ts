/** The two one-line changes in Steam and game settings. Every other byte stays the same. */
import { escapeVdf, findVdf, parseVdf, type VdfNode } from "./vdf.ts";

const FLAG = "-condebug";
const ADDONS = "citadel/addons";

const newlineOf = (text: string): string => (text.includes("\r\n") ? "\r\n" : "\n");
const lineStart = (text: string, at: number): number => text.lastIndexOf("\n", at - 1) + 1;
const insert = (text: string, at: number, added: string): string => text.slice(0, at) + added + text.slice(at);

function appBlock(text: string, appId: string): VdfNode {
  const block = findVdf(parseVdf(text), "UserLocalConfigStore", "Software", "Valve", "Steam", "apps", appId);
  if (!block?.children) throw new Error("This Steam account has never started Deadlock. Open the game once.");
  return block;
}

export function launchOptions(text: string, appId: string): string {
  return findVdf(appBlock(text, appId).children ?? [], "LaunchOptions")?.value ?? "";
}

export const hasCondebug = (options: string): boolean => options.toLowerCase().split(/\s+/).includes(FLAG);

/** Adds -condebug to the launch options and keeps the existing ones. */
export function addCondebug(text: string, appId: string): string {
  const block = appBlock(text, appId);
  const option = findVdf(block.children ?? [], "LaunchOptions");
  if (option) {
    const current = option.value ?? "";
    if (hasCondebug(current)) return text;
    const next = `"${escapeVdf(`${current.trimEnd()} ${FLAG}`.trimStart())}"`;
    return text.slice(0, option.start) + next + text.slice(option.end);
  }
  // Right before the line of the closing brace, with one more level of indentation.
  const closing = lineStart(text, block.end);
  const indent = text.slice(closing, block.end);
  const line = `${indent}\t"LaunchOptions"\t\t"${FLAG}"${newlineOf(text)}`;
  if (indent.trim() !== "") throw new Error("localconfig.vdf has an unknown layout");
  return insert(text, closing, line);
}

function searchPaths(text: string): VdfNode {
  const block = findVdf(parseVdf(text), "GameInfo", "FileSystem", "SearchPaths");
  if (!block?.children) throw new Error("gameinfo.gi has no SearchPaths. Verify the game files in Steam.");
  return block;
}

const isAddons = ({ key, value }: VdfNode): boolean => key.toLowerCase() === "game" && value?.toLowerCase() === ADDONS;

export const hasAddons = (text: string): boolean => (searchPaths(text).children ?? []).some(isAddons);

/** Adds the line that makes the game load the addons folder, before the game's own paths. */
export function addAddons(text: string): string {
  if (hasAddons(text)) return text;
  const first = searchPaths(text).children?.find(({ key }) => !/^game_/i.test(key));
  if (!first) throw new Error("gameinfo.gi has no game paths. Verify the game files in Steam.");
  const at = lineStart(text, first.start);
  const indent = /^\s*/.exec(text.slice(at))?.[0] ?? "";
  return insert(text, at, `${indent}Game\t\t\t\t${ADDONS}${newlineOf(text)}`);
}

/** Undoes addAddons. */
export function removeAddons(text: string): string {
  const line = searchPaths(text).children?.find(isAddons);
  if (!line) return text;
  const end = text.indexOf("\n", line.end);
  return text.slice(0, lineStart(text, line.start)) + text.slice(end < 0 ? text.length : end + 1);
}
