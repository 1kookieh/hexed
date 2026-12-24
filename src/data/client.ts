import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { type Budget, isFree, openBudget } from "./budget.ts";

export const BASE_URL = "https://api.deadlock-api.com";
export const USER_AGENT = "Hexed/0.1";
/** The API refuses more than 16 at once. */
const MAX_PARALLEL = 8;
const MAX_TRIES = 4;
const MAX_WAIT_S = 90;
const TIMEOUT_MS = 60_000;
/** Below this part of what the API still allows, every client of this computer waits. */
const LOW_LIMIT = 0.1;
/** Raise it when a schema changes shape: older cache entries are then ignored. */
const SCHEMA_VERSION = 4;
/** Answers that a client without a folder keeps. The oldest goes first. */
const MAX_IN_MEMORY = 100;

export type Params = Record<string, string | number | boolean | undefined>;
export type ApiErrorKind = "offline" | "http" | "schema" | "limit";

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    readonly endpoint: string,
    message: string,
    readonly status?: number,
  ) {
    // The message goes to the log, and the ID of a player does not.
    super(message.replace(/\/players\/\d+/g, "/players/ID"));
    this.name = "ApiError";
  }
}

export interface Fetched<T> {
  data: T;
  /** Time of the response, in ms. */
  at: number;
  /** Expired: the refresh failed, or it is running in the background. */
  stale: boolean;
  /** Parameters of this answer: a cached one can have an older period start. */
  sent: Params;
}

export interface Request<T> {
  path: string;
  params?: Params;
  /** Parameters that are sent but stay out of the cache key: "variant" must tell the requests apart. */
  unkeyed?: Params;
  schema: z.ZodType<T>;
  ttlMs: number;
  /** Period label. It is part of the cache key instead of the timestamps, which change every day. */
  variant?: string;
  /** Waits for the refresh instead of returning expired data. */
  fresh?: boolean;
}

export interface ClientOptions {
  /** Null keeps the answers in memory only: what the player looks up about other people leaves no file. */
  cacheDir: string | null;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  apiKey?: () => string | undefined;
  /** Shared by every client of this computer. */
  budget?: Budget;
  /** Part of the API limits that this client may use, from 0 to 1. The daily run leaves the rest for a match. */
  share?: number;
  /** Failure that did not reach the caller, because the cache had an answer. */
  onError?: (error: ApiError) => void;
  onRefresh?: (path: string) => void;
}

export interface Client {
  get<T>(request: Request<T>): Promise<Fetched<T>>;
}

/** Cache file. The data goes through the schema of the request again when it is read. */
const entrySchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  at: z.number(),
  sent: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  data: z.unknown(),
});
type Entry = z.infer<typeof entrySchema>;

function defined(params: Params): Entry["sent"] {
  return Object.fromEntries(
    Object.entries(params).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  );
}

/** Calls with the same shape cost about the same: the names of the parameters, and what the answer is split by. */
const shapeOf = (path: string, params: Params): string =>
  [path, ...Object.keys(defined(params)).sort(), String(params.bucket ?? "")].join(" ");

