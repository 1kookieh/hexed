/** Backups and safe replacement of Steam and game files. Every write goes through replaceFile. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/** Per kind, besides the oldest one: it is the copy from before Hexed. */
const KEEP = 20;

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
  return {
    list,
    read,
    async save(kind, data) {
      await mkdir(folder, { recursive: true });
      const at = now();
      const id = `${at}_${kind}_${hashOf(data)}.bak`;
      await writeFile(join(folder, id), data);
      await read(id);
      for (const old of (await list(kind)).slice(KEEP, -1)) await rm(join(folder, old.id), { force: true });
      return { id, kind, at };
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
  const { file, expected, next, backups, kind, blockedBy, verify } = request;
  const ensureFree = async (): Promise<void> => {
    const program = await blockedBy();
    if (program) throw new BusyError(`${program} is open`);
    if (!(await readFile(file)).equals(expected))
      throw new BusyError(`${basename(file)} changed while it was being read`);
  };
  await ensureFree();
  const backup = await backups.save(kind, expected);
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
