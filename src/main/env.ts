/** Where the app reads and writes. Only the installed app, with no override, may touch the real folders. */
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, isAbsolute, resolve } from "node:path";

export interface AppEnv {
  /** The installed app on the real Steam. False in development, tests and any run with an override. */
  real: boolean;
  dataDir: string;
  steamRoot?: string;
  gameDir?: string;
  now: () => number;
}

/** Resolves links and junctions, also for a path that does not exist yet. */
function realPath(path: string): string {
  const full = resolve(path);
  if (existsSync(full)) return realpathSync.native(full);
  const parent = dirname(full);
  return parent === full ? full : join(realPath(parent), relative(parent, full));
}

/** Throws unless every path is inside the temporary folder of Windows. Steam is never there. */
export function assertSandboxed(...paths: string[]): void {
  const temp = realPath(tmpdir());
  for (const path of paths) {
    const inside = relative(temp, realPath(path));
    if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
      throw new Error(`Development and tests only use the temporary folder, not ${path}`);
  }
}

export function resolveEnv(vars: NodeJS.ProcessEnv, options: { packaged: boolean; appData: string }): AppEnv {
  const { HEXED_DATA, HEXED_STEAM, HEXED_GAME, HEXED_NOW } = vars;
  const overridden = [HEXED_DATA, HEXED_STEAM, HEXED_GAME, HEXED_NOW].some(Boolean);
  if (options.packaged && !overridden) return { real: true, dataDir: join(options.appData, "Hexed"), now: Date.now };

  const sandbox = join(tmpdir(), "hexed-dev");
  const dataDir = HEXED_DATA ?? join(sandbox, "data");
  const steamRoot = HEXED_STEAM ?? join(sandbox, "steam");
  assertSandboxed(dataDir, steamRoot, ...(HEXED_GAME ? [HEXED_GAME] : []));
  mkdirSync(dataDir, { recursive: true });
  const start = HEXED_NOW ? Date.parse(HEXED_NOW) : Date.now();
  if (Number.isNaN(start)) throw new Error("HEXED_NOW is not a date");
  const offset = start - Date.now();
  return {
    real: false,
    dataDir,
    steamRoot,
    ...(HEXED_GAME ? { gameDir: HEXED_GAME } : {}),
    now: () => Date.now() + offset,
  };
}
