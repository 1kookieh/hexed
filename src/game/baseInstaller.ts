/** Puts the bases in "My Builds" with the game closed. */
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import {
  type CachePlan,
  type DefaultBuilds,
  type Pasted,
  foreignContent,
  ownKeys,
  planInstall,
  planRemoval,
  type Selection,
} from "../core/buildCache.ts";
import type { HeroBuild } from "../core/heroBuild.ts";
import { decodeKv3, encodeKv3, type Kv3Document } from "../core/kv3.ts";
import { type Backups, BusyError, replaceFile, restoreBackup } from "./files.ts";
import type { Processes } from "./steam.ts";

export interface InstallTarget {
  file: string;
  accountId: number;
  /** Bases that the mod may have pasted since the last installation. */
  pasted?: Pasted;
  backups: Backups;
  processes: Processes;
}

export type InstallResult =
  /** The game is open: try again when it closes. */
  | { status: "deferred" }
  /** The game has never saved a build here: open it once. */
  | { status: "missing" }
  | {
      status: "installed" | "unchanged";
      created: number;
      updated: number;
      removed: number;
      /** Local build ID by hero and style: "13:gun". */
      ids: Record<string, number>;
      backupId?: string;
    };

const backupKind = (accountId: number): string => `builds-${accountId}`;
const gameOpen = (processes: Processes) => async (): Promise<string | null> =>
  (await processes.isRunning("deadlock.exe")) ? "Deadlock" : null;

async function apply(target: InstallTarget, plan: (document: Kv3Document) => CachePlan): Promise<InstallResult> {
  const { file, accountId, pasted, backups, processes } = target;
  if (await processes.isRunning("deadlock.exe")) return { status: "deferred" };
  let expected: Buffer;
  try {
    expected = await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    throw error;
  }
  const before = decodeKv3(expected);
  // Proof that this file is fully understood before changing anything in it.
  if (!isDeepStrictEqual(decodeKv3(encodeKv3(before)), before))
    throw new Error("The build cache has an unknown format");

  const { document, created, updated, removed, ids, selection } = plan(before);
  const counts = { created, updated, removed, ids: Object.fromEntries(ids) };
  if (isDeepStrictEqual(document, before)) return { status: "unchanged", ...counts };

  const others = foreignContent(before, accountId, selection, pasted);
  if (!isDeepStrictEqual(foreignContent(document, accountId, selection, pasted, before), others)) {
    throw new Error("A build that is not from Hexed would change");
  }
  try {
    const backup = await replaceFile({
      file,
      expected,
      next: encodeKv3(document),
      backups,
      kind: backupKind(accountId),
      blockedBy: gameOpen(processes),
      verify(written) {
        if (!isDeepStrictEqual(decodeKv3(written), document)) throw new Error("the builds read back are different");
      },
    });
    return { status: "installed", ...counts, backupId: backup.id };
  } catch (error) {
    if (error instanceof BusyError) return { status: "deferred" };
    throw error;
  }
}

export function installBases(
  target: InstallTarget,
  bases: readonly HeroBuild[],
  options: {
    now: number;
    keepSelected?: Selection;
    /** Valve's built-in default build IDs per hero, treated as "no build chosen by the player". */
    defaultBuilds?: DefaultBuilds;
    /** Heroes whose data is still arriving: a style that is missing for them is only late, and stays. */
    incomplete?: ReadonlySet<number>;
    /** The builds in the game are in another language. */
    renew?: boolean;
  },
): Promise<InstallResult> {
  const { now, keepSelected, defaultBuilds, incomplete, renew } = options;
  return apply(target, (document) =>
    planInstall(document, target.accountId, bases, now, keepSelected, incomplete, renew, target.pasted, defaultBuilds),
  );
}

/** What Hexed has in "My Builds", or null when the game has never saved a build. */
export async function installedKeys({
  file,
  accountId,
  pasted,
}: Pick<InstallTarget, "file" | "accountId" | "pasted">): Promise<string[] | null> {
  try {
    return ownKeys(decodeKv3(await readFile(file)), accountId, pasted);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function removeBuilds(target: InstallTarget): Promise<InstallResult> {
  return apply(target, (document) => planRemoval(document, target.accountId, target.pasted));
}

export async function restoreBuilds(target: InstallTarget, id: string): Promise<"restored" | "deferred"> {
  const { file, accountId, backups, processes } = target;
  try {
    await restoreBackup({ file, id, backups, kind: backupKind(accountId), blockedBy: gameOpen(processes) });
    return "restored";
  } catch (error) {
    if (error instanceof BusyError) return "deferred";
    throw error;
  }
}
