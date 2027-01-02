import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { readBody } from "../src/data/body.ts";
import { openBudget } from "../src/data/budget.ts";
import { cleanCache } from "../src/data/cleanup.ts";
import { createApi } from "../src/data/api.ts";
import { lastDays } from "../src/data/periods.ts";
import { loadRecord } from "../src/data/player.ts";
import { ApiError, createClient, type Client, type ClientOptions } from "../src/data/client.ts";
import { liveRoster } from "../src/data/live.ts";
import { speak } from "../src/core/text.ts";

const NOW = 1_800_000_000_000;
const request = { path: "/v1/thing", schema: z.array(z.object({ id: z.number() })), ttlMs: 1000 };

let cacheDir: string;
let clock: number;
let urls: URL[];
let waits: number[];

beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), "hexed-"));
  clock = NOW;
  urls = [];
  waits = [];
});
afterEach(() => rm(cacheDir, { recursive: true, force: true }));

/** Client whose server answers with the given responses, in order; the last one repeats. */
function client(answers: (() => Response)[], extra: Partial<ClientOptions> = {}): Client {
  return createClient({
    cacheDir,
    now: () => clock,
    sleep: async (ms) => void waits.push(ms),
    fetch: async (url) => {
      const answer = answers[Math.min(urls.length, answers.length - 1)];
      urls.push(new URL(String(url)));
      return answer?.() ?? new Response("", { status: 500 });
    },
    ...extra,
  });
}
const ok = (data: unknown) => () => Response.json(data);
const status =
  (code: number, headers: Record<string, string> = {}) =>
  () =>
    new Response("x", { status: code, headers });
const offline = () => {
  throw new TypeError("fetch failed");
};

test("the API key is never sent to another host", async () => {
  const sentHeaders: Record<string, string>[] = [];
  const custom = createClient({
    cacheDir,
    now: () => clock,
    apiKey: () => "secret-key",
    fetch: async (_url, init) => {
      sentHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return Response.json([{ id: 1 }]);
    },
  });
  await custom.get({ ...request, path: "/v1/thing" });
  await custom.get({ ...request, path: "https://store.steampowered.com/events/test" });
  expect(sentHeaders[0]?.["X-API-KEY"]).toBe("secret-key");
  expect(sentHeaders[1]?.["X-API-KEY"]).toBeUndefined();
});

test("429 waits for Retry-After and tries again", async () => {
  const { data } = await client([status(429, { "retry-after": "7" }), ok([{ id: 1 }])]).get(request);
  expect(data).toEqual([{ id: 1 }]);
  expect(waits).toEqual([7000]);
});

test("504 is not repeated: the caller asks for a shorter period", async () => {
  await expect(client([status(504), ok([])]).get(request)).rejects.toMatchObject({ kind: "http", status: 504 });
  expect(urls).toHaveLength(1);
});

test("without network and without cache, the error says offline", async () => {
  const error = await client([offline])
    .get(request)
    .catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: "offline", endpoint: "/v1/thing" });
});

test("without network, an expired cache still answers and keeps its date", async () => {
  await client([ok([{ id: 1 }])]).get(request);
  clock += 5000;
  const errors: ApiError[] = [];
  const result = await client([offline], { onError: (error) => errors.push(error) }).get({ ...request, fresh: true });
  expect(result).toMatchObject({ data: [{ id: 1 }], at: NOW, stale: true });
  expect(errors[0]?.kind).toBe("offline");
});

test("an invalid response names the endpoint and field, and the previous cache stays", async () => {
  const error = await client([ok([{ id: "x" }])])
    .get(request)
    .catch((cause: unknown) => cause);
  expect(error).toMatchObject({ kind: "schema" });
  expect(String(error)).toMatch(/\/v1\/thing.*0\.id/);

  await client([ok([{ id: 1 }])]).get(request);
  clock += 5000;
  const { data, stale } = await client([ok([{ id: "x" }])]).get({ ...request, fresh: true });
  expect([data, stale]).toEqual([[{ id: 1 }], true]);
});

test("a valid cache makes no call; an expired one answers at once and refreshes in the background", async () => {
  const refreshed: string[] = [];
  const api = client([ok([{ id: 1 }]), ok([{ id: 2 }])], { onRefresh: (path) => refreshed.push(path) });
  await api.get(request);
  await api.get(request);
  expect(urls).toHaveLength(1);
  clock += 5000;
  expect(await api.get(request)).toMatchObject({ data: [{ id: 1 }], stale: true });
  await expect.poll(() => refreshed).toEqual(["/v1/thing"]);
  expect(await api.get(request)).toMatchObject({ data: [{ id: 2 }], stale: false });
});

