import { createHash, generateKeyPairSync, type KeyObject } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeProof } from "../src/main/proofText.ts";
import { readProof, isNewer } from "../src/main/updateProof.ts";

const fake = vi.hoisted(() => ({
  folder: "",
  openExternal: vi.fn(),
  quit: vi.fn(),
  relaunch: vi.fn(),
  updater: null as unknown as EventEmitter & Record<string, unknown>,
}));
vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    getVersion: () => "1.6.0",
    getName: () => "Hexed",
    getPath: () => join(fake.folder, "Hexed.exe"),
    quit: fake.quit,
    relaunch: fake.relaunch,
  },
  shell: { openExternal: fake.openExternal },
}));
vi.mock("electron-updater", () => ({
  default: {
    get autoUpdater() {
      return fake.updater;
    },
  },
}));
const { createUpdates, forgetInstallers } = await import("../src/main/updates.ts");
const { packageData } = await import("../src/main/edition.ts");

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { key: privateKey, open: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
};
const [owner, spare, stranger] = [pair(), pair(), pair()];
const keys = [owner.open, spare.open];
const INSTALLER = Buffer.from("the installer of the owner");
const sha = (data: Buffer): string => createHash("sha512").update(data).digest("base64");
const proofOf = (version = "1.7.0", key: KeyObject = owner.key, data = INSTALLER): Buffer =>
  Buffer.from(writeProof(key, version, [{ name: `Hexed-${version}-setup.exe`, size: data.length, sha512: sha(data) }]));

/** A release as GitHub shows it, and the updater of the installed app looking at it. */
function open(release: {
  version?: string;
  proof?: Buffer | Error;
  served?: Buffer;
  keys?: readonly string[];
  isOn?: () => boolean;
  isFree?: () => boolean;
  canClaim?: () => boolean;
  newest?: () => Promise<string | null>;
}) {
  const { version = "1.7.0", proof = proofOf(version), served = INSTALLER } = release;
  const file = join(fake.folder, `Hexed-${version}-setup.exe`);
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(() =>
      Promise.resolve({
        isUpdateAvailable: true,
        updateInfo: { version, files: [{ url: `Hexed-${version}-setup.exe`, sha512: sha(served) }] },
      }),
    ),
    downloadUpdate: vi.fn(() => {
      writeFileSync(file, served);
      return Promise.resolve([file]);
    }),
    quitAndInstall: vi.fn(),
  });
  fake.updater = updater as never;
  const tried = new Set<string>();
  const updates = createUpdates({
    isOn: release.isOn ?? (() => true),
    isFree: release.isFree ?? (() => true),
    canClaim: (next) => Promise.resolve((release.canClaim?.() ?? true) && !tried.has(next)),
    claim: (next) => Promise.resolve(!tried.has(next) && Boolean(tried.add(next))),
    release: () => Promise.resolve(),
    onChange: () => undefined,
    log: () => undefined,
    keys: release.keys ?? keys,
    proof: () => (proof instanceof Error ? Promise.reject(proof) : Promise.resolve(proof)),
    newest: release.newest ?? (() => Promise.resolve(null)),
  });
  // The app stops its work first, and "finish" is the last step.
  fake.quit.mockReset().mockImplementation(() => void updates.finish());
  fake.relaunch.mockReset();
  return { updates, updater, file };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
  fake.openExternal.mockReset();
  fake.folder = mkdtempSync(join(tmpdir(), "hexed-update-"));
  writeFileSync(join(fake.folder, "Uninstall Hexed.exe"), "");
});

afterEach(() => rmSync(fake.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }));

const settled = (updates: ReturnType<typeof createUpdates>) =>
  vi.waitFor(() => expect(updates.view.status).not.toBe("downloading"), { interval: 1 });

