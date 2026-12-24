/** CMsgHeroBuild, the protobuf message of a build in the game (citadel_gcmessages_common.proto). */
import { UPGRADE_COSTS } from "./abilities.ts";
import { MAX_BUILD_BYTES, MAX_COPIED_NOTE_BYTES } from "./config.ts";

export interface BuildMod {
  itemId: number;
  note?: string;
  requiredFlexSlots?: number;
  sellPriority?: number;
  imbueAbilityId?: number;
}
export interface BuildCategory {
  name: string;
  description?: string;
  width?: number;
  height?: number;
  optional?: boolean;
  mods: BuildMod[];
}
/** One ability point: currency 2 unlocks, currency 1 upgrades. */
export interface AbilityStep {
  abilityId: number;
  currency: number;
  delta: number;
  note?: string;
}
/** Absent fields stay out of the message: the cache and the pasted code use different sets. */
export interface HeroBuild {
  id?: number;
  heroId: number;
  authorId?: number;
  updatedAt?: number;
  name: string;
  description?: string;
  language?: number;
  version?: number;
  originId?: number;
  categories: BuildCategory[];
  abilitySteps: AbilityStep[];
  tags?: number[];
  development?: boolean;
  publishedAt?: number;
}

const VARINT = 0;
const FIXED64 = 1;
const BYTES = 2;
const FIXED32 = 5;

/** Protobuf writer. Fields left undefined are skipped. */
class Message {
  private readonly parts: Buffer[] = [];

  private varint(value: bigint): void {
    const bytes: number[] = [];
    let rest = BigInt.asUintN(64, value);
    while (rest >= 0x80n) {
      bytes.push(Number(rest & 0x7fn) | 0x80);
      rest >>= 7n;
    }
    bytes.push(Number(rest));
    this.parts.push(Buffer.from(bytes));
  }
  private key(field: number, wire: number): void {
    this.varint(BigInt(field * 8 + wire));
  }
  /** Integers and booleans. A negative number becomes 10 bytes, as protobuf requires. */
  int(field: number, value: number | boolean | undefined): this {
    if (value === undefined) return this;
    this.key(field, VARINT);
    this.varint(BigInt(value));
    return this;
  }
  float(field: number, value: number | undefined): this {
    if (value === undefined) return this;
    const bytes = Buffer.alloc(4);
    bytes.writeFloatLE(value);
    this.key(field, FIXED32);
    this.parts.push(bytes);
    return this;
  }
  bytes(field: number, value: Buffer | string | undefined): this {
    if (value === undefined) return this;
    const data = Buffer.from(value);
    this.key(field, BYTES);
    this.varint(BigInt(data.length));
    this.parts.push(data);
    return this;
  }
  end(): Buffer {
    return Buffer.concat(this.parts);
  }
}

interface Field {
  number: number;
  /** Bytes for text and messages, bits for fixed values, integer for the rest. */
  value: bigint | Buffer;
}

/** Splits a protobuf message into its fields. */
function parse(data: Buffer): Field[] {
  const fields: Field[] = [];
  let at = 0;
  const take = (size: number): Buffer => {
    if (at + size > data.length) throw new Error("Hero build message ends too early");
    at += size;
    return data.subarray(at - size, at);
  };
  const varint = (): bigint => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const byte = take(1).readUInt8();
      value |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return BigInt.asUintN(64, value);
    }
    throw new Error("Hero build message has an invalid number");
  };
  while (at < data.length) {
    const key = Number(varint());
    const wire = key & 7;
    const number = key >>> 3;
    if (number === 0) throw new Error("Hero build message has an invalid field");
    if (wire === VARINT) fields.push({ number, value: varint() });
    else if (wire === BYTES) fields.push({ number, value: take(Number(varint())) });
    else if (wire === FIXED32) fields.push({ number, value: take(4) });
    else if (wire === FIXED64) fields.push({ number, value: take(8) });
    else throw new Error(`Hero build message has an unsupported wire type ${wire}`);
  }
  return fields;
}

/** Typed access to the fields of one message. */
class Fields {
  private readonly fields: Field[];
  constructor(data: Buffer) {
    this.fields = parse(data);
  }
  private last(number: number): Field["value"] | undefined {
    return this.fields.findLast((field) => field.number === number)?.value;
  }
  int(number: number): number | undefined {
    const value = this.last(number);
    if (value === undefined) return undefined;
    if (typeof value !== "bigint") throw new Error(`Hero build field ${number} is not a number`);
    return Number(BigInt.asIntN(64, value));
  }
  flag(number: number): boolean | undefined {
    const value = this.int(number);
    return value === undefined ? undefined : value !== 0;
  }
  float(number: number): number | undefined {
    const value = this.last(number);
    if (value === undefined) return undefined;
    if (typeof value === "bigint" || value.length !== 4) throw new Error(`Hero build field ${number} is not a float`);
    return value.readFloatLE();
  }
  text(number: number): string | undefined {
    const value = this.last(number);
    if (value === undefined) return undefined;
    if (typeof value === "bigint") throw new Error(`Hero build field ${number} is not text`);
    return value.toString("utf8");
  }
  all(number: number): Buffer[] {
    return this.fields.flatMap(({ number: own, value }) =>
      own === number && typeof value !== "bigint" ? [value] : [],
    );
  }
  /** Repeated integers, packed or not. */
  ints(number: number): number[] {
    return this.fields.flatMap(({ number: own, value }) => {
      if (own !== number) return [];
      if (typeof value === "bigint") return [Number(value)];
      const list: number[] = [];
      let current = 0n;
      let shift = 0n;
      for (const byte of value) {
        if (shift > 63n) throw new Error(`Hero build field ${number} has a number that is too long`);
        current |= BigInt(byte & 0x7f) << shift;
        shift += 7n;
        if (byte < 0x80) {
          list.push(Number(current));
          current = 0n;
          shift = 0n;
        }
      }
      return list;
    });
  }
}