test("a cache file with the wrong content is fetched again", async () => {
  await client([ok([{ id: 1 }])]).get(request);
  const [file = ""] = await readdir(cacheDir);
  const entry = JSON.parse(await readFile(join(cacheDir, file), "utf8")) as object;
  await writeFile(join(cacheDir, file), JSON.stringify({ ...entry, data: "broken" }));
  expect(await client([ok([{ id: 2 }])]).get(request)).toMatchObject({ data: [{ id: 2 }] });
});

test("without a usable cache folder, the answer still arrives", async () => {
  const blocked = join(cacheDir, "file");
  await writeFile(blocked, "");
  const { data } = await client([ok([{ id: 1 }])], { cacheDir: join(blocked, "cache") }).get(request);
  expect(data).toEqual([{ id: 1 }]);
});

test("different periods do not share a cache entry, and shifted timestamps do", async () => {
  const api = client([ok([{ id: 1 }]), ok([{ id: 2 }])]);
  await api.get({ ...request, variant: "30d", params: { min_unix_timestamp: 1 } });
  await api.get({ ...request, variant: "30d", params: { min_unix_timestamp: 2 } });
  expect(urls).toHaveLength(1);
  await api.get({ ...request, variant: "patch-1", params: { min_unix_timestamp: 2 } });
  expect(urls).toHaveLength(2);
});

test("an unkeyed parameter is sent, but neither stored nor part of the cache key", async () => {
  const api = client([ok([{ id: 1 }])]);
  await api.get({ ...request, variant: "mains-1", unkeyed: { account_ids: "123456,654321" } });
  expect(urls[0]?.searchParams.get("account_ids")).toBe("123456,654321");
  await api.get({ ...request, variant: "mains-1", unkeyed: { account_ids: "9" } });
  expect(urls).toHaveLength(1);
  const [file = ""] = await readdir(cacheDir);
  expect(await readFile(join(cacheDir, file), "utf8")).not.toContain("123456");
});

test("at most 8 calls run together, and equal calls are joined", async () => {
  let running = 0;
  let peak = 0;
  // Nobody ends before 8 are there, so that a slow disk does not change the peak.
  let open = (): void => undefined;
  const full = new Promise<void>((done) => (open = done));
  const api = client([], {
    fetch: async () => {
      peak = Math.max(peak, ++running);
      if (running === 8) open();
      await full;
      await new Promise((done) => setTimeout(done, 5));
      running--;
      urls.push(new URL("http://x"));
      return Response.json([]);
    },
  });
  const calls = Array.from({ length: 12 }, (_, n) => api.get({ ...request, params: { n } }));
  await Promise.all([...calls, api.get({ ...request, params: { n: 0 } })]);
  expect(peak).toBe(8);
  expect(urls).toHaveLength(12);
});

test("the API key goes in the header and never into the cache, URL or error", async () => {
  let header: string | null = null;
  const options: Partial<ClientOptions> = {
    apiKey: () => "secret-key",
    fetch: async (url, init) => {
      urls.push(new URL(String(url)));
      header = new Headers(init?.headers).get("x-api-key");
      return urls.length === 1 ? Response.json([]) : new Response("", { status: 403 });
    },
  };
  await client([], options).get(request);
  expect(header).toBe("secret-key");
  for (const file of await readdir(cacheDir))
    expect(await readFile(join(cacheDir, file), "utf8")).not.toMatch("secret");
  const error = await client([], options)
    .get({ ...request, path: "/v1/other" })
    .catch(String);
  expect(`${error} ${urls.join(" ")}`).not.toMatch("secret");
});

test("when the hourly limit is used up, no more calls go out until it resets", async () => {
  const analytics = { ...request, path: "/v1/analytics/thing" };
  const api = client([status(429, { "retry-after": "900" }), ok([{ id: 1 }])]);
  await expect(api.get(analytics)).rejects.toMatchObject({ kind: "limit", status: 429 });
  await expect(api.get(analytics)).rejects.toMatchObject({ kind: "limit" });
  expect(urls).toHaveLength(1);
  clock += 900_000;
  expect((await api.get(analytics)).data).toEqual([{ id: 1 }]);
});

