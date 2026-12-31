import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "../src/core/presence.ts";
import { createDiscord, type DiscordOptions, type DiscordPresence } from "../src/main/discord.ts";

const GAP = 40;
const RETRY = 40;

interface Message {
  opcode: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  at: number;
}

const encode = (opcode: number, body: object | string): Buffer => {
  const data = Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(opcode, 0);
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data]);
};
const READY = { cmd: "DISPATCH", evt: "READY" };

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

/** A fake Discord on pipes of its own, so that no test ever reaches the real one. */
async function fake({ answer = true, at = 0 } = {}) {
  const name = `\\\\?\\pipe\\hexed-test-${randomUUID()}`;
  const pipe = (n: number): string => `${name}-${n}`;
  const messages: Message[] = [];
  const sockets: Socket[] = [];
  const closed: Socket[] = [];
  // The small mark makes pause() really stop reading, as a hung Discord does.
  const server: Server = createServer({ highWaterMark: 1 }, (socket) => {
    sockets.push(socket);
    let data = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("close", () => closed.push(socket));
    socket.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      while (data.length >= 8 && data.length >= 8 + data.readUInt32LE(4)) {
        const end = 8 + data.readUInt32LE(4);
        const message = {
          opcode: data.readUInt32LE(0),
          body: JSON.parse(data.subarray(8, end).toString()),
          at: performance.now(),
        };
        data = data.subarray(end);
        messages.push(message);
        if (answer && message.opcode === 0) socket.write(encode(1, READY));
      }
    });
  });
  await new Promise<void>((done) => server.listen(pipe(at), done));
  cleanups.push(() => {
    sockets.forEach((socket) => socket.destroy());
    return new Promise((done) => server.close(done));
  });
  const activities = () => messages.filter((m) => m.body.cmd === "SET_ACTIVITY").map((m) => m.body.args.activity);
  return { pipe, messages, sockets, closed, activities };
}

const options: Omit<DiscordOptions, "log"> = {
  clientId: "123",
  icon: { url: "https://example.com/icon.png", text: "Hexed", link: "https://example.com/get" },
  button: { label: "Get Hexed", url: "https://example.com" },
  pid: 7,
  retryMs: RETRY,
  // One update for each gap, so that the tests of the wait need no more than two.
  updates: 1,
  windowMs: GAP,
};

function client(extra: Partial<DiscordOptions>): DiscordPresence & { log: ReturnType<typeof vi.fn> } {
  const log = vi.fn();
  const discord = createDiscord({ ...options, log, ...extra });
  cleanups.push(() => discord.stop());
  return { ...discord, log };
}

const activity: Activity = { details: "In a match", state: "Playing Haze", since: 1_700_000_000_500 };
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const until = (check: () => unknown) => vi.waitFor(check, { interval: 5, timeout: 2000 });

