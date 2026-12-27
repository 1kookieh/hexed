/**
 * What the workflow publish.yml runs, with Node alone and without packages:
 *
 *   node scripts/release-ci.ts sign <folder> <tag>    signs with the key in RELEASE_KEY
 *   node scripts/release-ci.ts notes <tag>            prints the text of the release
 *   node scripts/release-ci.ts downloads <tag>        points the README and the site to the files of the release
 */
import { createPrivateKey } from "node:crypto";
import { notesOf, signRelease, writeDownloads } from "./releaseSteps.ts";

const args = process.argv.slice(2);
const command = args[0];
const version = /^v(\d+\.\d+\.\d+)$/.exec(args.at(-1) ?? "")?.[1];
try {
  if (!version) throw new Error("The last word has to be the tag of a release, such as v2.1.0");
  if (command === "sign" && args[1] && args.length === 3) {
    const key = process.env["RELEASE_KEY"];
    if (!key) throw new Error("The environment has no RELEASE_KEY");
    console.log(await signRelease(createPrivateKey(key), args[1], version));
  } else if (command === "notes") console.log(notesOf(version));
  else if (command === "downloads") writeDownloads(version);
  else throw new Error("Usage: sign <folder> <tag>, notes <tag> or downloads <tag>");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
