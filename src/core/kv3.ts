/**
 * Binary KV3 version 5, the format of cached_hero_builds.kv3. Layout from deadlock-build-sync (MIT,
 * see THIRD_PARTY.md). Every value keeps its type tag and flags, so an unchanged document is
 * written back with the same content.
 */
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { ByteReader, u16, u32 } from "./bytes.ts";
import { lz4Decode, lz4Encode } from "./lz4.ts";

export interface Kv3Type {
  tag: number;
  flag?: number;
  extension?: number;
}
export interface Kv3Value extends Kv3Type {
  /** 64-bit integers are bigint. Objects are lists of pairs, in file order. */
  value: null | boolean | number | bigint | string | Buffer | Kv3Value[] | [string, Kv3Value][];
  /** Type of the members of a typed array. */
  element?: Kv3Type;
}
/** The game wrote LZ4 until the patch of 2026-12-24, and Zstandard since. */
const COMPRESSION = { none: 0, lz4: 1, zstd: 2 } as const;
export interface Kv3Document {
  format: Buffer;
  /** How the file came, so that it goes back the same way. Without it, LZ4. */
  compression?: number;
  root: Kv3Value;
}

export const TAG = { string: 6, blob: 7, array: 8, object: 9, typedArray: 10, shortArray: 24, auxArray: 25 } as const;
const MAGIC = 0x4b563305;
const TRAILER = 0xffeedd00;
const FRAME_SIZE = 16_384;
const DICTIONARY = 65_536;
const MAX_DEPTH = 64;
const MAX_BYTES = 128 * 1024 * 1024;
/** A file with 200 builds has some thousands. Many types take no byte at all, so the size alone does not stop them. */
const MAX_VALUES = 1_000_000;

/** Values that the tag alone defines. */
const CONSTANTS = new Map<number, Kv3Value["value"]>([
  [1, null],
  [13, true],
  [14, false],
  [15, 0n],
  [16, 1n],
  [17, 0],
  [18, 1],
]);

type Width = 1 | 2 | 4 | 8;
/** Bytes per value, with the function that reads it and the one that writes it. */
const SCALARS = new Map<number, [Width, (b: Buffer) => boolean | number | bigint, (b: Buffer, v: never) => void]>([
  [2, [1, (b) => b[0] === 1, (b, v: boolean) => b.writeUInt8(Number(v))]],
  [3, [8, (b) => b.readBigInt64LE(), (b, v: bigint) => b.writeBigInt64LE(v)]],
  [4, [8, (b) => b.readBigUInt64LE(), (b, v: bigint) => b.writeBigUInt64LE(v)]],
  [5, [8, (b) => b.readDoubleLE(), (b, v: number) => b.writeDoubleLE(v)]],
  [11, [4, (b) => b.readInt32LE(), (b, v: number) => b.writeInt32LE(v)]],
  [12, [4, (b) => b.readUInt32LE(), (b, v: number) => b.writeUInt32LE(v)]],
  [19, [4, (b) => b.readFloatLE(), (b, v: number) => b.writeFloatLE(v)]],
  [20, [2, (b) => b.readInt16LE(), (b, v: number) => b.writeInt16LE(v)]],
  [21, [2, (b) => b.readUInt16LE(), (b, v: number) => b.writeUInt16LE(v)]],
  [22, [1, (b) => b.readInt8(), (b, v: number) => b.writeInt8(v)]],
  [23, [1, (b) => b.readUInt8(), (b, v: number) => b.writeUInt8(v)]],
]);

type Lanes<T> = Record<Width, T>;
const WIDTHS: readonly Width[] = [1, 2, 4, 8];

/** One stream per value width, each one aligned to its width when it is not empty. */
function readLanes(input: ByteReader, counts: Lanes<number>): Lanes<ByteReader> {
  const lane = (width: Width): ByteReader => {
    if (counts[width] > 0) input.align(width);
    return input.sub(counts[width] * width);
  };
  return { 1: lane(1), 2: lane(2), 4: lane(4), 8: lane(8) };
}

