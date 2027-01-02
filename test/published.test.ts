import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { PUBLISHED_RANKS } from "../src/core/config.ts";
import crowdSample from "../src/core/crowd.json";
import { PUBLISHED_VERSION } from "../src/core/saved.ts";
import { createClient } from "../src/data/client.ts";
import { openPublished, PUBLISHED_URL, writePublished } from "../src/data/published.ts";
import { baseOf } from "./helpers.ts";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const request = {
  path: "/v1/analytics/item-stats",
  params: { min_average_badge: 81, hero_id: 1 },
  schema: z.array(z.object({ id: z.number() })),
  ttlMs: 6 * HOUR,
  variant: "30d",
};
let folder: string, clock: number, api: number, site: string[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "hexed-published-"));
  [clock, api, site] = [NOW, 0, []];
});
afterEach(() => rm(folder, { recursive: true, force: true }));

/** Serves the folder in place of GitHub Pages. */
const pages: typeof fetch = async (url) => {
  const path = String(url).replace(`${PUBLISHED_URL}/v/81/`, "");
  site.push(path);
  try {
    return new Response(await readFile(join(folder, "out", path)));
  } catch {
    return new Response("", { status: 404 });
  }
};
const clientOf = (cache: string, published?: ReturnType<typeof openPublished>) =>
  createClient({
    cacheDir: join(folder, cache),
    now: () => clock,
    fetch: async () => {
      api++;
      return Response.json([{ id: api }]);
    },
    ...(published ? { published } : {}),
  });
const reader = () => openPublished({ version: "v", fetch: pages, now: () => clock });

async function publish(): Promise<void> {
  const client = clientOf("theirs");
  await client.get(request);
  await client.get({ ...request, params: { ...request.params, min_average_badge: 71 } });
  await writePublished(join(folder, "out"), join(folder, "theirs"), {
    ...{ minBadge: 81, at: clock, pool: new Map([[2, new Map([[5, { bought: 1, expected: 2, matches: 3 }]])]]) },
    results: [
      { heroId: 1, build: baseOf(1, 100) },
      { heroId: 2, reason: "None" },
    ],
  });
  api = 0;
}

test("an app reads the bases and the statistics of the project, and asks the API for nothing", async () => {
  await publish();
  const published = reader();
  const bases = await published.bases(81);
  expect(bases?.results).toHaveLength(2);
  expect(bases?.pool.get(2)?.get(5)).toEqual({ bought: 1, expected: 2, matches: 3 });
  clock += HOUR;
  const client = clientOf("mine", published);
  expect(await client.get({ ...request, fresh: true })).toMatchObject({ data: [{ id: 1 }], at: NOW, stale: false });
  // Much later on the same day it is still the newest one, and it is not downloaded again.
  clock += 12 * HOUR;
  await client.get({ ...request, fresh: true });
  expect(site.filter((name) => name.startsWith("analytics"))).toHaveLength(1);
  expect(api).toBe(0);
  // Only the statistics of that rank are there.
  expect((await readdir(join(folder, "out"))).sort()).toEqual([
    expect.stringMatching(/^analytics-item-stats-/),
    "bases.json",
    "index.json",
  ]);
});

test("Street Brawl has no ranks, and its numbers come from the project too", async () => {
  const brawl = { ...request, params: { game_mode: "street_brawl", min_average_badge: undefined } };
  const theirs = clientOf("theirs");
  await theirs.get(brawl);
  // Without a rank, only Street Brawl is known to be the same for everybody.
  const other = { ...request, params: { game_mode: "normal" } };
  await theirs.get(other);
  const run = { at: clock, results: [], pool: new Map() };
  expect(await writePublished(join(folder, "none"), join(folder, "theirs"), { ...run, minBadge: 91 })).toBe(0);
  expect(await writePublished(join(folder, "out"), join(folder, "theirs"), { ...run, minBadge: 81 })).toBe(1);
  api = 0;
  const client = clientOf("mine", reader());
  expect(await client.get(brawl)).toMatchObject({ data: [{ id: 1 }], stale: false });
  expect(api).toBe(0);
  await client.get(other);
  expect(api).toBe(1);
});

test("old, broken or missing files leave the work to the API", async () => {
  expect(await reader().bases(81)).toBeNull();
  await publish();
  await writeFile(join(folder, "out", "bases.json"), '{"at":1800000000000,"results":[{"heroId":1,"build":{}}]}');
  expect(await reader().bases(81)).toBeNull();
  const [name = ""] = (await readdir(join(folder, "out"))).filter((entry) => entry.startsWith("analytics"));
  await writeFile(join(folder, "out", name), '{"schema":4,"at":1800000000000,"sent":{},"data":[{"id":"x"}]}');
  await clientOf("mine", reader()).get(request);
  expect(api).toBe(1);
  await publish();
  clock += 40 * HOUR;
  expect(await reader().bases(81)).toBeNull();
  await clientOf("other", reader()).get(request);
  expect(api).toBe(1);
});

test("nothing that tells who a player is gets published", async () => {
  await clientOf("theirs").get(request);
  const [name = ""] = await readdir(join(folder, "theirs"));
  const entry = { schema: 4, at: clock, sent: { min_average_badge: 81 }, data: [{ account_id: 1 }] };
  await writeFile(join(folder, "theirs", name), JSON.stringify(entry));
  const run = { minBadge: 81, at: clock, results: [], pool: new Map() };
  await expect(writePublished(join(folder, "out"), join(folder, "theirs"), run)).rejects.toThrow("who a player is");
});

test("the numbers of the players are asked for again soon after a failure", async () => {
  let isOnline = false;
  const published = openPublished({
    version: "v",
    now: () => clock,
    fetch: () => (isOnline ? Promise.resolve(Response.json(crowdSample)) : Promise.reject(new TypeError("offline"))),
  });
  expect(await published.crowd()).toBeNull();
  isOnline = true;
  expect(await published.crowd()).toBeNull();
  clock += HOUR;
  expect(await published.crowd()).toMatchObject({ players: crowdSample.players });
});

test("the daily workflow puts the numbers of the players where this version looks for them", async () => {
  const workflow = await readFile(".github/workflows/builds.yml", "utf8");
  expect(workflow).toContain(`out/data/${PUBLISHED_VERSION}/crowd.json`);
  expect(workflow).toContain(`hexed/data/${PUBLISHED_VERSION}\n`);
  expect(workflow).toContain(`site/data/${PUBLISHED_VERSION}/$rank`);
  const ranks = /badge: \[(.+)\]/.exec(workflow)?.[1] ?? "none";
  expect(workflow).toContain(`for rank in ${ranks.replaceAll(",", "")}; do`);
  expect([...PUBLISHED_RANKS].reverse().join(", ")).toBe(ranks);
});

test("an answer with another date than the list says is not used", async () => {
  await publish();
  const out = join(folder, "out");
  const name = (await readdir(out)).find((file) => file.startsWith("analytics-")) ?? "";
  const entry = JSON.parse(await readFile(join(out, name), "utf8")) as object;
  await writeFile(join(out, name), JSON.stringify({ ...entry, at: NOW + 30 * 24 * HOUR }));
  await clientOf("mine", reader()).get(request);
  expect(api).toBe(1);
});