/** Removes the keys without a value, so a decoded build equals the one that was encoded. */
function defined<T extends object>(value: { [Key in keyof T]: T[Key] | undefined }): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

export function encodeHeroBuild(build: HeroBuild): Buffer {
  const details = new Message();
  for (const category of build.categories) {
    const message = new Message();
    for (const mod of category.mods) {
      if (Buffer.byteLength(mod.note ?? "") > MAX_COPIED_NOTE_BYTES) throw new Error("Item note is too long");
      const entry = new Message()
        .int(1, mod.itemId)
        .bytes(2, mod.note)
        .int(3, mod.requiredFlexSlots)
        .int(4, mod.sellPriority)
        .int(5, mod.imbueAbilityId);
      message.bytes(1, entry.end());
    }
    message.bytes(2, category.name).bytes(3, category.description);
    message.float(4, category.width).float(5, category.height).int(6, category.optional);
    details.bytes(1, message.end());
  }
  const order = new Message();
  for (const step of build.abilitySteps) {
    const change = new Message().int(1, step.abilityId).int(2, step.currency).int(3, step.delta).bytes(4, step.note);
    order.bytes(1, change.end());
  }
  if (build.abilitySteps.length > 0) details.bytes(2, order.end());

  const message = new Message()
    .int(1, build.id)
    .int(2, build.heroId)
    .int(3, build.authorId)
    .int(4, build.updatedAt)
    .bytes(5, build.name)
    .bytes(6, build.description)
    .int(7, build.language)
    .int(8, build.version)
    .int(9, build.originId)
    .bytes(10, details.end());
  for (const tag of build.tags ?? []) message.int(11, tag);
  const data = message.int(12, build.development).int(13, build.publishedAt).end();
  if (data.length > MAX_BUILD_BYTES) throw new Error(`Build is too large: ${data.length} bytes`);
  return data;
}

export function decodeHeroBuild(data: Buffer): HeroBuild {
  const root = new Fields(data);
  const heroId = root.int(2);
  if (heroId === undefined) throw new Error("Hero build has no hero");
  const details = new Fields(root.all(10)[0] ?? Buffer.alloc(0));
  const categories = details.all(1).map((bytes) => {
    const category = new Fields(bytes);
    return defined<BuildCategory>({
      name: category.text(2) ?? "",
      description: category.text(3),
      width: category.float(4),
      height: category.float(5),
      optional: category.flag(6),
      mods: category.all(1).map((entry) => {
        const mod = new Fields(entry);
        return defined<BuildMod>({
          itemId: mod.int(1) ?? 0,
          note: mod.text(2),
          requiredFlexSlots: mod.int(3),
          sellPriority: mod.int(4),
          imbueAbilityId: mod.int(5),
        });
      }),
    });
  });
  const order = new Fields(details.all(2)[0] ?? Buffer.alloc(0));
  const abilitySteps = order.all(1).map((bytes) => {
    const step = new Fields(bytes);
    return defined<AbilityStep>({
      abilityId: step.int(1) ?? 0,
      currency: step.int(2) ?? 0,
      delta: step.int(3) ?? 0,
      note: step.text(4),
    });
  });
  const tags = root.ints(11);
  return defined<HeroBuild>({
    id: root.int(1),
    heroId,
    authorId: root.int(3),
    updatedAt: root.int(4),
    name: root.text(5) ?? "",
    description: root.text(6),
    language: root.int(7),
    version: root.int(8),
    originId: root.int(9),
    categories,
    abilitySteps,
    tags: tags.length > 0 ? tags : undefined,
    development: root.flag(12),
    publishedAt: root.int(13),
  });
}

/** The cache keeps each build in field 1 of an envelope. The other fields are the user's preferences, empty here. */
const EMPTY_PREFERENCES = Buffer.from("120018004000", "hex");

export function wrapBuild(build: Buffer): Buffer {
  return Buffer.concat([new Message().bytes(1, build).end(), EMPTY_PREFERENCES]);
}
export function unwrapBuild(envelope: Buffer): Buffer {
  const build = new Fields(envelope).all(1)[0];
  if (!build) throw new Error("The envelope has no hero build");
  return build;
}

/** Ability points of an order: the first occurrence unlocks, the next three upgrade. */
export function abilitySteps(order: readonly number[]): AbilityStep[] {
  const done = new Map<number, number>();
  return order.map((abilityId) => {
    const count = done.get(abilityId) ?? 0;
    const cost = ABILITY_COSTS[count];
    if (!cost) throw new Error("An ability has more than four points");
    done.set(abilityId, count + 1);
    return { abilityId, currency: cost.currency, delta: -cost.points };
  });
}
const ABILITY_COSTS = [{ currency: 2, points: 1 }, ...UPGRADE_COSTS.map((points) => ({ currency: 1, points }))];
