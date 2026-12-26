import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

const SITE = join(import.meta.dirname, "..", "website");
const page = ["index.html", "404.html"].map((name) => readFileSync(join(SITE, name), "utf8")).join("\n");
const files = readdirSync(SITE, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());

describe("website", () => {
  it("only has what a page is made of", () => {
    // How Vercel puts it online.
    const settings = "vercel.json";
    const kinds = [".html", ".css", ".js", ".svg", ".webp", ".png", ".jpg", ".mp4", ".woff2", ".txt"];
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
    expect(asked.filter((name) => !existsSync(join(SITE, name)))).toEqual([]);
  });

  it("downloads one version only, the one of the README", () => {
    const readme = readFileSync(join(SITE, "..", "README.md"), "utf8");
    const versions = [...(page + readme).matchAll(/releases\/download\/v([\d.]+)\/Hexed-([\d.]+)-/g)].flatMap((m) => [
      m[1],
      m[2],
    ]);
    expect(new Set(versions).size).toBe(1);
  });
});
