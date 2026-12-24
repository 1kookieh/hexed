import { zstdCompressSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { decodeBuildCode, encodeBuildCode } from "../src/core/buildCode.ts";
import { abilitySteps, decodeHeroBuild, encodeHeroBuild, type HeroBuild } from "../src/core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Document, type Kv3Value } from "../src/core/kv3.ts";
import { lz4Decode, lz4Encode } from "../src/core/lz4.ts";

interface ApiBuild {
  hero_build_id: number;
  hero_id: number;
  author_account_id: number;
  last_updated_timestamp: number;
  publish_timestamp: number;
  name: string;
  description: string;
  language: number;
  version: number;
  origin_build_id: number;
  tags: number[];
  details: {
    mod_categories: {
      name: string;
      description: string | null;
      width: number;
      height: number;
      optional: boolean | null;
      mods: {
        ability_id: number;
        annotation: string | null;
        required_flex_slots: number | null;
        sell_priority: number | null;
        imbue_target_ability_id: number | null;
      }[];
    }[];
    ability_order: {
      currency_changes: { ability_id: number; currency_type: number; delta: number; annotation: string | null }[];
    };
  };
}

/** Copies the values that exist, like the game does: absent stays absent. */
const some = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== null)) as {
    [Key in keyof T]: NonNullable<T[Key]>;
  };

function fromApi(raw: ApiBuild): HeroBuild {
  return {
    id: raw.hero_build_id,
    heroId: raw.hero_id,
    authorId: raw.author_account_id,
    updatedAt: raw.last_updated_timestamp,
    name: raw.name,
    description: raw.description,
    language: raw.language,
    version: raw.version,
    originId: raw.origin_build_id,
    categories: raw.details.mod_categories.map(({ mods, ...category }) => ({
      ...some(category),
      width: Math.fround(category.width),
      height: Math.fround(category.height),
      mods: mods.map((mod) =>
        some({
          itemId: mod.ability_id,
          note: mod.annotation,
          requiredFlexSlots: mod.required_flex_slots,
          sellPriority: mod.sell_priority,
          imbueAbilityId: mod.imbue_target_ability_id,
        }),
      ),
    })) as HeroBuild["categories"],
    abilitySteps: raw.details.ability_order.currency_changes.map((step) =>
      some({ abilityId: step.ability_id, currency: step.currency_type, delta: step.delta, note: step.annotation }),
    ) as HeroBuild["abilitySteps"],
    tags: raw.tags,
    publishedAt: raw.publish_timestamp,
  };
}
const published = fromApi(
  (JSON.parse(readFileSync("test/fixtures/api-build-951864-2026-12-23.json", "utf8")) as [{ hero_build: ApiBuild }])[0]
    .hero_build,
);

test("a real build from /v1/builds survives the protobuf round trip", () => {
  expect(decodeHeroBuild(encodeHeroBuild(published))).toEqual(published);
});

test("a real build survives the build code round trip", () => {
  const code = encodeBuildCode(published);
  expect(code).toMatch(/^[A-Za-z0-9+/]+=*$/);
  expect(decodeBuildCode(` ${code}\n`)).toEqual(published);
});

test("a code compressed by another program is read too", () => {
  const code = zstdCompressSync(encodeHeroBuild(published)).toString("base64");
  expect(decodeBuildCode(code)).toEqual(published);
});

test("text that is not a code is refused", () => {
  expect(() => decodeBuildCode("hello")).toThrow("not a build code");
  expect(() => decodeBuildCode("")).toThrow("not a build code");
});

test("known bytes: field numbers and negative numbers follow the schema", () => {
  const build: HeroBuild = {
    id: 1,
    heroId: 13,
    name: "A",
    categories: [],
    abilitySteps: [{ abilityId: 5, currency: 2, delta: -1 }],
  };
  expect(encodeHeroBuild(build).toString("hex")).toBe(
    "0801100d2a01415213" + "1211" + "0a0f" + "0805" + "1002" + "18ffffffffffffffffff01",
  );
});

