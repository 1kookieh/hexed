/** Valve's text KeyValues: localconfig.vdf, loginusers.vdf, libraryfolders.vdf and gameinfo.gi. */

export interface VdfNode {
  key: string;
  value?: string;
  children?: VdfNode[];
  /** Position of the value in the text, or of the inside of the braces, to edit without touching the rest. */
  start: number;
  end: number;
}

interface Token {
  kind: "text" | "open" | "close";
  text: string;
  start: number;
  end: number;
}

/** The largest one, localconfig.vdf, has some hundred KB. */
const MAX_LENGTH = 32 * 1024 * 1024;

function* tokens(text: string): Generator<Token> {
  if (text.length > MAX_LENGTH) throw new Error("A Valve text file is too large");
  // Comments and conditions such as [$WIN32] are skipped, like white space. One that does not close ends with its line.
  const pattern = /\/\/[^\n]*|\[[^\]\n]*\]?|"((?:\\[\s\S]|[^"\\])*)"|([{}])|[^\s{}"]+|"/g;
  for (const match of text.matchAll(pattern)) {
    const [whole, quoted, brace] = match;
    const start = match.index;
    const end = start + whole.length;
    // Without this, a quote that never closes would be looked for again from every other quote.
    if (whole === '"') throw new Error("A Valve text file ends too early");
    if (brace) yield { kind: brace === "{" ? "open" : "close", text: brace, start, end };
    else if (quoted !== undefined) yield { kind: "text", text: unescape(quoted), start, end };
    else if (!whole.startsWith("//") && !whole.startsWith("[")) yield { kind: "text", text: whole, start, end };
  }
}

const unescape = (text: string): string =>
  text.replace(/\\([\s\S])/g, (_, char: string) => ({ n: "\n", t: "\t" })[char] ?? char);
export const escapeVdf = (text: string): string =>
  text.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n").replace(/\t/g, "\\t");

export function parseVdf(text: string): VdfNode[] {
  const root: VdfNode = { key: "", children: [], start: 0, end: text.length };
  const stack = [root];
  let key: Token | null = null;
  for (const token of tokens(text)) {
    const parent = stack.at(-1);
    if (!parent?.children) throw new Error("Unbalanced braces in a Valve text file");
    if (token.kind === "open") {
      if (!key) throw new Error("Block without a name in a Valve text file");
      const node: VdfNode = { key: key.text, children: [], start: token.end, end: token.end };
      parent.children.push(node);
      stack.push(node);
      key = null;
    } else if (token.kind === "close") {
      if (key || stack.length === 1) throw new Error("Unbalanced braces in a Valve text file");
      parent.end = token.start;
      stack.pop();
    } else if (key) {
      parent.children.push({ key: key.text, value: token.text, start: token.start, end: token.end });
      key = null;
    } else key = token;
  }
  if (stack.length !== 1 || key) throw new Error("A Valve text file ends too early");
  return root.children ?? [];
}

/** Follows a path of names. Steam changes the case between versions, so the case does not matter. */
export function findVdf(nodes: readonly VdfNode[], ...path: string[]): VdfNode | undefined {
  let list: readonly VdfNode[] = nodes;
  let found: VdfNode | undefined;
  for (const name of path) {
    found = list.find((node) => node.key.toLowerCase() === name.toLowerCase());
    if (!found) return undefined;
    list = found.children ?? [];
  }
  return found;
}
