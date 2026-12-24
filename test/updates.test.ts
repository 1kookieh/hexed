import { createHash, generateKeyPairSync, type KeyObject } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeProof, readProof, isNewer } from "../src/main/updateProof.ts";

const fake = vi.hoisted(() => ({
  folder: "",
  openExternal: vi.fn(),
  updater: null as unknown as EventEmitter & Record<string, unknown>,
}));
vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    getVersion: () => "1.6.0",
    getName: () => "Hexed",
    getPath: () => join(fake.folder, "Hexed.exe"),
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
const { createUpdates } = await import("../src/main/updates.ts");

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { key: privateKey, open: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
};
const [owner, spare, stranger] = [pair(), pair(), pair()];
const keys = [owner.open, spare.open];
const INSTALLER = Buffer.from("the installer of the owner");
const sha = (data: Buffer): string => createHash("sha512").update(data).digest("base64");
const proofOf = (version = "1.7.0", key: KeyObject = owner.key, data = INSTALLER): Buffer =>
  Buffer.from(makeProof(key, version, [{ name: `Hexed-${version}-setup.exe`, size: data.length, sha512: sha(data) }]));

/** A release as GitHub shows it, and the updater of the installed app looking at it. */
function open(release: { version?: string; proof?: Buffer | Error; served?: Buffer; keys?: readonly string[] }) {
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
  const updates = createUpdates({
    isOn: () => true,
    release: () => Promise.resolve(),
    onChange: () => undefined,
    log: () => undefined,
    keys: release.keys ?? keys,
    proof: () => (proof instanceof Error ? Promise.reject(proof) : Promise.resolve(proof)),
  });
  return { updates, updater, file };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
  fake.openExternal.mockReset();
  fake.folder = mkdtempSync(join(tmpdir(), "hexed-update-"));
  writeFileSync(join(fake.folder, "Uninstall Hexed.exe"), "");
});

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
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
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
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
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