export function decodeKv3(file: Buffer): Kv3Document {
  const input = new ByteReader(file);
  const magic = input.u32();
  if (magic !== MAGIC) {
    throw new Error(`Unsupported KV3 version: header 0x${magic.toString(16)}, expected binary version 5`);
  }
  const format = Buffer.from(input.take(16));
  const compression = input.u32();
  const dictionary = input.u16();
  const frameSize = input.u16();
  const isLz4 = compression === COMPRESSION.lz4;
  const isZstd = compression === COMPRESSION.zstd;
  if (compression > COMPRESSION.zstd || dictionary !== 0 || frameSize !== (isLz4 ? FRAME_SIZE : 0)) {
    throw new Error(`Unsupported KV3 compression: method ${compression}, frame ${frameSize}`);
  }
  const aux: Lanes<number> = { 1: input.u32(), 4: input.u32(), 8: input.u32(), 2: 0 };
  const typeSize = input.u32();
  input.take(4); // Object and array totals.
  input.take(4); // Total size, repeated below for each buffer.
  const packedSize = input.u32();
  const blobCount = input.u32();
  const blobSize = input.u32();
  aux[2] = input.u32();
  const frameCount = input.u32() / 2;
  const [decoded0, encoded0, decoded1, encoded1] = [input.u32(), input.u32(), input.u32(), input.u32()];
  const main: Lanes<number> = { 1: input.u32(), 2: input.u32(), 4: input.u32(), 8: input.u32() };
  input.take(4);
  const objectCount = input.u32();
  input.take(8);
  if (decoded0 + decoded1 + blobSize > MAX_BYTES) throw new Error("KV3 file is too large");

  const unpack = (decoded: number, encoded: number): ByteReader => {
    const bytes = isLz4
      ? lz4Decode(input.take(encoded), decoded)
      : isZstd
        ? unzstd(input.take(encoded), decoded)
        : input.take(decoded);
    if (bytes.length !== decoded) throw new Error("KV3 buffer has the wrong size");
    return new ByteReader(bytes);
  };
  const first = unpack(decoded0, encoded0);
  const second = unpack(decoded1, encoded1);

  const auxLanes = readLanes(first, aux);
  const strings = Array.from({ length: auxLanes[4].u32() }, () => auxLanes[1].text());
  first.end("the KV3 string buffer");

  const objects = second.sub(objectCount * 4);
  const lanes = readLanes(second, main);
  const types = second.sub(typeSize);
  const blobSizes = Array.from({ length: blobCount }, () => second.u32());
  if (second.u32() !== TRAILER) throw new Error("KV3 data trailer is invalid");
  const frames = Array.from({ length: frameCount }, () => second.u16());
  second.end("the KV3 value buffer");

  let blobData: Buffer;
  if (isLz4) {
    blobData = Buffer.alloc(blobSize);
    let at = 0;
    for (const size of frames) {
      const dictionary = blobData.subarray(Math.max(0, at - DICTIONARY), at);
      const decoded = lz4Decode(input.take(size), Math.min(FRAME_SIZE, blobSize - at), dictionary);
      at += decoded.copy(blobData, at);
    }
    if (at !== blobSize) throw new Error("KV3 binary values have the wrong size");
  } else if (isZstd && blobSize > 0) blobData = unzstd(input.take(packedSize - encoded0 - encoded1), blobSize);
  else blobData = input.take(blobSize);
  if (blobCount > 0 && input.u32() !== TRAILER) throw new Error("KV3 file trailer is invalid");
  input.end("the KV3 file");
  const blobs = new ByteReader(blobData);

  const text = (): string => {
    const id = lanes[4].i32();
    if (id === -1) return "";
    const found = strings[id];
    if (found === undefined) throw new Error(`KV3 string ${id} does not exist`);
    return found;
  };
  const readType = (): Kv3Type => {
    const byte = types.u8();
    return {
      tag: byte & 0x3f,
      ...(byte & 0x80 ? { flag: types.u8() } : {}),
      ...(byte & 0x40 ? { extension: types.u8() } : {}),
    };
  };
  let values = 0;
  const readValue = (type: Kv3Type, source: Lanes<ByteReader>, depth: number): Kv3Value => {
    if (++values > MAX_VALUES) throw new Error("KV3 file has too many values");
    if (depth > MAX_DEPTH) throw new Error("KV3 values are nested too deeply");
    const { tag } = type;
    const constant = CONSTANTS.get(tag);
    if (constant !== undefined) return { ...type, value: constant };
    const scalar = SCALARS.get(tag);
    if (scalar) return { ...type, value: scalar[1](source[scalar[0]].take(scalar[0])) };
    if (tag === TAG.string) return { ...type, value: text() };
    if (tag === TAG.blob) {
      const size = blobSizes.shift();
      if (size === undefined) throw new Error("KV3 binary value without a size");
      return { ...type, value: Buffer.from(blobs.take(size)) };
    }
    if (tag === TAG.array) {
      const count = lanes[4].u32();
      const list: Kv3Value[] = [];
      for (let index = 0; index < count; index++) list.push(readValue(readType(), lanes, depth + 1));
      return { ...type, value: list };
    }
    if (tag === TAG.typedArray || tag === TAG.shortArray || tag === TAG.auxArray) {
      const count = tag === TAG.typedArray ? lanes[4].u32() : lanes[1].u8();
      const element = readType();
      const from = tag === TAG.auxArray ? auxLanes : lanes;
      const list: Kv3Value[] = [];
      for (let index = 0; index < count; index++) list.push(readValue(element, from, depth + 1));
      return { ...type, value: list, element };
    }
    if (tag === TAG.object) {
      const count = objects.u32();
      const members: [string, Kv3Value][] = [];
      for (let index = 0; index < count; index++) members.push([text(), readValue(readType(), lanes, depth + 1)]);
      return { ...type, value: members };
    }
    throw new Error(`Unsupported KV3 type ${tag}`);
  };

  const root = readValue(readType(), lanes, 0);
  for (const width of WIDTHS) {
    lanes[width].end(`the KV3 values of ${width} bytes`);
    auxLanes[width].end(`the KV3 array values of ${width} bytes`);
  }
  types.end("the KV3 types");
  objects.end("the KV3 object sizes");
  blobs.end("the KV3 binary values");
  return { format, ...(isZstd ? { compression } : {}), root };
}