describe("discord presence", () => {
  it("shakes hands and sends the first activity", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    expect(discord.isReady()).toBe(false);
    await until(() => expect(server.messages).toHaveLength(2));
    expect(discord.isReady()).toBe(true);
    expect(server.messages[0]).toMatchObject({ opcode: 0, body: { v: 1, client_id: "123" } });
    expect(server.messages[1]).toMatchObject({ opcode: 1, body: { cmd: "SET_ACTIVITY", args: { pid: 7 } } });
    expect(server.messages[1]?.body.nonce).toEqual(expect.any(String));
    expect(server.activities()[0]).toEqual({
      details: "In a match",
      state: "Playing Haze",
      timestamps: { start: 1_700_000_000 },
      assets: {
        large_image: "https://example.com/icon.png",
        large_text: "Hexed",
        large_url: "https://example.com/get",
      },
      buttons: [{ label: "Get Hexed", url: "https://example.com" }],
      instance: false,
    });
  });

  it("sends nothing before READY", async () => {
    const server = await fake({ answer: false });
    client({ pipe: server.pipe }).show(activity);
    await until(() => expect(server.messages).toHaveLength(1));
    await sleep(GAP * 2);
    expect(server.messages).toHaveLength(1);
  });

  it("goes on to the next pipe", async () => {
    const server = await fake({ at: 3 });
    client({ pipe: server.pipe }).show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
  });

  it("puts the party and both pictures, and cuts what does not fit", async () => {
    const server = await fake();
    const discord = client({
      pipe: server.pipe,
      button: { label: "x".repeat(40), url: "https://example.com" },
    });
    const picture = { url: "https://example.com/haze.png", name: "Haze" };
    discord.show({ ...activity, details: "d".repeat(200), party: { size: 2, max: 6 }, picture });
    await until(() => expect(server.activities()).toHaveLength(1));
    const shown = server.activities()[0];
    expect(shown.details).toHaveLength(128);
    expect(shown.buttons[0].label).toHaveLength(32);
    expect(shown.party).toEqual({ id: expect.any(String), size: [2, 6] });
    expect(shown.assets).toEqual({
      large_image: picture.url,
      large_text: "Haze",
      small_image: options.icon.url,
      small_text: "Hexed",
      small_url: "https://example.com/get",
    });
  });

  it("does not leave half an emoji where it cuts", async () => {
    const server = await fake();
    const button = { label: `${"x".repeat(31)}\u{1F600}`, url: "https://example.com" };
    client({ pipe: server.pipe, button }).show({ ...activity, details: `${"d".repeat(127)}\u{1F600}` });
    await until(() => expect(server.activities()).toHaveLength(1));
    expect(server.activities()[0].details).toBe("d".repeat(127));
    expect(server.activities()[0].buttons[0].label).toBe("x".repeat(31));
  });

  it("leaves out short texts, a party without a state and links that are not https", async () => {
    const server = await fake();
    const discord = client({
      pipe: server.pipe,
      icon: { url: "http://example.com/icon.png", text: "Hexed", link: "https://example.com/get" },
      button: { label: "Get", url: "file:///c:/x" },
    });
    const picture = { url: "http://example.com/haze.png", name: "Haze" };
    discord.show({ details: "a", state: "b", since: 0, party: { size: 1, max: 6 }, picture });
    await until(() => expect(server.activities()).toHaveLength(1));
    expect(server.activities()[0]).toEqual({ timestamps: { start: 0 }, instance: false });
  });

  it("does not send the same content twice", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    discord.show({ ...activity });
    await sleep(GAP * 3);
    expect(server.activities()).toHaveLength(1);
  });

  it("gives the last of two fast changes, after the gap", async () => {
    const server = await fake();
    // Longer than a busy computer takes to deliver the first one: else the second change leaves at once.
    const windowMs = 600;
    const discord = client({ pipe: server.pipe, windowMs });
    // From before the first one is sent: a slow computer may take long to deliver it.
    const start = performance.now();
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    discord.show({ ...activity, state: "second" });
    discord.show({ ...activity, state: "third" });
    expect(server.activities()).toHaveLength(1);
    await until(() => expect(server.activities()).toHaveLength(2));
    await sleep(windowMs + GAP);
    expect(server.activities().map((shown) => shown.state)).toEqual(["Playing Haze", "third"]);
    expect((server.messages.filter((m) => m.opcode === 1).at(-1)?.at ?? 0) - start).toBeGreaterThanOrEqual(windowMs);
  });

  it("sends the changes at once until the limit, and then the last one when the window allows it", async () => {
    const server = await fake();
    const windowMs = 400;
    const discord = client({ pipe: server.pipe, updates: 3, windowMs });
    const states = () => server.activities().map((shown) => shown.state);
    const start = performance.now();
    for (const [i, state] of ["one", "two", "three"].entries()) {
      discord.show({ ...activity, state });
      // Well inside the window: these three do not wait for it.
      await until(() => expect(states()).toHaveLength(i + 1));
    }
    discord.show({ ...activity, state: "four" });
    discord.show({ ...activity, state: "five" });
    await until(() => expect(states()).toHaveLength(4));
    expect(states()).toEqual(["one", "two", "three", "five"]);
    const [first = 0, , third = Infinity, fifth = 0] = server.messages.filter((m) => m.opcode === 1).map((m) => m.at);
    expect(third - first).toBeLessThan(windowMs);
    expect(fifth - start).toBeGreaterThanOrEqual(windowMs);
  });

  it("sends five changes at once and holds the sixth, as Discord asks", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe, updates: undefined, windowMs: undefined });
    for (let i = 1; i <= 5; i++) {
      discord.show({ ...activity, state: `change ${i}` });
      await until(() => expect(server.activities()).toHaveLength(i));
    }
    discord.show({ ...activity, state: "change 6" });
    await sleep(GAP * 3);
    expect(server.activities()).toHaveLength(5);
  });

  it("does not wait longer when the clock of Windows is set back", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    cleanups.push(() => clock.mockRestore());
    discord.show({ ...activity, state: "second" });
    await sleep(GAP * 4);
    expect(server.activities()).toHaveLength(2);
  });

  it("keeps the gap after a clear", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    await sleep(GAP * 1.5);
    const start = performance.now();
    discord.show(null);
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(3));
    expect(server.activities()[1]).toBeNull();
    expect((server.messages.filter((m) => m.opcode === 1).at(-1)?.at ?? 0) - start).toBeGreaterThanOrEqual(GAP);
  });

  it("clears and closes on null, and connects again for the next one", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    discord.show(null);
    await until(() => expect(server.closed).toHaveLength(1));
    expect(server.activities()).toEqual([expect.anything(), null]);
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(3));
  });

  it("gives the activity again to a Discord that comes back", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    server.sockets[0]?.destroy();
    await until(() => expect(server.activities()).toHaveLength(2));
    expect(server.activities()[1]).toEqual(server.activities()[0]);
    expect(discord.log).not.toHaveBeenCalled();
  });

  it("stays silent when it writes to a Discord that has just closed", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe, windowMs: 0 });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    server.sockets[0]?.destroy();
    discord.show({ ...activity, state: "second" });
    await until(() => expect(server.activities().at(-1).state).toBe("second"));
    expect(discord.log).not.toHaveBeenCalled();
  });

  it("logs a pipe that it may not open, once", async () => {
    const pipe = vi.fn(() => process.cwd());
    const discord = client({ pipe });
    discord.show(activity);
    await until(() => expect(pipe.mock.calls.length).toBeGreaterThan(10));
    expect(discord.log.mock.calls).toEqual([["Discord pipe failed (EPERM)"]]);
  });

  it("answers a ping with the same payload", async () => {
    const server = await fake();
    client({ pipe: server.pipe }).show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    server.sockets[0]?.write(encode(3, { beat: 1 }));
    await until(() => expect(server.messages.at(-1)).toMatchObject({ opcode: 4, body: { beat: 1 } }));
  });

  it("reads frames split in pieces and joined in one", async () => {
    const server = await fake({ answer: false });
    client({ pipe: server.pipe }).show(activity);
    await until(() => expect(server.messages).toHaveLength(1));
    const all = Buffer.concat([encode(1, READY), encode(3, { beat: 1 }), encode(3, { beat: 2 })]);
    server.sockets[0]?.write(all.subarray(0, 3));
    await sleep(10);
    server.sockets[0]?.write(all.subarray(3, 20));
    await sleep(10);
    server.sockets[0]?.write(all.subarray(20));
    await until(() => expect(server.messages.filter((m) => m.opcode === 4)).toHaveLength(2));
    expect(server.activities()).toHaveLength(1);
  });

  it.each([
    ["a frame that is too large", Buffer.from([1, 0, 0, 0, 1, 0, 1, 0])],
    ["a frame that is not JSON", encode(1, "{oops")],
    ["a close", encode(2, { code: 4000, message: "bye" })],
    ["a close with a strange code", encode(2, { code: { toString: 1 } })],
  ])("hangs up on %s and tries again", async (_, bytes) => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    server.sockets[0]?.write(bytes);
    await until(() => expect(server.activities()).toHaveLength(2));
    expect(server.closed).toContain(server.sockets[0]);
  });

  it("keeps the connection when Discord refuses an activity, and does not log what it says", async () => {
    const server = await fake();
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    await until(() => expect(server.activities()).toHaveLength(1));
    for (const code of [4000, 4000, { toString: 1 }]) {
      server.sockets[0]?.write(encode(1, { evt: "ERROR", data: { code, message: "Playing Haze" } }));
    }
    await until(() => expect(discord.log).toHaveBeenCalledTimes(2));
    expect(discord.log.mock.calls).toEqual([
      ["Discord refused the activity (code 4000)"],
      ["Discord refused the activity (no code)"],
    ]);
    await sleep(RETRY * 2);
    expect(server.sockets).toHaveLength(1);
    expect(server.closed).toHaveLength(0);
  });

  it("tries again after a refused handshake and logs it once", async () => {
    const server = await fake({ answer: false });
    const discord = client({ pipe: server.pipe });
    discord.show(activity);
    for (const n of [0, 1]) {
      await until(() => expect(server.sockets).toHaveLength(n + 1));
      server.sockets[n]?.write(encode(1, { evt: "ERROR", data: { message: "no" } }));
    }
    await until(() => expect(server.sockets).toHaveLength(3));
    expect(discord.log.mock.calls).toEqual([["Discord refused the handshake"]]);
  });

  it("is silent without Discord and finds it later", async () => {
    let up = false;
    const server = await fake();
    const asked = vi.fn((n: number) => (up ? server.pipe(n) : `${server.pipe(n)}-none`));
    const discord = client({ pipe: asked });
    discord.show(activity);
    await until(() => expect(asked.mock.calls.length).toBeGreaterThan(10));
    up = true;
    await until(() => expect(server.activities()).toHaveLength(1));
    expect(discord.log).not.toHaveBeenCalled();
  });

  it("does not search again before its time, and never after null", async () => {
    const pipe = vi.fn((n: number) => `\\\\?\\pipe\\hexed-test-none-${n}`);
    const discord = client({ pipe, retryMs: 800 });
    discord.show(activity);
    await until(() => expect(pipe).toHaveBeenCalledTimes(10));
    await sleep(50);
    discord.show({ ...activity, state: "second" });
    await sleep(50);
    expect(pipe).toHaveBeenCalledTimes(10);
    discord.show(null);
    await sleep(900);
    expect(pipe).toHaveBeenCalledTimes(10);
  });

  it("does nothing without a client ID", async () => {
    const pipe = vi.fn(() => "");
    const discord = client({ clientId: "", pipe });
    discord.show(activity);
    await discord.stop();
    expect(pipe).not.toHaveBeenCalled();
  });

  it("leaves a pipe that never answers after 5 seconds", async () => {
    const server = await fake({ answer: false });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    cleanups.push(() => vi.useRealTimers());
    const pipe = vi.fn(server.pipe);
    const discord = client({ pipe });
    discord.show(activity);
    await vi.waitFor(() => expect(server.messages).toHaveLength(1));
    // vi.waitFor moves the fake clock by itself, but only by a little.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(pipe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => expect(pipe.mock.calls.length).toBeGreaterThan(1));
    expect(discord.log).toHaveBeenCalledWith("Discord did not answer the handshake");
  });

  it("stays connected after 5 seconds, and leaves no timer behind", async () => {
    const server = await fake();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    cleanups.push(() => vi.useRealTimers());
    const discord = client({ pipe: server.pipe, windowMs: 60_000 });
    discord.show(activity);
    await vi.waitFor(() => expect(server.activities()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(6_000);
    discord.show({ ...activity, state: "second" });
    expect(vi.getTimerCount()).toBe(1);
    await discord.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(server.sockets).toHaveLength(1);
    expect(discord.log).not.toHaveBeenCalled();
  });

  it("does not keep the process alive, connected or waiting", async () => {
    const server = await fake();
    // One client with an update that waits for its gap, and one that waits to search again.
    const script = `
      import { createDiscord } from "./src/main/discord.ts";
      const { name, options, activity } = JSON.parse(process.env.HEXED_TEST);
      const make = (pipe) => createDiscord({ ...options, retryMs: 60_000, windowMs: 60_000, log() {}, pipe });
      make((n) => name + "none-" + n).show(activity);
      const discord = make((n) => name + n);
      discord.show(activity);
      setTimeout(() => discord.show({ ...activity, state: "second" }), 300);`;
    const HEXED_TEST = JSON.stringify({ name: server.pipe(0).slice(0, -1), options, activity });
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      env: { ...process.env, HEXED_TEST },
      stdio: "ignore",
    });
    cleanups.push(() => child.kill());
    const code = await new Promise((done) => child.once("exit", done));
    expect(code).toBe(0);
    expect(server.activities()).toHaveLength(1);
  }, 15_000);

  it.each([
    ["never answers", false],
    ["stops reading", true],
  ])("stops within 500 ms when Discord %s, and nothing runs after", async (_, answer) => {
    const server = await fake({ answer });
    const pipe = vi.fn(server.pipe);
    const discord = client({ pipe });
    discord.show(activity);
    await until(() => expect(server.messages).toHaveLength(answer ? 2 : 1));
    server.sockets[0]?.pause();
    // The read that was under way takes this one: what follows stays in the pipe.
    discord.show({ ...activity, state: "second" });
    await sleep(GAP * 2);
    const started = Date.now();
    await discord.stop();
    expect(Date.now() - started).toBeLessThan(500);
    // A shutdown of the pipe that waits for Discord would keep the process alive.
    expect(process.getActiveResourcesInfo()).not.toContain("SimpleShutdownWrap");
    discord.show(activity);
    await sleep(RETRY * 3);
    expect(pipe).toHaveBeenCalledTimes(1);
    await discord.stop();
  });
});
