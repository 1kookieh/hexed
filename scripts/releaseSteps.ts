/**
 * The steps that a release has on the computer of the owner and on GitHub. Only modules of Node, so that the job with
 * the key runs no package.
 */
import { createPublicKey, type KeyObject } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashFile, type HashedFile, PROOF_FILE, writeProof } from "../src/main/proofText.ts";
import { RELEASE_KEYS } from "../src/main/updateKeys.ts";

export const REPO = "1kookieh/hexed";
export const PROJECT = fileURLToPath(new URL("..", import.meta.url));

export const publicText = (key: KeyObject): string => key.export({ format: "der", type: "spki" }).toString("base64");

/** What the changelog says about a version, below the two downloads. */
export function notesOf(version: string, project = PROJECT): string {
  const parts = readFileSync(join(project, "CHANGELOG.md"), "utf8").split(/^## /m);
  const own = parts.find((part) => part.startsWith(`${version} `));
  if (!own) throw new Error(`CHANGELOG.md has no part for ${version}`);
  const file = `https://github.com/${REPO}/releases/download/v${version}/Hexed-${version}`;
  return `**[Download the installer](${file}-installer.exe)**, get it on the **[Microsoft Store](https://apps.microsoft.com/detail/9PNDDV7C6XH5)** (no SmartScreen warning), or use the [portable version](${file}-portable.exe).\n\n${own.slice(own.indexOf("\n")).trim()}`;
}

/**
 * Writes the version in the buttons of the README, in the pages, and in the addresses of the site that lead to the
 * files (`website/vercel.json`). Returns the files that can change.
 */
export function writeDownloads(version: string, project = PROJECT): string[] {
  const pages = readdirSync(join(project, "website"), { recursive: true, encoding: "utf8" });
  const files = [
    "README.md",
    "website/vercel.json",
    ...pages.filter((name) => name.endsWith(".html")).map((name) => `website/${name.replaceAll("\\", "/")}`),
  ];
  for (const name of files) {
    const text = readFileSync(join(project, name), "utf8");
    const links = text
      .replace(
        /releases\/download\/v[\d.]+\/Hexed-[\d.]+-setup\.exe/g,
        `releases/download/v${version}/Hexed-${version}-installer.exe`,
      )
      .replace(/releases\/download\/v[\d.]+\/Hexed-[\d.]+-/g, `releases/download/v${version}/Hexed-${version}-`)
      .replace(/(class="version">)[\d.]+/g, `$1${version}`);
    if (links !== text) writeFileSync(join(project, name), links);
  }
  return files;
}

/** The version and the programs of a release in a folder. Throws when latest.yml is not of its installer. */
export async function releaseIn(folder: string): Promise<{ version: string; files: HashedFile[] }> {
  const latest = readFileSync(join(folder, "latest.yml"), "utf8");
  const version = /^version: (\d+\.\d+\.\d+)$/m.exec(latest)?.[1];
  if (!version) throw new Error("latest.yml has no version");
  const names = [`Hexed-${version}-installer.exe`, `Hexed-${version}-portable.exe`, `Hexed-${version}-setup.exe`];
  const programs = readdirSync(folder).filter((name) => name.endsWith(".exe"));
  if (programs.sort().join() !== names.join())
    throw new Error(`The folder needs only the three programs of ${version}: ${programs.join(", ")}`);
  const files = await Promise.all(names.map(async (name) => ({ name, ...(await hashFile(join(folder, name))) })));
  const setupHash = files.find(({ name }) => name.endsWith("-setup.exe"))?.sha512 ?? "";
  const installerHash = files.find(({ name }) => name.endsWith("-installer.exe"))?.sha512 ?? "";
  if (!setupHash || setupHash !== installerHash) throw new Error("The installer does not match the update package");
  if (!latest.includes(setupHash)) throw new Error("latest.yml is not of this installer");
  return { version, files };
}

/** Writes the signature beside the files. A key that no copy of Hexed accepts signs nothing. */
export async function signRelease(
  key: KeyObject,
  folder: string,
  expected: string,
  keys: readonly string[] = RELEASE_KEYS,
): Promise<string> {
  const { version, files } = await releaseIn(folder);
  if (version !== expected) throw new Error(`These files are of ${version}, and not of ${expected}`);
  if (!keys.includes(publicText(createPublicKey(key))))
    throw new Error("This key is not in src/main/updateKeys.ts, so no copy of Hexed would accept it");
  const target = join(folder, PROOF_FILE);
  writeFileSync(target, writeProof(key, version, files));
  return target;
}