describe("the installed app", () => {
  it.each([
    ["the key in use", owner.key],
    ["the spare key", spare.key],
  ])("takes a release signed with %s", async (_name, key) => {
    const { updates, updater } = open({ proof: proofOf("1.7.0", key) });
    await updates.check();
    await settled(updates);
    expect(updates.view).toMatchObject({ status: "ready", next: "1.7.0" });
    await updates.apply();
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true), { interval: 1 });
    expect(fake.relaunch).not.toHaveBeenCalled();
  });

  const changed = proofOf();
  changed.writeUInt8(changed.readUInt8(200) ^ 1, 200);
  it.each<[string, Parameters<typeof open>[0]]>([
    ["no signature", { proof: new Error("The signature answered 404") }],
    ["the signature of a stranger", { proof: proofOf("1.7.0", stranger.key) }],
    ["a changed list of files", { proof: changed }],
    ["the signature of another version", { proof: proofOf("1.7.1") }],
    ["another installer", { served: Buffer.from("something else") }],
    ["an empty signature", { proof: Buffer.alloc(0) }],
  ])("refuses a release with %s before it downloads", async (_name, release) => {
    const { updates, updater } = open(release);
    await updates.check();
    expect(updates.view.status).toBe("refused");
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    await updates.finish();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it.each(["1.5.0", "1.6.0", "1.7.0-beta.1", "../1.7.0"])("never goes to version %s", async (version) => {
    const { updates, updater } = open({ version, proof: proofOf() });
    await updates.check();
    expect(updates.view.status).toBe("none");
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("does not run a file that changed on the disk after the download", async () => {
    const { updates, updater, file } = open({});
    await updates.check();
    await settled(updates);
    writeFileSync(file, "something else");
    await updates.apply();
    await updates.finish();
    expect(updates.view.status).toBe("refused");
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  /** Long enough for some tries, and for the reads of the disk in each one. */
  const later = async () => {
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      await new Promise((done) => setImmediate(done));
    }
  };

  it("installs by itself once Deadlock is closed, and tries a version only once", async () => {
    let isFree = false;
    const { updates, updater } = open({ isFree: () => isFree });
    await updates.check();
    await settled(updates);
    await later();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    isFree = true;
    await later();
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true), { interval: 1 });

    // The installer failed and the app is still here: the next round downloads, and leaves the rest to the player.
    await updates.check();
    await settled(updates);
    await later();
    expect(updates.view.status).toBe("ready");
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it("finds a version that comes out while the app is open within minutes, and checks it once", async () => {
    let version: string | null = null;
    let isOn = true;
    const newest = vi.fn(() => (version ? Promise.resolve(version) : Promise.reject(new Error("offline"))));
    const { updates, updater } = open({ newest, isOn: () => isOn, isFree: () => false });
    updater.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false } as never);
    await updates.check();
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    const twoMinutes = async () => {
      await vi.advanceTimersByTimeAsync(120_000);
      await new Promise((done) => setImmediate(done));
    };
    await twoMinutes();
    version = "1.6.0"; // The one that runs.
    await twoMinutes();
    version = "1.7.0";
    isOn = false; // As in a match.
    await twoMinutes();
    expect(newest).toHaveBeenCalledTimes(2);
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    isOn = true;
    await twoMinutes();
    await settled(updates);
    expect(updates.view).toMatchObject({ status: "ready", next: "1.7.0" });
    await twoMinutes();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it("waits half an hour before it tries a download that failed again", async () => {
    const { updates, updater } = open({ newest: () => Promise.resolve("1.7.0"), isFree: () => false });
    updater.downloadUpdate.mockRejectedValue(new Error("ECONNRESET"));
    const looks = async (count: number) => {
      for (let i = 0; i < count; i++) {
        await vi.advanceTimersByTimeAsync(120_000);
        await new Promise((done) => setImmediate(done));
      }
    };
    await looks(14);
    // The one of the start, and the one of the first look.
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(2);
    expect(updates.view.status).toBe("none");
    await looks(4);
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(3);
  });

  it("does not ask again every two minutes about a version that it refused", async () => {
    const { updates, updater } = open({ proof: Buffer.alloc(0), newest: () => Promise.resolve("1.7.0") });
    await updates.check();
    expect(updates.view.status).toBe("refused");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
  });

  it("installs while the app opens, and lets the player in when the version was already tried", async () => {
    const { updates, updater } = open({});
    const seen: number[] = [];
    updater.downloadUpdate.mockImplementationOnce(() => {
      updater.emit("download-progress", { percent: 41.6 });
      seen.push(updates.view.percent);
      const file = join(fake.folder, "Hexed-1.7.0-setup.exe");
      writeFileSync(file, INSTALLER);
      return Promise.resolve([file]);
    });
    expect(await updates.start()).toBe(true);
    expect(seen).toEqual([42]);
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true), { interval: 1 });
    // The installer failed, and the app opens again.
    await expect(open({ canClaim: () => false }).updates.start()).resolves.toBe(false);
  });

  it("lets the player in when Deadlock opens during the download", async () => {
    let isClosed = true;
    const { updates, updater } = open({ canClaim: () => isClosed });
    updater.downloadUpdate.mockImplementation(() => new Promise(() => undefined));
    const start = updates.start();
    await vi.waitFor(() => expect(updates.view.status).toBe("downloading"), { interval: 1 });
    isClosed = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(await start).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("does not hold the player when GitHub does not answer, or when updates are off", async () => {
    const { updates, updater } = open({});
    updater.checkForUpdates.mockImplementation(() => new Promise(() => undefined));
    const start = updates.start();
    expect(updates.view.isChecking).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await start).toBe(false);
    const off = open({ isOn: () => false });
    expect(await off.updates.start()).toBe(false);
    expect(off.updater.checkForUpdates).not.toHaveBeenCalled();
  });

  it("starts the installer only after the app stopped, and opens again when it does not start", async () => {
    const { updates, updater } = open({});
    await updates.check();
    await settled(updates);
    fake.quit.mockImplementation(() => undefined);
    await updates.apply();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updater.quitAndInstall.mockImplementation(() => updater.emit("error", new Error("EACCES")));
    await updates.finish();
    expect(fake.relaunch).toHaveBeenCalledOnce();
  });

  it("only installs on the way out when nobody asked the app to come back", async () => {
    const { updates, updater } = open({});
    await updates.check();
    await settled(updates);
    await updates.finish();
    expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, false);
    expect(fake.relaunch).not.toHaveBeenCalled();
  });

  it("installs nothing by itself when the player turned it off, or a file that changed", async () => {
    let isOn = false;
    const { updates, updater, file } = open({ isOn: () => isOn });
    await updates.check();
    await settled(updates);
    await later();
    expect(updates.view.status).toBe("ready");
    writeFileSync(file, "something else");
    isOn = true;
    await later();
    await vi.waitFor(() => expect(updates.view.status).toBe("refused"), { interval: 1 });
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("leaves nothing to the updater, which knows no signature", () => {
    const { updater } = open({});
    expect(updater).toMatchObject({
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowDowngrade: false,
      disableWebInstaller: true,
    });
  });

  it("runs the installer for a copy that came without it, and only after a click", async () => {
    rmSync(join(fake.folder, "Uninstall Hexed.exe"));
    const { updates, updater } = open({});
    await updates.check();
    expect(updates.view).toMatchObject({ status: "available", next: "1.7.0", automatic: false });
    await updates.finish();
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    await updates.apply();
    await settled(updates);
    expect(updates.view.status).toBe("ready");
    await updates.apply();
    await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true), { interval: 1 });
    expect(fake.openExternal).not.toHaveBeenCalled();
  });

  it("refuses an unsigned release in a copy that came without the installer", async () => {
    rmSync(join(fake.folder, "Uninstall Hexed.exe"));
    const { updates, updater } = open({ proof: proofOf("1.7.0", stranger.key) });
    await updates.check();
    expect(updates.view.status).toBe("refused");
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("only opens the page of the release while there is no key", async () => {
    const { updates, updater } = open({ keys: [] });
    await updates.check();
    expect(updates.view).toMatchObject({ status: "available", automatic: false });
    await updates.apply();
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(fake.openExternal).toHaveBeenCalledOnce();
  });
});

it("reads versions as numbers", () => {
  expect(isNewer("1.10.0", "1.9.9")).toBe(true);
  expect(isNewer("1.9.9", "1.10.0")).toBe(false);
  expect(isNewer("1.6.0", "1.6.0")).toBe(false);
});

it("reads nothing before the signature", () => {
  const body = Buffer.from(`${Buffer.alloc(64).toString("base64")}\nnot json`);
  expect(() => readProof(body, keys)).toThrow("not signed");
});

it("leaves a copy of the Microsoft Store to the Store", async () => {
  Object.assign(process, { windowsStore: true });
  try {
    const { updates, updater } = open({ newest: () => Promise.resolve("1.7.0") });
    expect(updates.view).toMatchObject({ reachable: false, automatic: false });
    expect(await updates.start()).toBe(false);
    await updates.check();
    await vi.advanceTimersByTimeAsync(7 * 3_600_000);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(updates.view.status).toBe("none");
  } finally {
    Reflect.deleteProperty(process, "windowsStore");
  }
});

it("finds the folder that Windows keeps for a package", () => {
  const program = "C:\\Program Files\\WindowsApps\\1kookieh.Hexed_2.0.3.0_x64__abc123\\app\\Hexed.exe";
  expect(packageData(program, "C:\\AppData\\Local")).toBe(
    "C:\\AppData\\Local\\Packages\\1kookieh.Hexed_abc123\\LocalCache\\Roaming",
  );
  expect(() => packageData("C:\\Hexed\\Hexed.exe", "C:\\AppData\\Local")).toThrow("Microsoft Store");
});

it("deletes the installers of this version and of older ones, and nothing else", async () => {
  const folder = mkdtempSync(join(tmpdir(), "hexed-pending-"));
  const kept = ["Hexed-1.10.0-setup.exe", "current.blockmap", "temp-Hexed-1.5.0-setup.exe", "update-info.json"];
  for (const name of [...kept, "Hexed-1.6.0-setup.exe", "Hexed-1.5.9-setup.exe"])
    writeFileSync(join(folder, name), "x");
  await forgetInstallers(folder, "1.6.0");
  expect(readdirSync(folder).toSorted()).toEqual(kept);
  rmSync(folder, { recursive: true });
  await expect(forgetInstallers(folder, "1.6.0")).resolves.toBeUndefined();
});