export function createClient(options: ClientOptions): Client {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const inFlight = new Map<string, Promise<Fetched<unknown>>>();
  const waiting: (() => void)[] = [];
  const memory = new Map<string, Entry>();
  let running = 0;
  const budget = options.budget ?? openBudget(null, now);
  const share = options.share ?? 1;

  /** Megabytes that the answer read, which is what the limits count. Undefined when the API did not say. */
  function costOf(headers: Headers): number | undefined {
    // A shared cache repeats the headers of whoever asked first, and costs nothing.
    if (headers.get("cf-cache-status") === "HIT") return 0;
    const bytes = headers.get("x-ch-read-compressed-bytes");
    return bytes === null ? undefined : Number(bytes) / 1e6 || 0;
  }

  /** Other programs on this network spend from the same limits, and only this header shows it. */
  function readLimit(headers: Headers): void {
    if (headers.get("cf-cache-status") === "HIT") return;
    const [limit, remaining, reset] = ["limit", "remaining", "reset"].map((name) =>
      Number(headers.get(`ratelimit-${name}`) ?? NaN),
    );
    if (!limit || remaining === undefined || !reset) return;
    if (remaining < limit * LOW_LIMIT) budget.block(now() + reset * 1000);
  }

  /** Waits for room in the limits. A long wait is an error instead, so that the caller can come back later. */
  async function book(path: string, params: Params): Promise<{ settle(cost?: number): void }> {
    if (isFree(path)) return { settle: () => undefined };
    const shape = shapeOf(path, params);
    for (;;) {
      const booked = budget.reserve(shape, share);
      if ("settle" in booked) return booked;
      if (booked.waitMs > MAX_WAIT_S * 1000) {
        const time = new Date(now() + booked.waitMs).toISOString();
        throw new ApiError("limit", path, `${path}: waiting for the limit of the API until ${time}`);
      }
      await sleep(booked.waitMs);
    }
  }

  async function enqueue<T>(job: () => Promise<T>): Promise<T> {
    if (running >= MAX_PARALLEL) await new Promise<void>((go) => waiting.push(go));
    else running++;
    try {
      return await job();
    } finally {
      // Hand the slot over; release it only when nobody waits.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }

  async function request(path: string, params: Params): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      const booked = await book(path, params);
      const url = new URL(path, BASE_URL);
      for (const [name, value] of Object.entries(params)) {
        if (value !== undefined) url.searchParams.set(name, String(value));
      }
      const key = options.apiKey?.();
      let response: Response | undefined;
      let text: string;
      try {
        response = await doFetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(key ? { "X-API-KEY": key } : {}) },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        text = await response.text();
        // A refused call read nothing. A 504 did, and only its estimate says how much.
        booked.settle(costOf(response.headers) ?? (response.status === 429 ? 0 : undefined));
        readLimit(response.headers);
      } catch (cause) {
        const isTimeout = (cause as Error).name === "TimeoutError";
        // A call that timed out was still paid for, and so was a body that broke off. Without a network, it never reached the API.
        booked.settle(response ? costOf(response.headers) : isTimeout ? undefined : 0);
        // The same as a 504: it will run out of time again.
        if (isTimeout) throw new ApiError("http", path, `${path} took too long`, 504);
        if (attempt < 2) {
          await sleep(1000);
          continue;
        }
        // The name is only "TypeError". The code says if it was the name lookup, the connection or the certificate.
        const { name, cause: reason } = cause as Error & { cause?: { code?: string } };
        throw new ApiError("offline", path, `No response from ${path}: ${reason?.code ?? name}`);
      }
      if (response.ok) {
        try {
          return JSON.parse(text) as unknown;
        } catch {
          throw new ApiError("schema", path, `${path} did not return JSON`);
        }
      }
      const { status } = response;
      // A query that runs out of time will do it again: its caller asks for a shorter period.
      if ((status === 429 || (status >= 500 && status !== 504)) && attempt < MAX_TRIES) {
        const after = Number(response.headers.get("retry-after"));
        const seconds = Number.isFinite(after) && after > 0 ? after : 2 ** attempt;
        if (seconds <= MAX_WAIT_S) {
          await sleep(seconds * 1000);
          continue;
        }
        // The limit of a free path is its own, and does not stop the statistics.
        if (status === 429 && !isFree(path)) budget.block(now() + seconds * 1000);
      }
      throw new ApiError(status === 429 ? "limit" : "http", path, `${path} answered ${status}`, status);
    }
  }

  async function readEntry<T>(req: Request<T>, file: string): Promise<Fetched<T> | null> {
    try {
      const kept = options.cacheDir ? (JSON.parse(await readFile(file, "utf8")) as unknown) : memory.get(file);
      const { at, sent, data } = entrySchema.parse(kept);
      return { data: req.schema.parse(data), at, sent, stale: false };
    } catch {
      return null; // Missing or corrupt: fetch again.
    }
  }

  async function writeEntry(file: string, entry: Entry): Promise<void> {
    if (!options.cacheDir) {
      memory.delete(file);
      memory.set(file, entry);
      const [oldest] = memory.keys();
      if (memory.size > MAX_IN_MEMORY && oldest) memory.delete(oldest);
      return;
    }
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await mkdir(options.cacheDir, { recursive: true });
      await writeFile(temp, JSON.stringify(entry));
      await rename(temp, file);
    } catch {
      // The cache is optional: without a disk, go on without it.
      await rm(temp, { force: true }).catch(() => undefined);
    }
  }

  function cacheFile(path: string, params: Params, variant: string): string {
    const stable = Object.entries(params)
      .filter(([name, value]) => value !== undefined && !name.endsWith("_unix_timestamp"))
      .sort(([a], [b]) => (a < b ? -1 : 1));
    const hash = createHash("sha1")
      .update(JSON.stringify([path, stable, variant]))
      .digest("hex")
      .slice(0, 16);
    const label = path.split("/").slice(-2).join("-").replace(/\W+/g, "-");
    return join(options.cacheDir ?? "", `${label}-${hash}.json`);
  }

  function refresh<T>(req: Request<T>, file: string): Promise<Fetched<T>> {
    const existing = inFlight.get(file);
    if (existing) return existing as Promise<Fetched<T>>;
    const job = enqueue(async () => {
      const parsed = req.schema.safeParse(await request(req.path, { ...req.params, ...req.unkeyed }));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".") || "(root)";
        throw new ApiError("schema", req.path, `${req.path}: unexpected field ${field} (${issue?.message ?? "?"})`);
      }
      const at = now();
      await writeEntry(file, {
        schema: SCHEMA_VERSION,
        at,
        sent: defined(req.params ?? {}),
        data: parsed.data,
      });
      return { data: parsed.data, at, stale: false, sent: req.params ?? {} };
    }).finally(() => inFlight.delete(file));
    inFlight.set(file, job);
    return job;
  }

  return {
    async get<T>(req: Request<T>): Promise<Fetched<T>> {
      const file = cacheFile(req.path, req.params ?? {}, req.variant ?? "");
      const cached = await readEntry(req, file);
      if (!cached) return refresh(req, file);
      if (now() - cached.at < req.ttlMs) return cached;

      const update = refresh(req, file);
      const failed = (error: unknown): Fetched<T> => {
        if (!(error instanceof ApiError)) throw error;
        options.onError?.(error);
        // Statistics of two days side by side give wrong ratios: whoever asks for new ones keeps the old result instead.
        if (req.fresh && !isFree(req.path)) throw error;
        return { ...cached, stale: true };
      };
      if (req.fresh) return update.catch(failed);
      void update.then(() => options.onRefresh?.(req.path), failed);
      return { ...cached, stale: true };
    },
  };
}