const heavy = { ...request, path: "/v1/analytics/heavy" };
/** Answer that read this many megabytes. */
const costing = (megabytes: number) => () =>
  Response.json([], { headers: { "x-ch-read-compressed-bytes": String(megabytes * 1e6) } });

test("the hour is counted here: the daily run stops at its share, and a match still goes through", async () => {
  const budget = openBudget(join(cacheDir, "budget.json"), () => clock);
  const daily = client([costing(18_000)], { budget, share: 0.6 });
  await daily.get({ ...heavy, params: { hero_id: 1 } });
  clock += 120_000;
  await daily.get({ ...heavy, params: { hero_id: 2 } });
  clock += 120_000;
  // 36,000 of 65,000 are spent, and another call like these does not fit in 39,000.
  await expect(daily.get({ ...heavy, params: { hero_id: 3 } })).rejects.toMatchObject({ kind: "limit" });
  const match = client([costing(40)], { budget, share: 1 });
  await expect(match.get({ ...heavy, params: { hero_id: 4 } })).resolves.toMatchObject({ data: [] });

  // A restart remembers it, and an hour later there is room again.
  const again = client([costing(1)], { budget: openBudget(join(cacheDir, "budget.json"), () => clock), share: 0.6 });
  await expect(again.get({ ...heavy, params: { hero_id: 3 } })).rejects.toMatchObject({ kind: "limit" });
  clock += 3_600_000;
  await expect(again.get({ ...heavy, params: { hero_id: 3 } })).resolves.toMatchObject({ data: [] });
});

test("a burst waits for the next minute instead of going over the limit", async () => {
  const sleep = async (ms: number): Promise<void> => {
    waits.push(ms);
    clock += ms;
  };
  const budget = openBudget(null, () => clock);
  const api = client([costing(15_000)], { budget, sleep });
  for (const hero_id of [1, 2, 3]) await api.get({ ...heavy, params: { hero_id } });
  expect(urls).toHaveLength(3);
  expect(waits).toEqual([61_000, 61_000]);
});

test("a cached answer and the free endpoints cost nothing, and a call that times out keeps its estimate", async () => {
  const budget = openBudget(null, () => clock);
  const hit = () =>
    Response.json([], { headers: { "x-ch-read-compressed-bytes": "9000000000", "cf-cache-status": "HIT" } });
  await client([hit], { budget }).get({ ...heavy, params: { hero_id: 1 } });
  await client([ok([])], { budget }).get({ ...request, path: "/v1/builds" });
  expect(budget.spent).toBe(0);
  const slow = () => {
    throw new DOMException("too slow", "TimeoutError");
  };
  const ask = (answer: () => Response): Promise<unknown> =>
    client([answer], { budget })
      .get({ ...heavy, params: { other: 1 } })
      .catch(() => undefined);
  // Neither of these reached the database: hours without a network must not use up the limit.
  await ask(offline);
  await ask(status(429, { "retry-after": "1" }));
  expect(budget.spent).toBe(0);
  await ask(slow);
  expect(budget.spent).toBeGreaterThan(0);
});

test("two processes with the same file see what the other one spent", async () => {
  const open = () => openBudget(join(cacheDir, "budget.json"), () => clock);
  const [app, cli] = [open(), open()];
  await client([costing(26_000)], { budget: app }).get({ ...heavy, params: { hero_id: 1 } });
  expect(cli.reserve("x", 1)).toMatchObject({ waitMs: 61_000 });
  clock += 120_000;
  await client([costing(20_000)], { budget: cli }).get({ ...heavy, params: { hero_id: 2 } });
  expect(open().spent).toBe(46_000);
});

test("the real cost of a call reaches a process that read it while it was still running", () => {
  const open = () => openBudget(join(cacheDir, "budget.json"), () => clock);
  const [app, cli] = [open(), open()];
  const [first, second] = [app.reserve("x", 1), cli.reserve("y", 1)];
  if (!("settle" in first && "settle" in second)) throw new Error("No room");
  first.settle(20_000);
  second.settle(1);
  expect(open().spent).toBe(20_001);
});

test.each([
  ["a used up limit", status(429, { "retry-after": "900" }), { kind: "limit" }],
  ["a 504", status(504), { status: 504 }],
  ["a broken server", status(500), { status: 500 }],
  ["no network", offline, { kind: "offline" }],
])("whoever asks for fresh statistics never gets old ones: %s", async (_, answer, error) => {
  const api = client([ok([{ id: 1 }]), answer]);
  await api.get(heavy);
  clock += 5000;
  await expect(api.get({ ...heavy, fresh: true })).rejects.toMatchObject(error);
  expect(await api.get(heavy)).toMatchObject({ data: [{ id: 1 }], stale: true });
});