/** One frame that says its size, as the game writes it. */
const zstd = (bytes: Buffer): Buffer =>
  zstdCompressSync(bytes, { params: { [constants.ZSTD_c_checksumFlag]: 1 }, pledgedSrcSize: bytes.length });

function unzstd(bytes: Buffer, size: number): Buffer {
  const decoded = zstdDecompressSync(bytes, { maxOutputLength: Math.max(1, size) });
  if (decoded.length !== size) throw new Error("KV3 buffer has the wrong size");
  return decoded;
}

export function encodeKv3({ format, compression = COMPRESSION.lz4, root }: Kv3Document): Buffer {
  const isZstd = compression === COMPRESSION.zstd;
  const newLanes = (): Lanes<Buffer[]> => ({ 1: [], 2: [], 4: [], 8: [] });
  const lanes = newLanes();
  const aux = newLanes();
  const types: number[] = [];
  const objects: number[] = [];
  const blobs: Buffer[] = [];
  const strings = new Map<string, number>();
  // Totals that the game writes in the header. The root counts as a member, and an empty list as one element.
  let arrays = 0;
  let members = 1;
  let elements = 0;

  const text = (value: string): void => {
    let id = 0xffffffff;
    if (value !== "") {
      if (value.includes("\0")) throw new Error("KV3 text cannot contain a zero byte");
      id = strings.get(value) ?? strings.size;
      strings.set(value, id);
    }
    lanes[4].push(u32(id));
  };
  const writeType = ({ tag, flag, extension }: Kv3Type): void => {
    types.push(tag | (flag === undefined ? 0 : 0x80) | (extension === undefined ? 0 : 0x40));
    if (flag !== undefined) types.push(flag);
    if (extension !== undefined) types.push(extension);
  };
  const writeValue = (node: Kv3Value, target: Lanes<Buffer[]>): void => {
    const { tag, value } = node;
    if (CONSTANTS.has(tag)) return;
    const scalar = SCALARS.get(tag);
    if (scalar) {
      const bytes = Buffer.alloc(scalar[0]);
      scalar[2](bytes, value as never);
      target[scalar[0]].push(bytes);
    } else if (tag === TAG.string) text(value as string);
    else if (tag === TAG.blob) blobs.push(value as Buffer);
    else if (tag === TAG.object) {
      const pairs = value as [string, Kv3Value][];
      objects.push(pairs.length);
      members += pairs.length;
      for (const [name, member] of pairs) {
        text(name);
        writeType(member);
        writeValue(member, lanes);
      }
    } else {
      const list = value as Kv3Value[];
      arrays++;
      elements += Math.max(1, list.length);
      if (tag === TAG.array || tag === TAG.typedArray) lanes[4].push(u32(list.length));
      else lanes[1].push(Buffer.from([list.length]));
      if (node.element) writeType(node.element);
      for (const member of list) {
        if (!node.element) writeType(member);
        else if (member.tag !== node.element.tag) throw new Error("KV3 array member has the wrong type");
        writeValue(member, tag === TAG.auxArray ? aux : lanes);
      }
    }
  };
  writeType(root);
  writeValue(root, lanes);

  aux[1].unshift(Buffer.from([...strings.keys()].map((entry) => `${entry}\0`).join("")));
  aux[4].unshift(u32(strings.size));
  const pack = (head: Buffer, source: Lanes<Buffer[]>): Buffer => {
    let output = head;
    for (const width of WIDTHS) {
      const lane = Buffer.concat(source[width]);
      if (lane.length === 0) continue;
      const padding = Buffer.alloc((width - (output.length % width)) % width);
      output = Buffer.concat([output, padding, lane]);
    }
    return output;
  };
  const blobData = Buffer.concat(blobs);
  const frames: Buffer[] = [];
  // Like the game: no LZ4 frame holds parts of two values, and Zstandard takes all of them at once.
  if (isZstd && blobData.length > 0) frames.push(zstd(blobData));
  for (const blob of isZstd ? [] : blobs) {
    for (let at = 0; at < blob.length; at += FRAME_SIZE) frames.push(lz4Encode(blob.subarray(at, at + FRAME_SIZE)));
  }
  const first = pack(Buffer.alloc(0), aux);
  const second = Buffer.concat([
    pack(u32(...objects), lanes),
    Buffer.from(types),
    u32(...blobs.map((blob) => blob.length)),
    u32(TRAILER),
    ...(isZstd ? [] : [u16(...frames.map((frame) => frame.length))]),
  ]);
  const squeeze = isZstd ? zstd : lz4Encode;
  const [packed0, packed1] = [squeeze(first), squeeze(second)];
  // Only this one counts the binary values too.
  const framesSize = frames.reduce((total, frame) => total + frame.length, 0);
  const count = (source: Lanes<Buffer[]>, width: Width): number =>
    source[width].reduce((total, bytes) => total + bytes.length, 0) / width;
  return Buffer.concat([
    u32(MAGIC),
    format,
    u32(isZstd ? COMPRESSION.zstd : COMPRESSION.lz4),
    u16(0, isZstd ? 0 : FRAME_SIZE),
    u32(count(aux, 1), count(aux, 4), count(aux, 8), types.length),
    u16(Math.min(objects.length, 0xffff), Math.min(arrays, 0xffff)),
    u32(first.length + second.length, packed0.length + packed1.length + (isZstd ? framesSize : 0)),
    u32(blobs.length, blobData.length, count(aux, 2), isZstd ? 0 : frames.length * 2),
    u32(first.length, packed0.length, second.length, packed1.length),
    u32(...WIDTHS.map((width) => count(lanes, width))),
    u32(members, objects.length, arrays, elements),
    packed0,
    packed1,
    ...frames,
    ...(blobs.length > 0 ? [u32(TRAILER)] : []),
  ]);
}
