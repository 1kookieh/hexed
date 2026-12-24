/**
 * The text of a compiled page of the game (".vxml_c"). The page belongs to Valve, so Hexed does not carry a copy: the mod
 * is made from the game of the player.
 */
import { decodeKv3, type Kv3Value } from "./kv3.ts";

const MAX_BLOCKS = 32;

/** The block with the page as a tree, in KV3. */
function treeBlock(resource: Buffer): Buffer {
  const [first, count] = [8 + resource.readUInt32LE(8), resource.readUInt32LE(12)];
  for (let index = 0; index < Math.min(count, MAX_BLOCKS); index++) {
    const at = first + index * 12;
    if (resource.toString("latin1", at, at + 4) !== "LaCo") continue;
    const start = at + 4 + resource.readUInt32LE(at + 4);
    return resource.subarray(start, start + resource.readUInt32LE(at + 8));
  }
  throw new Error("The page of the game has no layout");
}

function fieldsOf({ value }: Kv3Value): Map<string, Kv3Value> {
  if (!Array.isArray(value)) throw new Error("The page of the game has an unknown shape");
  return new Map(value.filter((entry): entry is [string, Kv3Value] => Array.isArray(entry)));
}
const textOf = (field: Kv3Value | undefined): string => (typeof field?.value === "string" ? field.value : "");
const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
const nameOf = (text: string): string => {
  if (!/^[A-Za-z_][\w-]*$/.test(text)) throw new Error("The page of the game has an unknown name");
  return text;
};

/** A value, or the address of another file of the game. */
function valueOf(node: Map<string, Kv3Value> | undefined): string {
  const text = escape(textOf(node?.get("name")));
  return textOf(node?.get("eType")).startsWith("REFERENCE") ? `s2r://${text}` : text;
}

/** A node with one child has "child", and one with more has "vecChildren". */
function childrenOf(fields: Map<string, Kv3Value>): Map<string, Kv3Value>[] {
  const [one, more] = [fields.get("child"), fields.get("vecChildren")];
  const list = more && Array.isArray(more.value) ? (more.value as Kv3Value[]) : [];
  return [...(one ? [one] : []), ...list].map(fieldsOf);
}

function write(node: Map<string, Kv3Value>, depth: number): string {
  const [indent, name, children] = ["\t".repeat(depth), textOf(node.get("name")), childrenOf(node)];
  const inside = (list = children): string => list.map((child) => write(child, depth + 1)).join("");
  const element = (tag: string, attributes = "", list = children): string =>
    list.length > 0
      ? `${indent}<${tag}${attributes}>\n${inside(list)}${indent}</${tag}>\n`
      : `${indent}<${tag}${attributes} />\n`;
  switch (textOf(node.get("eType"))) {
    case "ROOT":
      return element("root");
    case "STYLES":
      return element("styles");
    case "SNIPPETS":
      return element("snippets");
    case "SNIPPET":
      return element("snippet", ` name="${escape(name)}"`);
    case "INCLUDE":
      return `${indent}<include src="${valueOf(children[0])}" />\n`;
    case "PANEL": {
      const isAttribute = (child: Map<string, Kv3Value>): boolean => textOf(child.get("eType")) === "PANEL_ATTRIBUTE";
      const attributes = children
        .filter(isAttribute)
        .map((child) => ` ${nameOf(textOf(child.get("name")))}="${valueOf(childrenOf(child)[0])}"`);
      const panels = children.filter((child) => !isAttribute(child));
      return element(nameOf(name), attributes.join(""), panels);
    }
    default:
      // A page with something new could lose it here, and the shop would break.
      throw new Error("The page of the game has an unknown part");
  }
}

export function layoutText(resource: Buffer): string {
  const root = fieldsOf(decodeKv3(treeBlock(resource)).root).get("m_AST");
  const page = root && fieldsOf(root).get("m_pRoot");
  if (!page) throw new Error("The page of the game has no layout");
  return write(fieldsOf(page), 0);
}
