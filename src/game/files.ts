/** Backups and safe replacement of Steam and game files. Every write goes through replaceFile. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/** Per kind, besides the oldest one: it is the copy from before Hexed. */
const KEEP = 5;
const DAY_MS = 24 * 3_600_000;
/** The newest copy of a kind has no limit, so there is always one to go back to. */
const KEEP_MS = 30 * DAY_MS;
const KEEP_FIRST_MS = 90 * DAY_MS;

/** The write did not happen because a program is open. It can be tried again later. */
export class BusyError extends Error {
  override name = "BusyError";
}

export interface Backup {
  id: string;
  /** What was saved: "builds-<account>", "launch-<account>" or "gameinfo". */
  kind: string;
  at: number;
}

export interface Backups {
  save(kind: string, data: Buffer): Promise<Backup>;
  list(kind?: string): Promise<Backup[]>;
  read(id: string): Promise<Buffer>;
  /** Deletes the copies that are over their time. */
  prune(): Promise<void>;
  /** Writes each copy of a kind again with less in it. The ones that cannot be read leave. */
  shrink(kind: string, change: (data: Buffer) => Buffer): Promise<void>;
}

const NAME = /^(\d+)_([a-z]+(?:-\d+)?)_([0-9a-f]{16})\.bak$/;
const hashOf = (data: Buffer): string => createHash("sha256").update(data).digest("hex").slice(0, 16);

export function createBackups(folder: string, now: () => number = Date.now): Backups {
  const list = async (kind?: string): Promise<Backup[]> => {
    const names = await readdir(folder).catch(() => [] as string[]);
    return names
      .flatMap((id) => {
        const match = NAME.exec(id);
        return match && (!kind || match[2] === kind) ? [{ id, kind: match[2] ?? "", at: Number(match[1]) }] : [];
      })
      .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  };
  const read = async (id: string): Promise<Buffer> => {
    const hash = NAME.exec(id)?.[3];
    if (!hash) throw new Error("Unknown backup");
    const data = await readFile(join(folder, id));
    if (hashOf(data) !== hash) throw new Error("This backup is damaged");
    return data;
  };
  const write = async (kind: string, data: Buffer, at: number): Promise<Backup> => {
    await mkdir(folder, { recursive: true });
    const id = `${at}_${kind}_${hashOf(data)}.bak`;
    await writeFile(join(folder, id), data);
    await read(id);
    return { id, kind, at };
  };
  const remove = (id: string): Promise<void> => rm(join(folder, id), { force: true });
  const pruneKind = async (kind: string): Promise<void> => {
    const [, ...older] = await list(kind);
    const first = older.pop();
    const age = ({ at }: Backup): number => now() - at;
    for (const [index, old] of older.entries()) if (index + 1 >= KEEP || age(old) > KEEP_MS) await remove(old.id);
    if (first && age(first) > KEEP_FIRST_MS) await remove(first.id);
  };
  return {
    list,
    read,
    async save(kind, data) {
      const backup = await write(kind, data, now());
      await pruneKind(kind);
      return backup;
    },
    async prune() {
      for (const kind of new Set((await list()).map((backup) => backup.kind))) await pruneKind(kind);
    },
    async shrink(kind, change) {
      for (const old of await list(kind)) {
        let next: Buffer | null = null;
        try {
          const data = await read(old.id);
          next = change(data);
          if (next.equals(data)) continue;
          await write(kind, next, old.at);
        } catch (error) {
          if (next) throw error; // The disk refused the new one, so the old one stays.
        }
        await remove(old.id);
      }
    },
  };
}

export interface Replacement {
  file: string;
  /** Content that the new version was made from. If the file changed since then, nothing is written. */
  expected: Buffer;
  next: Buffer;
  backups: Backups;
  kind: string;
  /** What the copy holds, when undoing needs less than the whole file. */
  saved?: Buffer;
  /** Returns the program that blocks the write, if any. */
  blockedBy: () => Promise<string | null>;
  /** Extra check on the bytes that were read back. */
  verify?: (written: Buffer) => void;
}

async function writeDurably(file: string, data: Buffer): Promise<void> {
  const handle = await open(file, "wx");
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Backs up, writes next to the file, renames, reads again and compares. A mismatch restores the original. */
export async function replaceFile(request: Replacement): Promise<Backup> {
  const { file, expected, next, backups, kind, saved = expected, blockedBy, verify } = request;
  const ensureFree = async (): Promise<void> => {
    const program = await blockedBy();
    if (program) throw new BusyError(`${program} is open`);
    if (!(await readFile(file)).equals(expected))
      throw new BusyError(`${basename(file)} changed while it was being read`);
  };
  await ensureFree();
  const backup = await backups.save(kind, saved);
  const temp = join(dirname(file), `.${basename(file)}.${randomUUID()}.hexed`);
  try {
    await writeDurably(temp, next);
    await ensureFree();
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  try {
    const written = await readFile(file);
    if (!written.equals(next)) throw new Error("the file on disk is different from what was written");
    verify?.(written);
  } catch (error) {
    try {
      await writeDurably(temp, expected);
      await rename(temp, file);
    } catch {
      throw new Error(`${basename(file)} may be damaged. Use "Restore backup" with ${backup.id}`, { cause: error });
    }
    throw new Error(`${basename(file)} was restored: ${(error as Error).message}`, { cause: error });
  }
  return backup;
}

export async function restoreBackup(
  request: Omit<Replacement, "expected" | "next" | "verify"> & { id: string },
): Promise<void> {
  const { id, ...rest } = request;
  if (NAME.exec(id)?.[2] !== rest.kind) throw new Error("This backup belongs to another file or account");
  const [expected, next] = [await readFile(rest.file), await rest.backups.read(id)];
  if (!expected.equals(next)) await replaceFile({ ...rest, expected, next });
}
