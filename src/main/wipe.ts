/** Deletes what the app wrote in its folder. Only the names that it uses: the folder can hold a file of the player. */
import { readdir, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";

const OURS =
  /^(settings|bases|broker|pool)\.json(\.[\w-]+\.tmp)?$|^(cache|history|logs|backups|browser)$|^(lockfile|DevToolsActivePort|close-steam\.lnk|\.updaterId)$/;

/** "browser" is open while the app runs, so only the uninstaller can take it. Returns what stayed. */
export async function wipeData(dataDir: string, { browser }: { browser: boolean }): Promise<string[]> {
  const left: string[] = [];
  for (const name of await readdir(dataDir).catch(() => [] as string[])) {
    if (!OURS.test(name) || (name === "browser" && !browser)) continue;
    await rm(join(dataDir, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() =>
      left.push(name),
    );
  }
  await rmdir(dataDir).catch(() => undefined); // Only when it is empty.
  return left;
}
