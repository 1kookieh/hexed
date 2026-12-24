/**
 * Proof that a release comes from the owner of the project. The file is made outside GitHub with a key that GitHub never
 * sees: the first line is the signature, and the rest is what it signs.
 */
import { createHash, createPublicKey, type KeyObject, sign, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { z } from "zod";

export const PROOF_FILE = "hexed-release.txt";
export const MAX_PROOF_BYTES = 64 * 1024;
const PURPOSE = "io.github.1kookieh.hexed release 1";
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

const proofSchema = z.strictObject({
  purpose: z.literal(PURPOSE),
  version: z.string().regex(VERSION),
  files: z
    .array(
      z.strictObject({
        name: z.string().regex(/^[\w.-]{1,100}$/),
        size: z.number().int().positive(),
        /** In base64, as in latest.yml. */
        sha512: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
      }),
    )
    .min(1)
    .max(20),
});
type Proof = z.infer<typeof proofSchema>;
export type SignedFile = Proof["files"][number];

export const isVersion = (text: string): boolean => VERSION.test(text);

/** Whether the version comes after the current one. */
export function isNewer(version: string, current: string): boolean {
  if (!isVersion(version) || !isVersion(current)) return false;
  const [next, now] = [version, current].map((text) => text.split(".").map(Number)) as [number[], number[]];
  const place = next.findIndex((part, index) => part !== now[index]);
  return place >= 0 && (next[place] ?? 0) > (now[place] ?? 0);
}

export function makeProof(key: KeyObject, version: string, files: readonly SignedFile[]): string {
  const body = `${JSON.stringify(proofSchema.parse({ purpose: PURPOSE, version, files }), null, 1)}\n`;
  return `${sign(null, Buffer.from(body), key).toString("base64")}\n${body}`;
}

/** The signed list of files. Throws for anything that none of the keys signed. */
export function readProof(file: Buffer, keys: readonly string[]): Proof {
  const end = file.indexOf(0x0a);
  const signature = file.toString("latin1", 0, Math.max(end, 0));
  const body = file.subarray(end + 1);
  const isSigned =
    file.length <= MAX_PROOF_BYTES &&
    SIGNATURE.test(signature) &&
    keys.some((key) => {
      const publicKey = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" });
      return (
        publicKey.asymmetricKeyType === "ed25519" && verify(null, body, publicKey, Buffer.from(signature, "base64"))
      );
    });
  if (!isSigned) throw new Error("The release is not signed with a key of Hexed");
  return proofSchema.parse(JSON.parse(body.toString("utf8")));
}

/** What the release says about its installer, and what it has to match. */
export interface Offer {
  current: string;
  version: string;
  sha512: string;
}

/** The signed installer of the version on offer. Throws when the proof is of another version, or of another file. */
export function installerOf(proof: Proof, { current, version, sha512 }: Offer): SignedFile {
  if (proof.version !== version) throw new Error("The signature is of another version");
  if (!isNewer(version, current)) throw new Error("The release is not newer than this version");
  const file = proof.files.find((entry) => entry.name === `Hexed-${version}-setup.exe`);
  if (!file || file.sha512 !== sha512) throw new Error("The signature is of another file");
  return file;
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

/** Throws when the file on the disk is not the signed one. */
export async function assertSigned(path: string, signed: SignedFile): Promise<void> {
  const { size, sha512 } = await hashFile(path);
  if (size !== signed.size || sha512 !== signed.sha512) throw new Error("The downloaded file is not the signed one");
}
