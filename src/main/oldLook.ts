/** Versions up to 1.3.0 kept the look in the storage of their page, which was on "file://". */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BrowserWindow } from "electron";
import type { Settings } from "../core/contract.ts";

const LIMIT_MS = 5000;

export function oldPreferences(kept: Record<string, unknown>): Partial<Settings> {
  const { theme, size, contrast, heroes } = kept;
  return {
    ...(theme === "christmas" || theme === "classic" ? { theme } : {}),
    ...(size === "112" || size === "125" ? { textSize: size === "112" ? 112 : 125 } : {}),
    ...(contrast === "strong" ? { strongContrast: true } : {}),
    ...(heroes === "table" ? { heroesTable: true } : {}),
  };
}

/** Empty for a new installation, and for one that has the look in its settings already. */
export async function readOldLook(dataDir: string, page: string): Promise<Partial<Settings>> {
  const saved = await readFile(join(dataDir, "settings.json"), "utf8").catch(() => null);
  if (saved === null || saved.includes('"theme"')) return {};
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    const kept = window
      .loadFile(page)
      .then(() => window.webContents.executeJavaScript("({ ...localStorage })") as Promise<Record<string, unknown>>);
    const limit = new Promise<Record<string, unknown>>((done) => setTimeout(() => done({}), LIMIT_MS));
    return oldPreferences(await Promise.race([kept, limit]));
  } catch {
    return {};
  } finally {
    window.destroy();
  }
}
