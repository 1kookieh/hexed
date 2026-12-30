/**
 * Formats that reach the game, checked with random content: what is written has to be read back the same.
 * The assert of fast-check is a promise: without "await" a test passes without checking anything.
 */
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { decodeBuildCode, encodeBuildCode } from "../src/core/buildCode.ts";
import { decodeHeroBuild, encodeHeroBuild, type HeroBuild } from "../src/core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Value, TAG } from "../src/core/kv3.ts";
import { lz4Decode, lz4Encode } from "../src/core/lz4.ts";
import { escapeVdf, parseVdf } from "../src/core/vdf.ts";

const id = fc.integer({ min: 0, max: 0xffffffff });
const small = fc.integer({ min: -1000, max: 1000 });
const text = fc.string({ unit: "binary", maxLength: 40 });
const float = fc.float({ noNaN: true, noDefaultInfinity: true });
const bytes = (maxLength: number): fc.Arbitrary<Buffer> =>
  fc.uint8Array({ maxLength }).map((data) => Buffer.from(data));

const build: fc.Arbitrary<HeroBuild> = fc.record(
  {
    id,
    heroId: id,
    authorId: id,
    updatedAt: id,
    name: text,
    description: text,
    language: small,
    version: small,
    originId: id,
    categories: fc.array(
      fc.record(
        {
          name: text,
          description: text,
          width: float,
          height: float,
          optional: fc.boolean(),
          mods: fc.array(
            fc.record(
              { itemId: id, note: text, requiredFlexSlots: small, sellPriority: small, imbueAbilityId: id },
              { requiredKeys: ["itemId"] },
            ),
            { maxLength: 6 },
          ),
        },
        { requiredKeys: ["name", "mods"] },
      ),
      { maxLength: 5 },
    ),
    abilitySteps: fc.array(
      fc.record(
        { abilityId: id, currency: small, delta: small, note: text },
        { requiredKeys: ["abilityId", "currency", "delta"] },
      ),
      { maxLength: 8 },
    ),
    tags: fc.array(id, { minLength: 1, maxLength: 4 }),
    development: fc.boolean(),
    publishedAt: id,
  },
  { requiredKeys: ["heroId", "name", "categories", "abilitySteps"] },
);

test("any build survives the message and the build code", async () => {
  await fc.assert(
    fc.property(build, (value) => {
      expect(decodeHeroBuild(encodeHeroBuild(value))).toEqual(value);
      expect(decodeBuildCode(encodeBuildCode(value))).toEqual(value);
    }),
  );
});

const word = text.filter((value) => !value.includes("\0"));
const byte = fc.integer({ min: 0, max: 255 });
const scalars = {
  2: fc.boolean(),
  3: fc.bigInt({ min: -(2n ** 63n), max: 2n ** 63n - 1n }),
  4: fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }),
  5: fc.double({ noNaN: true }),
  11: fc.integer(),
  12: id,
  19: float,
  20: fc.integer({ min: -32768, max: 32767 }),
  21: fc.integer({ min: 0, max: 65535 }),
  22: fc.integer({ min: -128, max: 127 }),
  23: byte,
};
const typed = <T extends object>(value: fc.Arbitrary<T>): fc.Arbitrary<T> =>
  fc
    .tuple(value, fc.record({ flag: byte, extension: byte }, { requiredKeys: [] }))
    .map(([node, type]) => ({ ...node, ...type }));
const leaf: fc.Arbitrary<Kv3Value> = typed(
  fc.oneof(
    fc.constantFrom<Kv3Value>({ tag: 1, value: null }, { tag: 13, value: true }, { tag: 15, value: 0n }),
    ...Object.entries(scalars).map(([tag, value]) =>
      (value as fc.Arbitrary<boolean | number | bigint>).map((entry): Kv3Value => ({ tag: Number(tag), value: entry })),
    ),
    word.map((value): Kv3Value => ({ tag: TAG.string, value })),
    bytes(60).map((value): Kv3Value => ({ tag: TAG.blob, value })),
  ),
);
const typedArray: fc.Arbitrary<Kv3Value> = fc
  .tuple(
    fc.constantFrom(TAG.typedArray, TAG.shortArray, TAG.auxArray),
    fc.array(
      scalars[11].map((value): Kv3Value => ({ tag: 11, value })),
      { maxLength: 9 },
    ),
  )
  .map(([tag, value]) => ({ tag, value, element: { tag: 11 } }));
const { node } = fc.letrec<{ node: Kv3Value }>((tie) => ({
  node: fc.oneof(
    { maxDepth: 4, withCrossShrink: true },
    leaf,
    typedArray,
    typed(fc.array(tie("node"), { maxLength: 5 }).map((value): Kv3Value => ({ tag: TAG.array, value }))),
    typed(
      fc.array(fc.tuple(word, tie("node")), { maxLength: 5 }).map((value): Kv3Value => ({ tag: TAG.object, value })),
    ),
  ),
}));

test("any KV3 document survives, with its types, flags and order", async () => {
  const format = Buffer.alloc(16, 7);
  await fc.assert(
    fc.property(node, (root) => {
      expect(decodeKv3(encodeKv3({ format, root }))).toEqual({ format, root });
    }),
  );
});

test("binary values longer than one LZ4 frame survive", async () => {
  const format = Buffer.alloc(16, 7);
  await fc.assert(
    fc.property(fc.integer({ min: 16_380, max: 50_000 }), byte, bytes(30), (size, fill, tail) => {
      const blobs = [Buffer.alloc(size, fill), tail].map((value): Kv3Value => ({ tag: TAG.blob, value }));
      const file = encodeKv3({ format, root: { tag: TAG.array, value: blobs } });
      expect((decodeKv3(file).root.value as Kv3Value[]).map(({ value }) => value)).toEqual(
        blobs.map(({ value }) => value),
      );
    }),
    { numRuns: 25 },
  );
});

test("any data survives LZ4", async () => {
  await fc.assert(
    fc.property(bytes(1200), (data) => {
      expect(lz4Decode(lz4Encode(data), data.length).equals(data)).toBe(true);
    }),
  );
});

/** Mostly the characters with a meaning in the file, which random text almost never has. */
const awkward = fc.string({
  unit: fc.constantFrom("\\", '"', "\n", "\t", "{", "}", "/", " ", "a", "é"),
  maxLength: 20,
});

test("any name and value survive a Valve text file", async () => {
  await fc.assert(
    fc.property(awkward, fc.oneof(awkward, text), (key, value) => {
      expect(parseVdf(`"root" { "${escapeVdf(key)}" "${escapeVdf(value)}" }`)[0]?.children?.[0]).toMatchObject({
        key,
        value,
      });
    }),
  );
});
