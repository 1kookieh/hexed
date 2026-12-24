/**
 * The pages of the app come from "hexed://app/", which only reads the folder of the built pages. A page on "file://"
 * could read any file of the computer.
 */
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve } from "node:path";

export const PAGES_SCHEME = "hexed";
export const PAGES_URL = `${PAGES_SCHEME}://app/index.html`;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** The file of an address, or null when it is not one of the pages. */
export function pageFile(root: string, address: string): string | null {
  try {
    const { host, pathname } = new URL(address);
    const file = resolve(root, `.${decodeURIComponent(pathname)}`);
    const inside = relative(root, file);
    const isInside = inside !== "" && !inside.startsWith("..") && !isAbsolute(inside) && !/[:\0]/.test(inside);
    return host === "app" && isInside && extname(file) in TYPES ? file : null;
  } catch {
    return null;
  }
}

export async function servePage(root: string, { method, url }: { method: string; url: string }): Promise<Response> {
  const file = method === "GET" ? pageFile(root, url) : null;
  const bytes = file && (await readFile(file).catch(() => null));
  if (!file || !bytes) return new Response(null, { status: 404 });
  const headers = { "Content-Type": TYPES[extname(file)] ?? "", "X-Content-Type-Options": "nosniff" };
  return new Response(new Uint8Array(bytes), { headers });
}
