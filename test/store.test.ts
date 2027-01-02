import { closeSync, openSync } from "node:fs";
import type * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LANGUAGES } from "../src/core/text.ts";
import type { Edition } from "../src/core/contract.ts";
import { rankRows, setupSteps } from "../src/main/screen.ts";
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

test("the reason of a failed first step is still there after a restart", () => {
  const steps = [{ id: "account", state: "failed", text: "Choose the one that plays Deadlock." }];
  expect(parseSettings({ setupSteps: steps }).setupSteps).toEqual(steps);
});

test("a step of the setup is open again when the player takes it out in Settings", () => {
  const steps = (["log", "mod", "builds", "startup"] as const).map((id) => ({ id, state: "done" as const, text: "" }));
  const core = { setup: { running: false, steps }, install: "installed" as const, updating: null };
  const stateOf = (chosen: object, edition: Edition = "setup"): string[] =>
    setupSteps(core, parseSettings({ modWanted: true, startWithWindows: true, autoInstall: true, ...chosen }), edition)
      .filter(({ state }) => state === "done")
      .map(({ id }) => id);
  expect(stateOf({})).toEqual(["log", "mod", "builds", "startup"]);
  expect(stateOf({ modWanted: false, startWithWindows: false, autoInstall: false })).toEqual(["log"]);
  expect(stateOf({}, "store")).toEqual(["log", "mod", "builds"]);
});

test("the builds start from Ritualist or higher, and a lower rank of an older version becomes Oracle", () => {
  expect([0, 11, 51, 61, 71, 81, 111].map((minBadge) => parseSettings({ minBadge }).minBadge)).toEqual([
    81, 81, 81, 61, 71, 81, 111,
  ]);
  const ranks = [0, 5, 6, 7, 8, 9, 10, 11].map((tier) => ({ tier, name: `Rank ${tier}` }));
  const rows = rankRows({ ranks, heroes: [], items: [], abilities: [] });
  expect(rows.map(({ badge }) => badge)).toEqual([61, 71, 81, 91, 101, 111]);
});

test("the language comes from Windows, then from the installer, and then from Settings", async () => {
  const installer = join(folder, "language.txt");
  const open = (language: "pl" | "de" = "pl") => openSettings(folder, undefined, { language, installer });
  expect((await open()).value.language).toBe("pl");
  // Versions up to 1.8.0 had a choice that followed Windows.
  await writeFile(settingsPath(), JSON.stringify({ language: "auto", theme: "classic" }));
  expect((await open()).value).toMatchObject({ language: "pl", theme: "classic" });

  await writeFile(installer, "tr");
  const settings = await open();
  expect(settings.value.language).toBe("tr");
  await settings.update({ language: "ko" });
  expect((await open()).value.language).toBe("ko");

  // A later installation asked again. A step of the setup said something in Korean.
  await settings.update({ setupSteps: [{ id: "mod", state: "done", text: "..." }] });
  await writeFile(installer, "ja");
  await utimes(installer, new Date(), new Date(Date.now() + 60_000));
  expect((await open()).value).toMatchObject({ language: "ja", setupSteps: [{ id: "mod", text: "" }] });

  await writeFile(installer, "xx");
  await utimes(installer, new Date(), new Date(Date.now() + 120_000));
  expect((await open("de")).value.language).toBe("ko");
});

test("the installer offers every language of the app, and finds the saved one", async () => {
  const script = await readFile("resources/installer.nsh", "utf8");
  const offered = [...script.matchAll(/^ +"([^"]+)" "([\w-]+)" \\$/gm)].map(([, name, code]) => [code, name]);
  expect(Object.fromEntries(offered)).toEqual(
    Object.fromEntries(Object.entries(LANGUAGES).map(([code, { name }]) => [code, name])),
  );
  for (const code of Object.keys(LANGUAGES)) expect(script).toMatch(new RegExp(`do} "${code}" \\d+\n`));
  await (await openSettings(folder)).update({ language: "pt-BR" });
  expect(await readFile(settingsPath(), "utf8")).toContain('\n "language": "pt-BR",\n'); // As "fromSettings" reads it.
});

test("Street Brawl ratings, next ability and match counters in the shop are on by default", () => {
  expect(parseSettings({})).toMatchObject({
    brokerLabels: true,
    brawlSkills: true,
    shopCounters: true,
    objectiveTimers: false,
    ultTimers: false,
  });
});
