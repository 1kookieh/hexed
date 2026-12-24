import { closeSync, openSync } from "node:fs";
import type * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { rankRows } from "../src/main/screen.ts";
import { openSettings, parseSettings } from "../src/main/store.ts";

const held = vi.hoisted(() => ({ failures: 0 }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof fs>();
  return {
    ...real,
    rename: async (from: string, to: string) => {
      if (held.failures > 0) {
        held.failures--;
        throw Object.assign(new Error("EPERM: file is held"), { code: "EPERM" });
      }
      return real.rename(from, to);
    },
  };
});

let folder: string;
const settingsPath = (): string => join(folder, "settings.json");
const savedTheme = async (): Promise<unknown> => JSON.parse(await readFile(settingsPath(), "utf8")).theme;
beforeEach(async () => {
  held.failures = 0;
  folder = await mkdtemp(join(tmpdir(), "hexed-store-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

test("a settings file that is held for a moment still gets saved", async () => {
  held.failures = 2;
  const settings = await openSettings(folder);
  await settings.update({ theme: "classic" });
  expect(held.failures).toBe(0);
  expect(await savedTheme()).toBe("classic");
}, 15_000);

test("a settings file that stays held is logged, kept in memory, and saved again when it is free", async () => {
  const logged: string[] = [];
  const settings = await openSettings(folder, (message) => logged.push(message));
  await settings.update({ theme: "season" });
  held.failures = Infinity;
  await settings.update({ theme: "classic" });
  expect(settings.value.theme).toBe("classic");
  expect(logged.join("\n")).toContain("EPERM");
  expect(await savedTheme()).toBe("season");
  held.failures = 0;
  await settings.settled();
  expect(await savedTheme()).toBe("classic");
}, 15_000);

test.skipIf(process.platform !== "win32")(
  "a settings file that another program holds for a moment is saved",
  async () => {
    const settings = await openSettings(folder);
    await settings.update({ theme: "season" });
    const handle = openSync(settingsPath(), "r");
    let closed = false;
    const release = setTimeout(() => {
      closeSync(handle);
      closed = true;
    }, 120);
    try {
      await settings.update({ theme: "classic" });
    } finally {
      clearTimeout(release);
      if (!closed) closeSync(handle);
    }
    expect(await savedTheme()).toBe("classic");
  },
  15_000,
);

test.skipIf(process.platform !== "win32")(
  "a settings file that stays held is saved once another program lets go",
  async () => {
    const logged: string[] = [];
    const settings = await openSettings(folder, (message) => logged.push(message));
    await settings.update({ theme: "season" });
    const handle = openSync(settingsPath(), "r");
    try {
      await settings.update({ theme: "classic" });
      expect(logged.join("\n")).toContain("EPERM");
    } finally {
      closeSync(handle);
    }
    await settings.settled();
    expect(await savedTheme()).toBe("classic");
  },
  15_000,
);

test("settings that Windows does not let read are never replaced by the defaults", async () => {
  await mkdir(settingsPath());
  await expect(openSettings(folder)).rejects.toThrow();
  expect(await readdir(folder)).toEqual(["settings.json"]);
}, 15_000);

test("the name of the player does not stay in the result of the setup", () => {
  const steps = [
    { id: "account", state: "done", text: "Deadlock found, playing as Somebody." },
    { id: "log", state: "failed", text: "Steam did not close." },
  ];
  expect(parseSettings({ setupSteps: steps }).setupSteps.map(({ text }) => text)).toEqual(["", "Steam did not close."]);
});

test("the builds start from Oracle or higher, and a lower rank of an older version becomes Oracle", () => {
  expect([0, 11, 71, 81, 91, 111].map((minBadge) => parseSettings({ minBadge }).minBadge)).toEqual([
    81, 81, 81, 81, 91, 111,
  ]);
  const ranks = [0, 7, 8, 9, 10, 11].map((tier) => ({ tier, name: `Rank ${tier}` }));
  const rows = rankRows({ ranks, heroes: [], items: [], abilities: [] });
  expect(rows.map(({ badge }) => badge)).toEqual([81, 91, 101, 111]);
});
