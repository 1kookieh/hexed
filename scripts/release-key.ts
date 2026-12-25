/**
 * The key that proves where a release comes from. Only the owner runs this, on their own computer, never in a workflow.
 *
 *   npm run release:key                       makes a pair: the private half goes to a file, with a passphrase
 *   npm run release:sign -- <file> <folder>   signs the files of a release that are in the folder
 */
import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { RELEASE_KEYS } from "../src/main/updateKeys.ts";
import { hashFile, isVersion, makeProof, PROOF_FILE, readProof } from "../src/main/updateProof.ts";

const MIN_PASSPHRASE = 12;
const TRIES = 3;
const REPO = "1kookieh/hexed";
const PROJECT = realpathSync.native(fileURLToPath(new URL("..", import.meta.url)));

/** Reads a line without showing it. */
function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal: the passphrase is typed by hand");
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((done) => {
    reader.question(question, (answer) => {
      reader.close();
      process.stdout.write("\n");
      done(answer);
    });
    // Only the question shows, not what is typed.
    (reader as unknown as { _writeToOutput(text: string): void })._writeToOutput = () => undefined;
  });
}

const publicText = (key: KeyObject): string => key.export({ format: "der", type: "spki" }).toString("base64");

/** "hexed-key-1.pem" in the folder of the user, or the next number that is free. */
function freeName(): string {
  for (let number = 1; ; number++) {
    const file = join(homedir(), `hexed-key-${number}.pem`);
    if (!existsSync(file)) return file;
  }
}

async function makeKey(file: string): Promise<void> {
  const target = join(realpathSync.native(dirname(resolve(file))), basename(file));
  const inside = relative(PROJECT, target);
  if (!inside.startsWith("..") && !isAbsolute(inside))
    throw new Error("Keep the private key outside the project folder");
  if (existsSync(target)) throw new Error("That file already exists, and a key is never replaced");
  console.log(`The private key goes to ${target}. What you type does not show.`);
  const passphrase = await ask("Passphrase (12 characters or more): ");
  if (passphrase.length < MIN_PASSPHRASE) throw new Error("The passphrase is too short");
  if ((await ask("Again: ")) !== passphrase) throw new Error("They are not the same");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ format: "pem", type: "pkcs8", cipher: "aes-256-cbc", passphrase });
  writeFileSync(target, pem, { flag: "wx", mode: 0o600 });
  console.log(
    `Private key: ${target}\nPublic key, for RELEASE_KEYS in src/main/updateKeys.ts:\n\n  "${publicText(publicKey)}",\n`,
  );
}

/** The signature says that these files came from this commit, so it is only given to what the release workflow built. */
function assertBuilt(paths: readonly string[], version: string): void {
  const tag = `v${version}`;
  const commit = execFileSync("git", ["rev-parse", `${tag}^{commit}`], { cwd: PROJECT, encoding: "utf8" }).trim();
  const from = ["--signer-workflow", `${REPO}/.github/workflows/release.yml`, "--source-ref", `refs/tags/${tag}`];
  const limits = ["--repo", REPO, ...from, "--source-digest", commit, "--deny-self-hosted-runners"];
  for (const path of paths) {
    try {
      execFileSync("gh", ["attestation", "verify", path, ...limits], { stdio: "pipe", encoding: "utf8" });
    } catch (error) {
      const { stderr, message } = error as Error & { stderr?: string };
      throw new Error(`${basename(path)} was not built by the release workflow from ${commit}:\n${stderr || message}`, {
        cause: error,
      });
    }
  }
}

/** What is typed does not show, so a mistake gets a reason and another try. */
async function openKey(file: string): Promise<KeyObject> {
  const key = readFileSync(file);
  for (let left = TRIES - 1; ; left--) {
    const passphrase = await ask("Passphrase: ");
    try {
      return createPrivateKey({ key, passphrase });
    } catch (error) {
      if (left === 0) throw new Error("That passphrase does not open this key", { cause: error });
      const reason =
        passphrase.length < MIN_PASSPHRASE
          ? `Fewer than ${MIN_PASSPHRASE} characters came in. Ctrl+V may not work here: type it by hand.`
          : "That passphrase does not open this key. Look at Caps Lock and at a space at the end.";
      console.log(`${reason} Try again.`);
    }
  }
}

async function signFolder(file: string, folder: string): Promise<void> {
  const latest = readFileSync(join(folder, "latest.yml"), "utf8");
  const version = /^version: (\S+)$/m.exec(latest)?.[1] ?? "";
  if (!isVersion(version)) throw new Error("latest.yml has no version");
  const names = readdirSync(folder).filter((name) => name.startsWith(`Hexed-${version}`) && /\.(exe|zip)$/.test(name));
  const setup = `Hexed-${version}-setup.exe`;
  if (!names.includes(setup)) throw new Error(`${setup} is not in the folder`);
  const files = await Promise.all(names.map(async (name) => ({ name, ...(await hashFile(join(folder, name))) })));
  const setupHash = files.find(({ name }) => name === setup)?.sha512 ?? "";
  if (!latest.includes(setupHash)) throw new Error("latest.yml is not of this installer");
  assertBuilt(
    [...names, "latest.yml"].map((name) => join(resolve(folder), name)),
    version,
  );
  const key = await openKey(file);
  if (!RELEASE_KEYS.includes(publicText(createPublicKey(key))))
    throw new Error("This key is not in src/main/updateKeys.ts, so no copy of Hexed would accept it");
  const proof = makeProof(key, version, files);
  readProof(Buffer.from(proof), RELEASE_KEYS);
  writeFileSync(join(folder, PROOF_FILE), proof);
  console.log(`Signed ${files.map(({ name }) => name).join(", ")}\n${join(resolve(folder), PROOF_FILE)}`);
}

const [command, file, folder] = process.argv.slice(2);
try {
  if (command === "new") await makeKey(file ?? freeName());
  else if (command === "sign" && file && folder) await signFolder(file, folder);
  else throw new Error("Usage: release:key, or release:sign -- <file> <folder>");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
