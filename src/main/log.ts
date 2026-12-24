/** The log of the app: one file, small, masked, and without anything older than a month. */
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mask } from "../core/mask.ts";

const FILE = "hexed.log";
const MAX_BYTES = 512 * 1024;
const MAX_LINE = 500;
const KEEP_MS = 30 * 24 * 3_600_000;

export interface Log {
  (message: string): void;
  /** The last lines, for the diagnosis. */
  tail(lines: number): string[];
  /** Writes nothing more, so that the folder can be deleted. */
  close(): void;
}

/** "words" is asked for at each line: a name can become known later. */
export function openLog(folder: string, now: () => number, words: () => readonly string[]): Log {
  const file = join(folder, FILE);
  const read = (): string[] => {
    try {
      return readFileSync(file, "utf8").split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };
  /** Keeps the newest lines, half of the limit, so that this does not run at each line. */
  function trim(): void {
    const limit = new Date(now() - KEEP_MS).toISOString();
    const kept: string[] = [];
    let bytes = 0;
    for (const line of read().reverse()) {
      bytes += Buffer.byteLength(line) + 1;
      if (bytes > MAX_BYTES / 2 || line.slice(0, limit.length) < limit) break;
      kept.push(`${line}\n`);
    }
    writeFileSync(file, kept.reverse().join(""));
  }
  let isOpen = true;
  const quietly = (work: () => void): void => {
    try {
      work();
    } catch {
      // Without a disk there is no log, and the app goes on.
    }
  };
  quietly(() => {
    mkdirSync(folder, { recursive: true });
    // Versions up to 1.5.0 wrote one file per month, without the mask.
    for (const name of readdirSync(folder)) if (/^\d{4}-\d{2}\.log$/.test(name)) rmSync(join(folder, name));
    trim();
  });
  const write = (message: string): void =>
    quietly(() => {
      if (!isOpen) return;
      const text = mask(message.replace(/\s+/g, " "), words()).slice(0, MAX_LINE);
      mkdirSync(folder, { recursive: true });
      appendFileSync(file, `${new Date(now()).toISOString()} ${text}\n`);
      if (statSync(file).size > MAX_BYTES) trim();
    });
  return Object.assign(write, {
    tail: (lines: number) => read().slice(-lines),
    close: () => {
      isOpen = false;
    },
  });
}
