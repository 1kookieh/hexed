/** Borrows the clipboard for the seconds that the mod needs, and gives back what the player had there. */
import type { Clipboard, ClipboardBookmark, ClipboardItem } from "electron";

type Payload = Blob | ClipboardBookmark;
export interface ClipboardDeps {
  clipboard: Pick<Clipboard, "read" | "readText" | "write" | "writeText" | "clear">;
  createItem: (parts: Record<string, Payload>) => ClipboardItem;
}
export interface ClipboardLease {
  readonly active: boolean;
  /** Throws, with the clipboard untouched, when its content cannot be saved. */
  lend(code: string): Promise<void>;
  /** Another code in the same loan, unless the player copied something meanwhile. */
  renew(code: string): Promise<void>;
  /** Does nothing when nothing is lent. When it throws, the loan goes on, and another call tries again. Content copied by the player in the meantime stays. */
  giveBack(): Promise<void>;
  /** Manual path: the code stays in the clipboard. */
  copy(code: string): Promise<void>;
}

const MAX_SAVED_BYTES = 64 * 1024 * 1024;
/** How often a return is tried. What Windows refuses each time cannot be put back. */
const MAX_RETURNS = 20;

/** Windows lets one program at a time open the clipboard, so a call can fail only because of the moment. */
const again = <T>(work: () => Promise<T>): Promise<T> =>
  work().catch(async () => {
    await new Promise((done) => setTimeout(done, 100));
    return work();
  });

export function createLease({ clipboard, createItem }: ClipboardDeps): ClipboardLease {
  let lent: { code: string; original: Record<string, Payload>[]; failures: number } | null = null;
  let last: Promise<unknown> = Promise.resolve();
  /** One operation at a time: a return never runs in the middle of a loan. */
  const inOrder = (work: () => Promise<void>): Promise<void> => {
    const next = last.then(work, work);
    last = next.catch(() => undefined);
    return next;
  };

  async function save(): Promise<Record<string, Payload>[]> {
    let bytes = 0;
    const saved: Record<string, Payload>[] = [];
    for (const item of await again(() => clipboard.read())) {
      const parts: Record<string, Payload> = {};
      for (const type of item.types) {
        const part = (await item.getType(type)) as Payload;
        // Read now: after the write, the source of a lazy blob is gone.
        const copy = part instanceof Blob ? new Blob([await part.arrayBuffer()], { type: part.type }) : part;
        if (copy instanceof Blob) bytes += copy.size;
        if (bytes > MAX_SAVED_BYTES) throw new Error("The clipboard holds too much to put back");
        parts[type] = copy;
      }
      if (item.types.length > 0) saved.push(parts);
    }
    return saved;
  }

  async function restore(): Promise<void> {
    const loan = lent;
    if (!loan) return;
    try {
      if ((await again(() => clipboard.readText())) === loan.code) {
        if (loan.original.length === 0) clipboard.clear();
        else await again(() => clipboard.write(loan.original.map(createItem)));
      }
    } catch (error) {
      // Still lent: the next call tries again, because this is the only copy of what the player had.
      loan.failures += 1;
      if (loan.failures >= MAX_RETURNS) lent = null;
      throw error;
    }
    lent = null;
  }

  return {
    get active() {
      return lent !== null;
    },
    lend: (code) =>
      inOrder(async () => {
        if (lent) return;
        const original = await save();
        lent = { code, original, failures: 0 };
        try {
          await again(() => clipboard.writeText(code));
        } catch (error) {
          await restore();
          throw error;
        }
      }),
    renew: (code) =>
      inOrder(async () => {
        if (!lent || (await again(() => clipboard.readText())) !== lent.code) return;
        await again(() => clipboard.writeText(code));
        lent.code = code;
      }),
    giveBack: () => inOrder(restore),
    copy: (code) =>
      inOrder(async () => {
        lent = null;
        await again(() => clipboard.writeText(code));
      }),
  };
}
