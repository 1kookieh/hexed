/** The file that the game loads: a VPK with the shop layout of the game plus our script, both as compiled resources. */
import { crc32 } from "node:zlib";
import type { BrokerMarks } from "./broker.ts";
import { t } from "./text.ts";

const SIGNATURE = 0x55aa1234;
const LAYOUT = "panorama/layout/citadel_shop_mods_build.vxml_c";
/** Only our package has this folder, so it also tells our file from the ones of other mods. */
const SCRIPT = "panorama/scripts/hexed/match_build.vts_c";
/** The page of the game that the script was written for. After a change by Valve, ours could break the shop. */
export const GAME_LAYOUT = { path: LAYOUT, crc: 0xb4146041 };

const u16 = (value: number): Buffer => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
};
const u32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};

/** A Source 2 resource with one DATA block. */
function resource(version: number, data: Buffer): Buffer {
  const header = 32;
  return Buffer.concat([
    ...[u32(header + data.length), u16(12), u16(version), u32(8), u32(1)],
    ...[Buffer.from("DATA"), u32(12), u32(data.length), u32(0), data],
  ]);
}

export interface VpkEntry {
  path: string;
  crc: number;
  /** From the start of the data, which comes right after the tree. */
  offset: number;
  length: number;
  /** Number of the file with the data. IN_INDEX is the file of the list itself. */
  archive: number;
  /** The start of the file, when the list has it. "length" counts only the rest. */
  preload: Buffer;
}
export const IN_INDEX = 0x7fff;

export function encodeVpk(files: { path: string; data: Buffer }[]): Buffer {
  const tree: Buffer[] = [];
  let offset = 0;
  for (const { path, data } of files) {
    const [, folder = "", name = "", extension = ""] = /^(.*)\/([^/]+)\.(\w+)$/.exec(path) ?? [];
    for (const text of [extension, folder, name]) tree.push(Buffer.from(`${text}\0`));
    tree.push(u32(crc32(data)), u16(0), u16(IN_INDEX), u32(offset), u32(data.length), u16(0xffff));
    tree.push(Buffer.alloc(2)); // No more names in the folder, and no more folders for the extension.
    offset += data.length;
  }
  tree.push(Buffer.alloc(1));
  const body = Buffer.concat(tree);
  return Buffer.concat([u32(SIGNATURE), u32(1), u32(body.length), body, ...files.map(({ data }) => data)]);
}

/** Size of the header and of the tree, from the first 12 bytes. */
export function vpkSizes(start: Buffer): { header: number; tree: number } {
  const version = start.length >= 12 && start.readUInt32LE(0) === SIGNATURE ? start.readUInt32LE(4) : 0;
  if (version !== 1 && version !== 2) throw new Error("This file is not a VPK package");
  return { header: version === 1 ? 12 : 28, tree: start.readUInt32LE(8) };
}

/** The files that a package lists. "tree" is what comes right after the header. */
export function readVpkTree(tree: Buffer): VpkEntry[] {
  const entries: VpkEntry[] = [];
  let at = 0;
  const text = (): string => {
    const end = tree.indexOf(0, at);
    if (end < 0) throw new Error("The VPK package is cut");
    const value = tree.toString("utf8", at, end);
    at = end + 1;
    return value;
  };
  // Some packers write the folder of a file at the root as "" and not " ", and "" is also the end of the list. A file
  // comes next when a name and the end mark of its entry follow. The next extension has only text there.
  const isRoot = (): boolean => {
    const end = tree.indexOf(0, at);
    return end > at && end + 19 <= tree.length && tree.readUInt16LE(end + 17) === 0xffff;
  };
  for (let extension = text(); extension; extension = text()) {
    for (let folder = text(); folder || isRoot(); folder = text()) {
      for (let name = text(); name; name = text()) {
        if (at + 18 > tree.length) throw new Error("The VPK package is cut");
        const path = `${folder === " " || !folder ? "" : `${folder}/`}${name}.${extension}`;
        const [crc, preload] = [tree.readUInt32LE(at), tree.readUInt16LE(at + 4)];
        const [archive, offset] = [tree.readUInt16LE(at + 6), tree.readUInt32LE(at + 8)];
        const length = tree.readUInt32LE(at + 12);
        entries.push({ path, crc, archive, offset, length, preload: tree.subarray(at + 18, at + 18 + preload) });
        at += 18 + preload;
      }
    }
  }
  return entries;
}