test("lists that no ratio depends on fall back to the cache, even when fresh ones were asked for", async () => {
  const api = client([ok([{ id: 1 }]), offline]);
  await api.get(request);
  clock += 5000;
  expect(await api.get({ ...request, fresh: true })).toMatchObject({ stale: true });
});

test("a call that takes too long counts as a 504 and is not repeated", async () => {
  let calls = 0;
  const slow = () => {
    calls++;
    throw new DOMException("too slow", "TimeoutError");
  };
  await expect(client([slow]).get(request)).rejects.toMatchObject({ kind: "http", status: 504 });
  expect(calls).toBe(1);
});

test("an answer that breaks off halfway costs what its header says", async () => {
  const budget = openBudget(null, () => clock);
  const broken = () =>
    new Response(new ReadableStream({ start: (body) => body.error(new TypeError("terminated")) }), {
      headers: { "x-ch-read-compressed-bytes": "850000000" },
    });
  await expect(client([broken], { budget }).get(heavy)).rejects.toMatchObject({ kind: "offline" });
  expect(budget.spent).toBe(1700);
});

test("when another program used up the limit of this network, everybody waits for the reset", async () => {
  const headers = { "ratelimit-limit": "26000", "ratelimit-remaining": "900", "ratelimit-reset": "600" };
  const budget = openBudget(null, () => clock);
  await client([() => Response.json([], { headers })], { budget }).get({ ...heavy, params: { hero_id: 1 } });
  const other = client([ok([])], { budget });
  await expect(other.get({ ...heavy, params: { hero_id: 2 } })).rejects.toMatchObject({ kind: "limit" });
});

test("the message of an error has no ID of a player", () => {
  const path = "/v1/players/123456789/rank";
  expect(new ApiError("offline", path, `No response from ${path}: ENOTFOUND`).message).toBe(
    "No response from /v1/players/ID/rank: ENOTFOUND",
  );
});

test("without a folder the answers stay in memory", async () => {
  const api = client([ok([{ id: 1 }])], { cacheDir: null });
  await api.get(request);
  expect((await api.get(request)).data).toEqual([{ id: 1 }]);
  expect(urls).toHaveLength(1);
  expect(await readdir(cacheDir)).toEqual([]);
});

test("the memory keeps the newest answers, and an old one when the refresh fails", async () => {
  const api = client([ok([{ id: 1 }])], { cacheDir: null });
  for (let id = 0; id <= 400; id++) await api.get({ ...request, params: { id } });
  await api.get({ ...request, params: { id: 1 } });
  expect(urls).toHaveLength(401);
  await api.get({ ...request, params: { id: 0 } });
  expect(urls).toHaveLength(402);

  const failing = client([ok([{ id: 1 }]), status(400)], { cacheDir: null });
  urls = [];
  await failing.get(request);
  clock += request.ttlMs + 1;
  expect(await failing.get({ ...request, fresh: true })).toMatchObject({ data: [{ id: 1 }], stale: true });
});

async function serve(answer: RequestListener): Promise<{ url: string; close(): void }> {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => void server.close(),
  };
}

test("the key never follows a redirect to another host", async () => {
  const keys: unknown[] = [];
  const other = await serve((question, answer) => {
    keys.push(question.headers["x-api-key"]);
    answer.end("[]");
  });
  const api = await serve((_question, answer) => answer.writeHead(302, { location: other.url }).end());
  const redirected = client([], {
    apiKey: () => "test-key",
    fetch: (_url, options) => fetch(api.url, options),
  });
  await expect(redirected.get(request)).rejects.toMatchObject({ kind: "offline" });
  await expect(
    liveRoster("1", 1, {
      signal: AbortSignal.timeout(5000),
      apiKey: () => "test-key",
      fetch: (_url, options) => fetch(api.url, options),
    }),
  ).rejects.toThrow();
  expect(keys).toEqual([]);
  api.close();
  other.close();
});

