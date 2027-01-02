import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANGUAGE_CODES } from "../src/core/text.ts";

const SITE = join(import.meta.dirname, "..", "website");
const files = readdirSync(SITE, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
const pages = files
  .filter(({ name }) => name.endsWith(".html"))
  .map(({ name, parentPath }) => readFileSync(join(parentPath, name), "utf8"));
const page = pages.join("\n");

describe("website", () => {
  const vercel = readFileSync(join(SITE, "vercel.json"), "utf8");
  it("only has what a page is made of", () => {
    // How Vercel puts it online.
    const settings = "vercel.json";
    const kinds = [".html", ".css", ".js", ".svg", ".webp", ".png", ".jpg", ".mp4", ".woff2", ".txt", ".xml"];
    expect(
      files.map((file) => file.name).filter((name) => name !== settings && !kinds.includes(extname(name))),
    ).toEqual([]);
  });

  it("has every file that the page and its styles ask for", () => {
    const styles = readFileSync(join(SITE, "style.css"), "utf8");
    const asked = [
      ...[...page.matchAll(/(?:src|href|poster)="([^"#:]+)"/g)].map((match) => match[1] ?? ""),
      ...[...styles.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1] ?? ""),
    ];
    expect(asked.length).toBeGreaterThan(50);
    expect(
      asked.filter((name) => !name.startsWith("/download/") && name !== "/discord" && !existsSync(join(SITE, name))),
    ).toEqual([]);
  });

  it("redirects /discord to the invite without caching it permanently", () => {
    const { redirects } = JSON.parse(vercel) as {
      redirects: { source: string; destination: string; permanent?: boolean }[];
    };
    const discord = redirects.find(({ source }) => source === "/discord");
    expect(discord?.destination).toMatch(/^https:\/\/discord\.gg\/[A-Za-z0-9]+$/);
    expect(discord?.permanent).toBe(false);
  });

  it("gives each download an address of its own, which leads to the file of the release", () => {
    const links = new Set([...page.matchAll(/href="([^"]+\.exe)"/g)].map((match) => match[1] ?? ""));
    expect([...links].sort()).toEqual(["/download/Hexed-portable.exe", "/download/Hexed-setup.exe"]);
    const { redirects } = JSON.parse(vercel) as { redirects: { source: string; destination: string }[] };
    const assets: Record<string, string> = { portable: "portable", setup: "(?:setup|installer)" };
    for (const [kind, asset] of Object.entries(assets))
      expect(redirects.find(({ source }) => source === `/download/Hexed-${kind}.exe`)?.destination).toMatch(
        new RegExp(`/releases/download/v([\\d.]+)/Hexed-\\1-${asset}\\.exe$`),
      );
    for (const text of pages.filter((html) => html.includes('class="pick"')))
      expect(text).toContain("https://apps.microsoft.com/detail/9PNDDV7C6XH5");
  });

  it("downloads one version only, the one of the README", () => {
    const readme = readFileSync(join(SITE, "..", "README.md"), "utf8");
    const versions = [...(vercel + readme).matchAll(/releases\/download\/v([\d.]+)\/Hexed-([\d.]+)-/g)].flatMap((m) => [
      m[1],
      m[2],
    ]);
    const shown = [...page.matchAll(/class="version">([\d.]+)</g)].map((match) => match[1]);
    expect(shown).toHaveLength(LANGUAGE_CODES.length);
    versions.push(...shown);
    expect(new Set(versions).size).toBe(1);
  });

  it("has a page for each language of the app, and each page leads to all of them", () => {
    const folders = LANGUAGE_CODES.map((code) => (code === "pt-BR" ? "pt" : code.toLowerCase()));
    const home = pages.filter((text) => text.includes('class="pick"'));
    expect(home).toHaveLength(LANGUAGE_CODES.length);
    for (const text of home) {
      const menu = [...text.matchAll(/<a\s[^>]*hreflang="[^"]+"[^>]*>/g)].map(([link]) => [
        /hreflang="([^"]+)"/.exec(link)?.[1],
        /href="([^"]+)"/.exec(link.replace(/hreflang="[^"]+"/, ""))?.[1],
      ]);
      expect(menu).toEqual(
        LANGUAGE_CODES.map((code, i) => [code === "es" ? "es-ES" : code, code === "en" ? "/" : `/${folders[i]}/`]),
      );
    }
    // The list that opens the language of the browser.
    const listed = /const pages = (\[[^\]]+\])/.exec(readFileSync(join(SITE, "lang.js"), "utf8"))?.[1] ?? "[]";
    const expected = folders.filter((folder) => folder !== "en");
    expect((JSON.parse(listed) as string[]).sort()).toEqual(expected.sort());
    for (const folder of expected)
      expect(readFileSync(join(SITE, folder, "index.html"), "utf8")).toContain('class="pick"');
  });
});
