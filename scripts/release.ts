/**
 * Publishes the version of package.json, from the push to the public release:
 *
 *   npm run release -- <private key file>
 *
 * It waits for the checks and for the build on GitHub, and asks for the passphrase at the end. Started again, it goes on
 * from the draft that is already there.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROOF_FILE } from "../src/main/updateProof.ts";

const REPO = "1kookieh/hexed";
const PROJECT = fileURLToPath(new URL("..", import.meta.url));
const RUN_TRIES = 30;
const RUN_WAIT_MS = 4000;

const run = (program: string, ...args: string[]): string =>
  execFileSync(program, args, { cwd: PROJECT, encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] }).trim();
const show = (program: string, ...args: string[]): void =>
  void execFileSync(program, args, { cwd: PROJECT, stdio: "inherit" });
const gh = (...args: string[]): string => run("gh", ...args, "--repo", REPO);

/** What the changelog says about a version, below the two downloads. */
function notesOf(version: string): string {
  const parts = readFileSync(join(PROJECT, "CHANGELOG.md"), "utf8").split(/^## /m);
  const own = parts.find((part) => part.startsWith(`${version} `));
  if (!own) throw new Error(`CHANGELOG.md has no part for ${version}`);
  const file = `https://github.com/${REPO}/releases/download/v${version}/Hexed-${version}`;
  return `**[Download the installer](${file}-setup.exe)** or the [portable version](${file}-portable.exe).\n\n${own.slice(own.indexOf("\n")).trim()}`;
}

/** Null when the tag has no release. A draft only shows up in the list. */
function releaseOf(tag: string): { isDraft: boolean } | null {
  const list = JSON.parse(gh("release", "list", "--json", "tagName,isDraft", "--limit", "100")) as {
    tagName: string;
    isDraft: boolean;
  }[];
  return list.find(({ tagName }) => tagName === tag) ?? null;
}

/** Waits until a workflow ends for a commit. An error when it fails. */
async function finished(workflow: string, commit: string, event: { branch: string }): Promise<void> {
  const about = ["--workflow", workflow, "--commit", commit, "--branch", event.branch];
  for (let step = 0; step < RUN_TRIES; step++) {
    const [found] = JSON.parse(gh("run", "list", ...about, "--json", "databaseId,conclusion")) as {
      databaseId: number;
      conclusion: string;
    }[];
    if (found) {
      const id = String(found.databaseId);
      // One that failed before, as when GitHub or npm did not answer, gets another try.
      if (found.conclusion && found.conclusion !== "success") {
        gh("run", "rerun", id, "--failed");
        await new Promise((done) => setTimeout(done, RUN_WAIT_MS));
      }
      return show("gh", "run", "watch", id, "--exit-status", "--compact", "--repo", REPO);
    }
    await new Promise((done) => setTimeout(done, RUN_WAIT_MS));
  }
  throw new Error(`${workflow} did not start for ${commit}`);
}

/** The buttons of the README and of the site download the files of the new version, once they exist. False: nothing to do. */
function pointDownloads(version: string): boolean {
  const pages = readdirSync(join(PROJECT, "website"), { recursive: true, encoding: "utf8" });
  const files = [
    "README.md",
    ...pages.filter((name) => name.endsWith(".html")).map((name) => `website/${name.replaceAll("\\", "/")}`),
  ];
  for (const name of files) {
    const text = readFileSync(join(PROJECT, name), "utf8");
    const links = text
      .replace(/releases\/download\/v[\d.]+\/Hexed-[\d.]+-/g, `releases/download/v${version}/Hexed-${version}-`)
      .replace(/(class="version">)[\d.]+/g, `$1${version}`);
    if (links !== text) writeFileSync(join(PROJECT, name), links);
  }
  // Asks Git, not the loop: an earlier try may have stopped after it wrote the files, or before the push.
  const isChanged = run("git", "status", "--porcelain", "--", ...files) !== "";
  if (isChanged) show("git", "commit", "--quiet", "-m", `Point the downloads to ${version}`, "--", ...files);
  else if (run("git", "rev-list", "--count", "origin/main..HEAD", "--", ...files) === "0") return false;
  // The push also puts the page online: Vercel follows the folder `website`.
  show("git", "push", "origin", "main");
  return true;
}

async function release(key: string): Promise<void> {
  // Before the first push: a tag that is out never moves.
  if (!existsSync(key)) throw new Error("There is no key in that place");
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal: the passphrase is typed by hand");
  if (run("git", "branch", "--show-current") !== "main") throw new Error("A release comes from main");
  const { version } = JSON.parse(readFileSync(join(PROJECT, "package.json"), "utf8")) as { version: string };
  const tag = `v${version}`;
  const notes = notesOf(version);
  const before = releaseOf(tag);
  // The last step can still be missing after an error.
  if (before && !before.isDraft && pointDownloads(version)) return console.log(`The downloads point to ${tag} now.`);
  if (before && !before.isDraft) throw new Error(`${tag} is already public. Give package.json a new version first`);
  if (!before) {
    if (run("git", "status", "--porcelain")) throw new Error("Commit the changes first");
    const commit = run("git", "rev-parse", "HEAD");
    show("git", "push", "origin", "main");
    await finished("check.yml", commit, { branch: "main" });
    // A tag never moves. One that is already there has to be of this commit.
    if (!run("git", "tag", "--list", tag)) show("git", "tag", tag);
    if (run("git", "rev-parse", `${tag}^{commit}`) !== commit) throw new Error(`${tag} is of another commit`);
    show("git", "push", "origin", `refs/tags/${tag}`);
    await finished("release.yml", commit, { branch: tag });
  }
  const folder = mkdtempSync(join(tmpdir(), "hexed-release-"));
  const wanted = ["*.exe", "latest.yml"].flatMap((pattern) => ["--pattern", pattern]);
  gh("release", "download", tag, "--dir", folder, ...wanted);
  console.log(
    `The files are in ${folder}\nClose Hexed in the tray, open the portable version from there and look at it, and only then type the passphrase.`,
  );
  // It checks who built the files before it asks for the passphrase.
  show(process.execPath, "--import", "tsx", "scripts/release-key.ts", "sign", key, folder);
  gh("release", "upload", tag, `${join(folder, PROOF_FILE)}#Used by automatic updates: signature`, "--clobber");
  gh("release", "edit", tag, "--draft=false", "--latest", "--title", `Release ${version}`, "--notes", notes);
  console.log(`${tag} is public. Hexed installs it when it opens, and within minutes when it is already open.`);
  try {
    pointDownloads(version);
  } catch (error) {
    console.warn(`${(error as Error).message}\nThe downloads still point to the old version: run this command again.`);
  }
}

const [key] = process.argv.slice(2);
try {
  if (!key) throw new Error("Usage: npm run release -- <private key file>");
  await release(key);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
