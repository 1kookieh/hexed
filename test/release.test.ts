import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { notesOf, PROJECT, publicText, signRelease, writeDownloads } from "../scripts/releaseSteps.ts";
import { assertSigned, installerOf, readProof } from "../src/main/updateProof.ts";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const keys = [publicText(publicKey)];
const INSTALLER = "Hexed-2.1.0-installer.exe";
const SETUP = "Hexed-2.1.0-setup.exe";
const sha = (text: string): string => createHash("sha512").update(text).digest("base64");
let folder = "";

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "hexed-release-test-"));
  writeFileSync(join(folder, INSTALLER), "installer");
  writeFileSync(join(folder, SETUP), "installer");
  writeFileSync(join(folder, "Hexed-2.1.0-portable.exe"), "portable");
  writeFileSync(join(folder, "latest.yml"), `version: 2.1.0\nsha512: ${sha("installer")}\n`);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("signature of a release", () => {
  it("is one that the app accepts, for all three programs", async () => {
    const proof = readProof(readFileSync(await signRelease(privateKey, folder, "2.1.0", keys)), keys);
    expect(proof.files.map(({ name }) => name)).toEqual([INSTALLER, "Hexed-2.1.0-portable.exe", SETUP]);
    const signed = installerOf(proof, { current: "2.0.3", version: "2.1.0", sha512: sha("installer") });
    await expect(assertSigned(join(folder, SETUP), signed)).resolves.toBeUndefined();
    writeFileSync(join(folder, SETUP), "another");
    await expect(assertSigned(join(folder, SETUP), signed)).rejects.toThrow("not the signed one");
  });

  it("is not made with a key that the app does not know", async () => {
    await expect(signRelease(privateKey, folder, "2.1.0")).rejects.toThrow("updateKeys.ts");
  });

  it("is not made for another tag, a changed installer or a file that does not belong", async () => {
    await expect(signRelease(privateKey, folder, "2.2.0", keys)).rejects.toThrow("not of 2.2.0");
    writeFileSync(join(folder, "Other.exe"), "other");
    await expect(signRelease(privateKey, folder, "2.1.0", keys)).rejects.toThrow("only the three programs");
    rmSync(join(folder, "Other.exe"));
    writeFileSync(join(folder, INSTALLER), "tampered");
    await expect(signRelease(privateKey, folder, "2.1.0", keys)).rejects.toThrow("does not match");
    writeFileSync(join(folder, SETUP), "tampered");
    await expect(signRelease(privateKey, folder, "2.1.0", keys)).rejects.toThrow("not of this installer");
  });
});

describe("the job that signs", () => {
  /** With Node alone, as on GitHub: a package in the way of the key would stop here. */
  const node = (args: string[], env: Record<string, string> = {}): string =>
    execFileSync(process.execPath, [join(PROJECT, "scripts/release-ci.ts"), ...args], {
      encoding: "utf8",
      stdio: "pipe",
      env: { PATH: process.env["PATH"], ...env },
    });

  it("imports only Node and files of the project", () => {
    const seen = new Set<string>();
    const read = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, from = ""] of readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
        if (from.startsWith("node:")) continue;
        expect(from).toMatch(/^\.\.?\//);
        read(join(file, "..", from));
      }
    };
    read(join(PROJECT, "scripts/release-ci.ts"));
    expect(seen.size).toBe(4);
  });

  it("refuses an unknown key and a wrong tag", () => {
    const RELEASE_KEY = privateKey.export({ format: "pem", type: "pkcs8" }).toString().trimEnd();
    expect(() => node(["sign", folder, "v2.1.0"], { RELEASE_KEY })).toThrow("updateKeys.ts");
    expect(() => node(["sign", folder, "v2.1.0"])).toThrow("no RELEASE_KEY");
    expect(() => node(["sign", folder, "main"], { RELEASE_KEY })).toThrow("tag of a release");
  });

  it("prints the notes of a version", () => {
    expect(node(["notes", "v2.0.3"]).trim()).toBe(notesOf("2.0.3"));
  });
});

it("writes the new version in the README, in every page and in the addresses of the downloads", () => {
  mkdirSync(join(folder, "website/pt"), { recursive: true });
  const page = (version: string, kind = "installer"): string =>
    `<a href="https://github.com/1kookieh/hexed/releases/download/v${version}/Hexed-${version}-${kind}.exe"></a><a href="https://github.com/1kookieh/hexed/releases/download/v${version}/Hexed-${version}-portable.exe"></a><b class="version">${version}</b>`;
  for (const name of ["README.md", "website/vercel.json", "website/index.html", "website/pt/index.html"])
    writeFileSync(join(folder, name), page("2.0.3", "setup"));
  expect(writeDownloads("2.1.0", folder).sort()).toEqual([
    "README.md",
    "website/index.html",
    "website/pt/index.html",
    "website/vercel.json",
  ]);
  expect(readFileSync(join(folder, "README.md"), "utf8")).toBe(page("2.1.0"));
  expect(readFileSync(join(folder, "website/pt/index.html"), "utf8")).toBe(page("2.1.0"));
  expect(readFileSync(join(folder, "website/vercel.json"), "utf8")).toBe(page("2.1.0"));
});

it("publish.yml gives the key to one step only, after the approval, and writes nothing there", () => {
  const text = readFileSync(join(PROJECT, ".github/workflows/publish.yml"), "utf8");
  expect(text.match(/secrets\./g)).toHaveLength(1);
  const job = /\n {2}sign:\n([\s\S]*?)\n {2}publish:\n/.exec(text)?.[1] ?? "";
  expect(job).toContain("environment: release");
  expect(job).toContain("secrets.RELEASE_KEY");
  expect(job).not.toContain("write");
  expect(job).not.toMatch(/npm|npx|GH_TOKEN|github\.token/);
  for (const [, use = ""] of text.matchAll(/uses: (\S+)/g)) expect(use).toMatch(/@[0-9a-f]{40}$/);
});
