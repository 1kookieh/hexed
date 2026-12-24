import { ByteReader } from "./bytes.ts";

const MIN_MATCH = 4;

function extended(input: ByteReader, base: number): number {
  let length = base;
  for (;;) {
    const extra = input.u8();
    length += extra;
    if (extra !== 255) return length;
  }
}

/** Decodes one LZ4 block of known size. `dictionary` is the data right before the block. */
export function lz4Decode(block: Buffer, maxSize: number, dictionary: Buffer = Buffer.alloc(0)): Buffer {
  const input = new ByteReader(block);
  const start = dictionary.length;
  const output = Buffer.alloc(start + maxSize);
  dictionary.copy(output);
  let at = start;
  for (;;) {
    const token = input.u8();
    const literals = token >> 4 === 15 ? extended(input, 15) : token >> 4;
    if (at + literals > output.length) throw new Error("LZ4 block is larger than announced");
    input.take(literals).copy(output, at);
    at += literals;
    // Only the last sequence has no match.
    if (input.left === 0) return output.subarray(start, at);
    const offset = input.u16();
    const length = (token & 15) === 15 ? extended(input, 15 + MIN_MATCH) : (token & 15) + MIN_MATCH;
    if (offset === 0 || offset > at) throw new Error("LZ4 match points outside the data");
    if (at + length > output.length) throw new Error("LZ4 block is larger than announced");
    // Byte by byte: a match may overlap its own output.
    for (let index = 0; index < length; index++, at++) output[at] = output[at - offset] ?? 0;
  }
}

/** Valid LZ4 block made only of literals. The files are small, so size does not matter. */
export function lz4Encode(data: Buffer): Buffer {
  if (data.length < 15) return Buffer.concat([Buffer.from([data.length << 4]), data]);
  const rest = data.length - 15;
  const lengths = Buffer.alloc(Math.floor(rest / 255) + 1, 255);
  lengths[lengths.length - 1] = rest % 255;
  return Buffer.concat([Buffer.from([0xf0]), lengths, data]);
}
