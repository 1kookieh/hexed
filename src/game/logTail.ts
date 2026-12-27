/** Follows console.log while the game writes it. */
import { type FileHandle, open, stat } from "node:fs/promises";

/** The game writes a few lines at a time. A longer log is read in parts, in the same call. */
const CHUNK = 64 * 1024;
/** A longer line is garbage: nothing that Hexed reads comes close to it. */
const MAX_LINE = 64 * 1024;

export interface LogTail {
  /** Complete lines written since the last call. "restarted" means that the game created the file again. */
  read(): Promise<{ lines: string[]; restarted: boolean }>;
}

export function createLogTail(file: string): LogTail {
  let offset = 0;
  let identity = "";
  let rest = Buffer.alloc(0);
  const buffer = Buffer.allocUnsafeSlow(CHUNK);

  return {
    async read() {
      let handle: FileHandle;
      let info: { size: number; id: string };
      try {
        const { size, birthtimeMs, ino } = await stat(file, { bigint: false });
        info = { size, id: `${ino}-${birthtimeMs}` };
        // Node opens files in shared mode on Windows, so the game keeps writing.
        handle = await open(file, "r");
      } catch {
        return { lines: [], restarted: false }; // Not created yet, or being replaced: try again later.
      }
      try {
        const restarted = identity !== "" && (info.id !== identity || info.size < offset);
        if (restarted) {
          offset = 0;
          rest = Buffer.alloc(0);
        }
        identity = info.id;
        const lines: string[] = [];
        for (;;) {
          const { bytesRead } = await handle.read(buffer, 0, CHUNK, offset);
          if (bytesRead === 0) break;
          offset += bytesRead;
          const data = Buffer.concat([rest, buffer.subarray(0, bytesRead)]);
          const end = data.lastIndexOf(0x0a) + 1;
          rest = Buffer.from(data.subarray(end));
          if (rest.length > MAX_LINE) rest = Buffer.alloc(0);
          // One by one: a spread of this size can overflow the stack.
          if (end > 0) for (const line of data.toString("utf8", 0, end).split(/\r?\n/).slice(0, -1)) lines.push(line);
          if (bytesRead < CHUNK) break; // The end of the file: what comes now is for the next call.
        }
        return { lines, restarted };
      } finally {
        await handle.close();
      }
    },
  };
}