test("an endless answer stops at the limit", async () => {
  const endless = (): Response =>
    new Response(new ReadableStream({ pull: (stream) => stream.enqueue(new Uint8Array(1024 * 1024)) }));
  await expect(client([endless]).get(request)).rejects.toMatchObject({ kind: "offline" });
  const live = liveRoster("1", 1, { signal: AbortSignal.timeout(5000), fetch: () => Promise.resolve(endless()) });
  await expect(live).rejects.toThrow("too large");
  await expect(readBody(new Response("x", { headers: { "content-length": "99" } }), 9)).rejects.toThrow("too large");
});

test("the cleaning takes out other people and old answers, and leaves the rest", async () => {
  const names = ["scoreboards-players-1.json", "players-steam-1.json", "v1-builds-1.json", "v1-builds-2.json"];
  for (const name of [...names, "assets-items-1.json", "budget.json", "analytics-old.json"])
    await writeFile(join(cacheDir, name), name === "v1-builds-1.json" ? '{"author_account_id":7}' : "{}");
  await utimes(join(cacheDir, "analytics-old.json"), 1, 1);
  expect(await cleanCache(cacheDir, Date.now(), true)).toBe(4);
  expect((await readdir(cacheDir)).sort()).toEqual(["assets-items-1.json", "budget.json", "v1-builds-2.json"]);
  // What this version writes has nobody in it, and each start would pay for it again.
  await writeFile(join(cacheDir, "scoreboards-players-2.json"), "{}");
  expect(await cleanCache(cacheDir, Date.now(), false)).toBe(0);
});

test("the last days of a patch that is over do not share the file of the last days of now", () => {
  const now = { minBadge: 81, since: 0, until: 90 * 86_400, variant: "30d" };
  const over = { ...now, until: 60 * 86_400, variant: "patch-1-2", isOver: true };
  expect(lastDays(now, 14).variant).toBe("14d");
  expect(lastDays(over, 14).variant).toBe("patch-1-2-14d");
});

test("while the data is deleted, a late answer reaches the caller and writes no file", async () => {
  let isClosed = false;
  const late = client([ok([{ id: 1 }])], { isClosed: () => isClosed });
  isClosed = true;
  expect((await late.get(request)).data).toEqual([{ id: 1 }]);
  expect(await readdir(cacheDir)).toEqual([]);
});

test("a protected account shows nothing, is asked once, and its owner still sees the matches", async () => {
  const protectedApi = (): ReturnType<typeof createApi> =>
    createApi(
      createClient({
        ...{ cacheDir: null, now: () => clock, sleep: () => Promise.resolve() },
        fetch: (url) => {
          urls.push(new URL(String(url)));
          const isRank = String(url).includes("/rank");
          return Promise.resolve(isRank ? new Response("User is protected", { status: 403 }) : Response.json([]));
        },
      }),
    );
  const options = { refresh: false, onError: () => undefined };
  const hidden = await loadRecord(protectedApi(), 5, { ...options, isMe: false });
  expect(hidden).toEqual({ matches: [], at: 0, rank: null, isHidden: true });
  expect(urls).toHaveLength(2);
  expect(await loadRecord(protectedApi(), 5, { ...options, isMe: true })).toMatchObject({
    rank: null,
    isHidden: false,
  });
});

test("a call that ends after the data was deleted does not bring the file back", async () => {
  let isClosed = false;
  const file = join(cacheDir, "budget.json");
  const call = openBudget(
    file,
    () => clock,
    () => isClosed,
  ).reserve("a", 1);
  expect(JSON.parse(await readFile(file, "utf8"))).toHaveProperty("spent");
  isClosed = true;
  await rm(file);
  if ("settle" in call) call.settle(5);
  await expect(readFile(file)).rejects.toThrow("ENOENT");
});

test("assets uses the names language for heroes and items while keeping ranks and descriptions in the app language", async () => {
  await speak("pt-BR", "en");
  try {
    const api = createApi(
      createClient({
        cacheDir: null,
        now: () => clock,
        sleep: () => Promise.resolve(),
        fetch: (url) => {
          urls.push(new URL(String(url)));
          return Promise.resolve(Response.json([]));
        },
      }),
    );
    await api.assets(true);
    await api.itemWords();
    const byPath = new Map(urls.map((u) => [`${u.pathname}:${u.searchParams.get("language")}`, u]));
    expect(byPath.has("/v1/assets/heroes:english")).toBe(true);
    expect(byPath.has("/v1/assets/items:english")).toBe(true);
    expect(byPath.has("/v1/assets/ranks:brazilian")).toBe(true);
    expect(byPath.has("/v1/assets/items:brazilian")).toBe(true);
  } finally {
    await speak("en");
  }
});
