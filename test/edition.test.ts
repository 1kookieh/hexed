import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const shell = vi.hoisted(() => ({ readShortcutLink: vi.fn(), writeShortcutLink: vi.fn(() => true) }));
vi.mock("electron", () => ({ app: {}, shell }));
const { isDeadShortcut, repairShortcut, WINDOWS_ID } = await import("../src/main/edition.ts");

let folder: string;
let link: string;
let program: string;
beforeEach(async () => {
  vi.clearAllMocks();
  folder = await mkdtemp(join(tmpdir(), "hexed-edition-"));
  [link, program] = [join(folder, "Hexed.lnk"), join(folder, "Hexed.exe")];
  await writeFile(link, "");
  await writeFile(program, "");
});
afterEach(() => rm(folder, { recursive: true, force: true }));
const leadsTo = (target: string, appUserModelId = WINDOWS_ID): void =>
  void shell.readShortcutLink.mockReturnValue({ target, appUserModelId });

test("Windows knows the program by the ID of the installer", async () => {
  expect(await readFile("electron-builder.yml", "utf8")).toContain(`appId: ${WINDOWS_ID}\n`);
});

test("a shortcut is dead when its program is gone, or leaves with the portable version", () => {
  const ours = { target: "C:\\Temp\\a\\Hexed.exe", appUserModelId: WINDOWS_ID };
  expect(isDeadShortcut(ours, null, () => true)).toBe(false);
  expect(isDeadShortcut(ours, null, (file) => file === "C:\\")).toBe(true);
  expect(isDeadShortcut(ours, null, () => false)).toBe(false); // The whole drive is away.
  expect(isDeadShortcut(ours, "c:\\temp\\A\\Hexed.exe", () => true)).toBe(true);
  expect(isDeadShortcut({ ...ours, appUserModelId: "other" }, null, (file) => file === "C:\\")).toBe(false);
});

test("a dead shortcut leads to the installed program again, or goes away without one", async () => {
  leadsTo(program);
  await repairShortcut(link, () => Promise.resolve(null));
  expect([existsSync(link), shell.writeShortcutLink.mock.calls.length]).toEqual([true, 0]);
  leadsTo(join(folder, "gone", "Hexed.exe"));
  await repairShortcut(link, () => Promise.resolve(program));
  expect(shell.writeShortcutLink).toHaveBeenCalledExactlyOnceWith(link, "update", { target: program, cwd: folder });
  expect(existsSync(link)).toBe(true);
  await repairShortcut(link, () => Promise.resolve(null));
  expect(existsSync(link)).toBe(false);
  await repairShortcut(link, () => Promise.resolve(null)); // Nothing is there any more.
  expect(shell.readShortcutLink).toHaveBeenCalledTimes(3);
});