test("a build above the game's limits is refused", () => {
  const mods = Array.from({ length: 100 }, (_, itemId) => ({ itemId, note: "x".repeat(200) }));
  const big = { ...published, categories: [{ name: "", width: 1, height: 1, mods }] };
  expect(() => encodeHeroBuild(big)).toThrow("too large");
  const long = {
    ...big,
    categories: [{ name: "", width: 1, height: 1, mods: [{ itemId: 1, note: "é".repeat(513) }] }],
  };
  expect(() => encodeHeroBuild(long)).toThrow("too long");
});

test("ability points: one unlock and upgrades of 1, 2 and 5", () => {
  expect(abilitySteps([7, 7, 8, 7, 7]).map((step) => [step.abilityId, step.currency, step.delta])).toEqual([
    [7, 2, -1],
    [7, 1, -1],
    [8, 2, -1],
    [7, 1, -2],
    [7, 1, -5],
  ]);
  expect(() => abilitySteps([1, 1, 1, 1, 1])).toThrow();
});

test("LZ4 keeps data of every size, and reads matches that overlap", () => {
  for (const size of [0, 1, 14, 15, 16, 269, 270, 271, 16_384]) {
    const data = Buffer.from(Array.from({ length: size }, (_, index) => (index * 31) % 256));
    expect(lz4Decode(lz4Encode(data), size)).toEqual(data);
  }
  // 1 literal "a", then a match of 7 bytes at distance 1, then the final literal "b".
  expect(lz4Decode(Buffer.from([0x13, 0x61, 1, 0, 0x10, 0x62]), 9).toString()).toBe("aaaaaaaab");
  // A match that starts in the dictionary.
  expect(lz4Decode(Buffer.from([0x00, 3, 0, 0x10, 0x64]), 5, Buffer.from("abc")).toString()).toBe("abcad");
  expect(() => lz4Decode(Buffer.from([0x00, 9, 0, 0x10, 0x64]), 5)).toThrow("outside");
});

const value = (tag: number, data: Kv3Value["value"], extra: Partial<Kv3Value> = {}): Kv3Value => ({
  tag,
  value: data,
  ...extra,
});
/** One value of every type that the format has. */
const everything: Kv3Document = {
  format: Buffer.alloc(16, 7),
  root: value(9, [
    ["null", value(1, null)],
    ["bool", value(2, true)],
    ["int64", value(3, -(2n ** 63n))],
    ["uint64", value(4, 2n ** 64n - 1n)],
    ["double", value(5, 0.1)],
    ["text", value(6, "São ✓", { flag: 3 })],
    ["empty text", value(6, "")],
    ["blob", value(7, Buffer.alloc(40_000, 1), { flag: 1, extension: 2 })],
    ["empty blob", value(7, Buffer.alloc(0))],
    ["list", value(8, [value(13, true), value(9, [["", value(14, false)]])])],
    ["typed", value(10, [value(11, -5), value(11, 6)], { element: { tag: 11 } })],
    ["short", value(24, [value(7, Buffer.from("ab"))], { element: { tag: 7 } })],
    ["aux", value(25, [value(5, 1.5), value(5, 2.5)], { element: { tag: 5 } })],
    ["aux small", value(25, [value(23, 9)], { element: { tag: 23 } })],
    ["zero", value(15, 0n)],
    ["one", value(16, 1n)],
    ["float zero", value(17, 0)],
    ["float one", value(18, 1)],
    ["uint32", value(12, 4_000_000_000)],
    ["float", value(19, 0.5)],
    ["int16", value(20, -300)],
    ["uint16", value(21, 60_000)],
    ["int8", value(22, -3)],
    ["uint8", value(23, 200)],
  ]),
};

test("KV3 keeps every type, flag and order", () => {
  expect(decodeKv3(encodeKv3(everything))).toEqual(everything);
});

