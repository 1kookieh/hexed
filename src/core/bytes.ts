/** Reads little-endian values in order. Every read outside the limits fails with a clear message. */
export class ByteReader {
  private at = 0;
  constructor(private readonly data: Buffer) {}

  get left(): number {
    return this.data.length - this.at;
  }
  take(size: number): Buffer {
    if (size < 0 || size > this.left) throw new Error(`Unexpected end of data: needed ${size} bytes, had ${this.left}`);
    this.at += size;
    return this.data.subarray(this.at - size, this.at);
  }
  align(size: number): void {
    this.take((size - (this.at % size)) % size);
  }
  sub(size: number): ByteReader {
    return new ByteReader(this.take(size));
  }
  u8(): number {
    return this.take(1).readUInt8();
  }
  u16(): number {
    return this.take(2).readUInt16LE();
  }
  u32(): number {
    return this.take(4).readUInt32LE();
  }
  i32(): number {
    return this.take(4).readInt32LE();
  }
  /** Text up to the next zero byte. */
  text(): string {
    const end = this.data.indexOf(0, this.at);
    if (end < 0) throw new Error("Unexpected end of data: text without a terminator");
    const bytes = this.take(end - this.at);
    this.take(1);
    return bytes.toString("utf8");
  }
  end(name: string): void {
    if (this.left > 0) throw new Error(`${this.left} unread bytes in ${name}`);
  }
}

export function u16(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => bytes.writeUInt16LE(value, index * 2));
  return bytes;
}

export function u32(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32LE(value, index * 4));
  return bytes;
}
