/** Takes old answers out of the cache folder. The app works without any of them. */
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";

/** Statistics are of a balance patch, and nothing reads them after this. */
const KEEP_MS = 14 * 24 * 3_600_000;
/** Versions up to 1.5.0 kept answers about other people here. The files with these names no longer say who they are. */
const PEOPLE = /^(scoreboards-players|players-(steam|rank|steam-search))-/;
/** Published builds, which had the account of the author. */
const BUILDS = /^v1-builds-/;

/** Returns how many files left. "all" also takes what those versions left, which one time is enough for. */
export async function cleanCache(folder: string, now: number, all: boolean): Promise<number> {
  const names = await readdir(folder).catch(() => [] as string[]);
  let gone = 0;
  for (const name of names) {
    if (!/\.(json|tmp)$/.test(name) || name === "budget.json") continue;
    const file = join(folder, name);
    try {
      const isOld = (await stat(file)).mtimeMs < now - KEEP_MS;
      const hasPerson =
        all &&
        (PEOPLE.test(name) || (BUILDS.test(name) && (await readFile(file, "utf8")).includes("author_account_id")));
      if (!isOld && !hasPerson) continue;
      await rm(file, { force: true });
      gone++;
    } catch {
      // In use, or gone already: the next start tries again.
    }
  }
  return gone;
}