/** Only our files. A package that a tool joined from ours and other mods belongs to the player. */
export const isOurs = (entries: readonly VpkEntry[]): boolean =>
  entries.length === 2 && [LAYOUT, SCRIPT].every((file) => entries.some(({ path }) => path === file));
export const changesShop = (entries: readonly VpkEntry[]): boolean => entries.some(({ path }) => path === LAYOUT);

/** Kind of each file by where the game keeps it. The first that matches wins. */
const KINDS: [RegExp, () => string][] = [
  [/^panorama\/|^resource\//, () => t("Interface")],
  [/^sounds?\/|^soundevents\/|\.vsnd_c$/, () => t("Sounds")],
  [/^particles\//, () => t("Effects")],
  [/^models\/|^materials\/|^characters\/|\.v(?:mdl|mat|tex)_c$/, () => t("Looks")],
  [/^maps\//, () => t("Map")],
  [/^scripts\//, () => t("Game text and values")],
];
/** What a mod changes, in words, most files first. */
export function changesOf(entries: readonly VpkEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const { path } of entries) {
    const kind = KINDS.find(([pattern]) => pattern.test(path))?.[1]() ?? t("Other files");
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([kind]) => kind);
}

export interface ModPackage {
  version: string;
  bytes: Buffer;
}

/** What the script needs to write on the cards of the Broker: IDs by folded name, in every language of the game. */
export interface BrokerLabels {
  items: Record<string, number>;
  heroes: Record<string, number>;
  marks: BrokerMarks;
}

/** A value as source code. Only ASCII, so the encoding of the file does not matter. */
const literal = (value: unknown): string =>
  JSON.stringify(value).replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

export interface ModSource {
  /** The file in mod/. */
  script: string;
  version: string;
  labels?: BrokerLabels | null;
  /** Selects the match build in the shop. Without it, the build that the player chose stays selected. */
  select?: boolean;
}

/** The layout is the page of the game of the player. The same sources and version always give the same bytes. */
export function buildModPackage(sources: ModSource & { layout: string }): ModPackage {
  const { version } = sources;
  const [layout, script] = [sources.layout, sources.script].map((text) => text.replaceAll("\r\n", "\n"));
  const include = '\t<scripts>\n\t\t<include src="s2r://panorama/scripts/hexed/match_build.vts" />\n\t</scripts>\n';
  if (layout?.split("</styles>\n").length !== 2) throw new Error("The page of the game has no place for the script");
  if (script?.split("__VERSION__").length !== 2) throw new Error("The script of the mod has no place for the version");
  if (script.split("__LABELS__").length !== 2) throw new Error("The script of the mod has no place for the labels");
  if (script.split("__SELECT__").length !== 2) throw new Error("The script of the mod has no place for the selection");
  const code = script
    .replace("__VERSION__", version)
    .replace("__SELECT__", String(sources.select ?? false))
    .replace("__LABELS__", () => literal(sources.labels ?? null));
  const xml = Buffer.from(layout.replace("</styles>\n", `</styles>\n${include}`));
  const data = Buffer.concat([u32(crc32(xml)), u16(0), xml]);
  return {
    version,
    bytes: encodeVpk([
      { path: LAYOUT, data: resource(3, data) },
      { path: SCRIPT, data: resource(2, Buffer.from(code)) },
    ]),
  };
}
