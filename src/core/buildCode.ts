/** Text that the in-game paste button accepts: base64(zstd(CMsgHeroBuild)). */
import { zstdDecompressSync } from "node:zlib";
import { u32 } from "./bytes.ts";
import { MAX_BUILD_BYTES } from "./config.ts";
import { decodeHeroBuild, encodeHeroBuild, type HeroBuild } from "./heroBuild.ts";

const ZSTD_MAGIC = 0xfd2fb528;

export function encodeBuildCode(build: HeroBuild): string {
  const data = encodeHeroBuild(build);
  // One stored block: valid zstd, and the form already seen working in the game. Builds are far below its limit.
  const block = (data.length << 3) | 1;
  const header = Buffer.from([0xa0, ...u32(data.length), block & 0xff, (block >> 8) & 0xff, (block >> 16) & 0xff]);
  return Buffer.concat([u32(ZSTD_MAGIC), header, data]).toString("base64");
}

export function decodeBuildCode(code: string): HeroBuild {
  const packed = Buffer.from(code.trim(), "base64");
  if (packed.length < 5 || packed.readUInt32LE() !== ZSTD_MAGIC) throw new Error("This text is not a build code");
  return decodeHeroBuild(zstdDecompressSync(packed, { maxOutputLength: MAX_BUILD_BYTES }));
}
