/** Discord Rich Presence over its local pipe: frames of opcode, length and JSON. */

import { randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";
import type { Activity } from "../core/presence.ts";

const HANDSHAKE = 0;
const FRAME = 1;
const CLOSE = 2;
const PING = 3;
const PONG = 4;

const PIPES = 10;
const MAX_FRAME = 64 * 1024;
/** A pipe that takes the connection and says nothing is somebody else's, or a hung Discord. */
const READY_MS = 5_000;
/** How long the clear may take to leave. stop() promises 500 ms. */
const CLOSE_MS = 300;
/** stop() keeps its promise even if Windows is late to report a close. */
const STOP_MS = 400;
const RETRY_MS = 20_000;
/** Discord takes 5 updates in 20 seconds and drops the others. A little more, as they do not all arrive as fast. */
const UPDATES = 5;
const WINDOW_MS = 20_500;

export interface DiscordOptions {
  clientId: string;
  /** "link" opens at a click on the icon. */
  icon: { url: string; text: string; link: string };
  button: { label: string; url: string };
  pid?: number;
  /** Path of pipe n. Tests give their own. */
  pipe?: (n: number) => string;
  retryMs?: number;
  /** How many updates may leave within windowMs. */
  updates?: number;
  windowMs?: number;
  log(message: string): void;
}

export interface DiscordPresence {
  /** What to show, or null for nothing. Cheap to call often. */
  show(activity: Activity | null): void;
  /** Discord is open and listens. */
  isReady(): boolean;
  stop(): Promise<void>;
}

const frame = (opcode: number, payload: Buffer | object): Buffer => {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(opcode, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};

/** Half an emoji at the end is not valid text for every JSON reader. */
const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");

/** Discord refuses the whole activity for one text of the wrong length. */
const fit = (text: string | undefined): string | undefined =>
  text !== undefined && text.length >= 2 ? cut(text, 128) : undefined;

/** Number() throws for some objects, and what comes from the pipe may be anything. */
const codeOf = (from: { code?: unknown } | null | undefined): string =>
  typeof from?.code === "number" ? `code ${from.code}` : "no code";

const isWeb = (url: string): boolean => url.startsWith("https://");

export function createDiscord(options: DiscordOptions): DiscordPresence {
  const { clientId, icon, button, log } = options;
  const { pid = process.pid, retryMs = RETRY_MS, updates = UPDATES, windowMs = WINDOW_MS } = options;
  const pipe = options.pipe ?? ((n: number) => `\\\\?\\pipe\\discord-ipc-${n}`);
  const party = randomUUID();
  const logged = new Set<string>();
  /** Sockets not closed yet, the current one and those still sending their clear. */
  const open = new Set<Socket>();

  let wanted: string | null = null;
  let sent: string | null = null;
  /** When the last updates left. Not Date.now(): a clock set back would hold the next one for as long. */
  let sentAt: number[] = [];
  let socket: Socket | null = null;
  let ready = false;
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;
  let gap: NodeJS.Timeout | undefined;

  const logOnce = (message: string): void => {
    if (logged.has(message)) return;
    logged.add(message);
    log(message);
  };

  const payload = ({ details, state, since, party: size, picture }: Activity): string => {
    const small = isWeb(icon.url)
      ? { image: icon.url, text: fit(icon.text), link: isWeb(icon.link) ? icon.link : undefined }
      : undefined;
    const large = picture && isWeb(picture.url) ? { image: picture.url, text: fit(picture.name) } : undefined;
    const main = large ?? small;
    const second = large ? small : undefined;
    const shownState = fit(state);
    return JSON.stringify({
      details: fit(details),
      state: shownState,
      timestamps: { start: Math.floor(since / 1000) },
      party: size && shownState ? { id: party, size: [size.size, size.max] } : undefined,
      assets: main && {
        large_image: main.image,
        large_text: main.text,
        large_url: main === small ? small?.link : undefined,
        small_image: second?.image,
        small_text: second?.text,
        small_url: second?.link,
      },
      buttons: isWeb(button.url) ? [{ label: cut(button.label, 32), url: button.url }] : undefined,
      instance: false,
    });
  };

  const activityFrame = (json: string | null): Buffer =>
    frame(FRAME, {
      cmd: "SET_ACTIVITY",
      args: { pid, activity: json === null ? null : (JSON.parse(json) as unknown) },
      nonce: randomUUID(),
    });

  const write = (to: Socket, json: string | null, done?: () => void): void => {
    to.write(activityFrame(json), done);
    sentAt = [...sentAt, performance.now()].slice(-updates);
  };

  /** Sends what is wanted at once, if Discord does not have it yet and still takes an update. */
  const flush = (): void => {
    if (!socket || !ready || gap || wanted === null || wanted === sent) return;
    const oldest = sentAt.length < updates ? -Infinity : (sentAt[0] ?? -Infinity);
    const wait = oldest + windowMs - performance.now();
    if (wait > 0) {
      gap = setTimeout(() => {
        gap = undefined;
        flush();
      }, wait).unref();
      return;
    }
    write(socket, wanted);
    sent = wanted;
  };

  const forget = (): void => {
    socket = null;
    ready = false;
    sent = null;
    clearTimeout(gap);
    gap = undefined;
  };

  const retryLater = (): void => {
    retry = setTimeout(() => {
      retry = undefined;
      dial(0);
    }, retryMs).unref();
  };

  /** Ends the current connection for good reasons of Discord's or ours, and tries again later. */
  const drop = (problem: string): void => {
    logOnce(problem);
    const old = socket;
    forget();
    old?.destroy();
    retryLater();
  };

  /** Tells Discord to clear and hangs up. */
  const hangUp = (): void => {
    clearTimeout(retry);
    retry = undefined;
    const old = socket;
    const clear = ready;
    forget();
    if (!old) return;
    if (!clear) return void old.destroy();
    // Not end(): on Windows it waits for Discord to read, and a hung one keeps the process alive.
    write(old, null, () => old.destroy());
    const deadline = setTimeout(() => old.destroy(), CLOSE_MS).unref();
    old.once("close", () => clearTimeout(deadline));
  };

  const receive = (from: Socket, opcode: number, body: Buffer): void => {
    if (opcode === PING) return void from.write(frame(PONG, body));
    let message: { evt?: unknown; code?: unknown; data?: { code?: unknown } | null } | null;
    // Only codes are logged: a text of Discord may quote the activity.
    try {
      message = JSON.parse(body.toString("utf8"));
    } catch {
      return drop("Discord sent a frame that is not JSON");
    }
    if (opcode === CLOSE) {
      return drop(`Discord closed the connection (${codeOf(message)})`);
    }
    if (opcode !== FRAME) return;
    if (message?.evt === "ERROR") {
      if (!ready) return drop("Discord refused the handshake");
      return logOnce(`Discord refused the activity (${codeOf(message.data)})`);
    }
    if (!ready && message?.evt === "READY") {
      ready = true;
      flush();
    }
  };

  const dial = (n: number): void => {
    const current = connect(pipe(n));
    socket = current;
    open.add(current);
    current.unref();
    let data = Buffer.alloc(0);
    const deadline = setTimeout(() => {
      logOnce("Discord did not answer the handshake");
      current.destroy();
    }, READY_MS).unref();

    current.on("connect", () => current.write(frame(HANDSHAKE, { v: 1, client_id: clientId })));
    current.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      while (socket === current && data.length >= 8) {
        const length = data.readUInt32LE(4);
        if (length > MAX_FRAME) return drop("Discord sent a frame that is too large");
        if (data.length < 8 + length) return;
        const opcode = data.readUInt32LE(0);
        const body = data.subarray(8, 8 + length);
        data = data.subarray(8 + length);
        receive(current, opcode, body);
        if (ready) clearTimeout(deadline);
      }
    });
    current.on("error", (error: NodeJS.ErrnoException) => {
      // No pipe means that Discord is not running, and an error after the connection that it left.
      if (error.syscall === "connect" && error.code !== "ENOENT")
        logOnce(`Discord pipe failed (${error.code ?? "unknown"})`);
    });
    // The one place that moves on, so that an error and its close do not count twice.
    current.on("close", () => {
      clearTimeout(deadline);
      open.delete(current);
      if (socket !== current) return;
      const wasReady = ready;
      forget();
      if (!wasReady && n + 1 < PIPES) dial(n + 1);
      else retryLater();
    });
  };

  return {
    show(activity) {
      if (!clientId || stopped) return;
      if (!activity) {
        wanted = null;
        return hangUp();
      }
      wanted = payload(activity);
      if (!socket && !retry) dial(0);
      else flush();
    },
    isReady: () => ready,
    async stop() {
      stopped = true;
      wanted = null;
      hangUp();
      let limit: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.all([...open].map((old) => new Promise<void>((done) => old.once("close", () => done())))),
        new Promise<void>((done) => {
          limit = setTimeout(done, STOP_MS).unref();
        }),
      ]);
      clearTimeout(limit);
    },
  };
}
