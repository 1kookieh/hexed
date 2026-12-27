/**
 * How the proof of a release is written. Only modules of Node: the job on GitHub that holds the key runs this file, and
 * no package may run beside the key.
 */
import { createHash, type KeyObject, sign } from "node:crypto";
import { createReadStream } from "node:fs";

export const PROOF_FILE = "hexed-release.txt";
export const PURPOSE = "io.github.1kookieh.hexed release 1";

export interface HashedFile {
  name: string;
  size: number;
  /** In base64, as in latest.yml. */
  sha512: string;
}

/** The first line is the signature, and the rest is what it signs. */
export function writeProof(key: KeyObject, version: string, files: readonly HashedFile[]): string {
  const body = `${JSON.stringify({ purpose: PURPOSE, version, files }, null, 1)}\n`;
  return `${sign(null, Buffer.from(body), key).toString("base64")}\n${body}`;
}

export async function hashFile(path: string): Promise<{ size: number; sha512: string }> {
  const hash = createHash("sha512");
  let size = 0;
  for await (const part of createReadStream(path) as AsyncIterable<Buffer>) {
    size += part.length;
    hash.update(part);
  }
  return { size, sha512: hash.digest("base64") };
}