/** The same file as the game writes it since the patch of 2026-12-24: one Zstandard frame for each part. */
function asZstd(document: Kv3Document): Buffer {
  const file = encodeKv3(document);
  const at = (offset: number): number => file.readUInt32LE(offset);
  const [size0, packed0, size1, packed1] = [at(72), at(76), at(80), at(84)];
  const first = lz4Decode(file.subarray(120, 120 + packed0), size0);
  const whole = lz4Decode(file.subarray(120 + packed0, 120 + packed0 + packed1), size1);
  const blobs: Buffer[] = [];
  let next = 120 + packed0 + packed1;
  const frames = at(68) / 2;
  const second = whole.subarray(0, size1 - frames * 2);
  for (let index = 0; index < frames; index++) {
    const size = whole.readUInt16LE(second.length + index * 2);
    blobs.push(lz4Decode(file.subarray(next, next + size), 16_384, Buffer.concat(blobs).subarray(-65_536)));
    next += size;
  }
  const parts = [first, second, Buffer.concat(blobs)].map((part) => (part.length > 0 ? zstdCompressSync(part) : part));
  const header = Buffer.from(file.subarray(0, 120));
  const packed = parts.reduce((sum, part) => sum + part.length, 0);
  const put = { 20: 2, 24: 0, 48: size0 + second.length, 52: packed, 68: 0, 76: parts[0]?.length ?? 0 };
  Object.entries({ ...put, 80: second.length, 84: parts[1]?.length ?? 0 }).forEach(([offset, value]) =>
    header.writeUInt32LE(value, Number(offset)),
  );
  return Buffer.concat([header, ...parts, ...(blobs.length > 0 ? [file.subarray(-4)] : [])]);
}

test("a KV3 file that the game compressed with Zstandard is read, and a damaged one is refused", () => {
  const file = asZstd(everything);
  expect(file.readUInt32LE(120)).toBe(0xfd2fb528);
  expect(decodeKv3(file)).toEqual(everything);
  expect(() => decodeKv3(file.subarray(0, -1))).toThrow();
  const wrong = Buffer.from(file);
  wrong.writeUInt32LE(file.readUInt32LE(72) + 4, 72);
  expect(() => decodeKv3(wrong)).toThrow("wrong size");
});

test("damaged or unknown KV3 files are refused, never half read", () => {
  const file = encodeKv3(everything);
  expect(() => decodeKv3(Buffer.concat([file, Buffer.from([0])]))).toThrow("unread");
  expect(() => decodeKv3(file.subarray(0, -1))).toThrow();
  const newer = Buffer.from(file);
  newer[0] = 6;
  expect(() => decodeKv3(newer)).toThrow("Unsupported KV3 version");
});

test("a small KV3 file cannot ask for millions of values", () => {
  // Members without bytes of their own: the count is the only thing that grows.
  const list = (length: number): Kv3Document => ({
    format: Buffer.alloc(16),
    root: { tag: 10, element: { tag: 13 }, value: Array.from({ length }, () => ({ tag: 13, value: true })) },
  });
  const small = list(3);
  expect(decodeKv3(encodeKv3(small))).toEqual(small);
  const file = encodeKv3(list(1_000_001));
  expect(file.length).toBeLessThan(200);
  expect(() => decodeKv3(file)).toThrow("too many values");
});

test("a large binary value opens in a time that follows its size, and a file cut anywhere is refused", () => {
  const value = Buffer.alloc(24 * 1024 * 1024, "hexed");
  const large: Kv3Document = { format: Buffer.alloc(16), root: { tag: 7, value } };
  const file = encodeKv3(large);
  const start = performance.now();
  expect((decodeKv3(file).root.value as Buffer).equals(value)).toBe(true);
  expect(performance.now() - start).toBeLessThan(4000);
  const tiny = encodeKv3({ format: Buffer.alloc(16), root: { tag: 7, value: Buffer.alloc(40, 1) } });
  for (let size = 0; size < tiny.length; size++) expect(() => decodeKv3(tiny.subarray(0, size))).toThrow();
});
