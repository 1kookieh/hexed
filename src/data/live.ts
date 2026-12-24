/** Live roster of a match, used when the mod does not answer. */
import { z } from "zod";
import type { LivePlayer } from "../core/lobby.ts";
import type { Roster } from "../core/types.ts";
import { ApiError, BASE_URL, USER_AGENT } from "./client.ts";

const PATH = "/v1/matches/demo/live/query";
const QUERY = `SELECT "m_steamID", "m_iTeamNum", "m_PlayerDataGlobal__m_nHeroID", "m_nAssignedLane" FROM CCitadelPlayerController`;
const STEAM_ID_BASE = 76561197960265728n;
const PLAYERS = 12;
/** The 12 players take some KB. */
const MAX_BYTES = 4 * 1024 * 1024;

const rowSchema = z.object({
  m_steamID: z.coerce.string(),
  m_iTeamNum: z.number().int(),
  m_PlayerDataGlobal__m_nHeroID: z.number().int().nullable(),
  m_nAssignedLane: z.number().int().nullable(),
});
type Row = z.infer<typeof rowSchema>;

/** Splits an SSE stream into events. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  let buffer = "";
  let bytes = 0;
  const decoder = new TextDecoder();
  for await (const chunk of body) {
    bytes += chunk.length;
    if (bytes > MAX_BYTES) throw new ApiError("schema", PATH, "The live roster is too large");
    buffer += decoder.decode(chunk, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const lines = part.split(/\r?\n/);
      const field = (name: string): string[] =>
        lines.filter((line) => line.startsWith(`${name}:`)).map((line) => line.slice(name.length + 1).trimStart());
      yield { event: field("event")[0] ?? "message", data: field("data").join("\n") };
    }
  }
}

/** The local player's view of the 12 players, or null while someone has no hero yet. */
function toRoster(rows: readonly Row[], accountId: number): Roster | null {
  const steamId = String(STEAM_ID_BASE + BigInt(accountId));
  const ready = rows.filter((row) => (row.m_PlayerDataGlobal__m_nHeroID ?? 0) > 0);
  const me = ready.find((row) => row.m_steamID === steamId);
  if (!me || ready.length < PLAYERS) return null;
  const heroOf = (row: Row): number => row.m_PlayerDataGlobal__m_nHeroID ?? 0;
  const enemies = ready.filter((row) => row.m_iTeamNum !== me.m_iTeamNum);
  const lane = me.m_nAssignedLane ?? 0;
  return {
    heroId: heroOf(me),
    enemies: enemies.map(heroOf),
    laneEnemies: lane > 0 ? enemies.filter((row) => row.m_nAssignedLane === lane).map(heroOf) : [],
  };
}

/** The 12 players, seen from the side of the local one. */
function toPlayers(rows: readonly Row[], accountId: number): LivePlayer[] {
  const steamId = String(STEAM_ID_BASE + BigInt(accountId));
  const team = rows.find((row) => row.m_steamID === steamId)?.m_iTeamNum;
  return rows
    .filter((row) => (row.m_PlayerDataGlobal__m_nHeroID ?? 0) > 0)
    .map((row) => ({
      accountId: BigInt(row.m_steamID) > STEAM_ID_BASE ? Number(BigInt(row.m_steamID) - STEAM_ID_BASE) : null,
      heroId: row.m_PlayerDataGlobal__m_nHeroID ?? 0,
      isAlly: row.m_iTeamNum === team,
      lane: row.m_nAssignedLane ?? 0,
    }));
}

/** The teams of a match, and who plays in them. */
export interface LiveTeams {
  roster: Roster;
  players: LivePlayer[];
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null; // The schema refuses it.
  }
}

export interface LiveOptions {
  signal: AbortSignal;
  apiKey?: () => string | undefined;
  fetch?: typeof fetch;
}

/**
 * Reads the broadcast until the 12 players have a hero, then closes the connection. It does not use the
 * queue of the statistics: a stream would hold a slot for up to a minute. A match that has not started
 * answers with an error, and the caller tries again later.
 */
export async function liveRoster(matchId: string, accountId: number, options: LiveOptions): Promise<LiveTeams> {
  const url = new URL(PATH, BASE_URL);
  url.searchParams.set("match_id", matchId);
  url.searchParams.set("query", QUERY);
  const key = options.apiKey?.();
  const close = new AbortController();
  try {
    const response = await (options.fetch ?? fetch)(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/event-stream", ...(key ? { "X-API-KEY": key } : {}) },
      signal: AbortSignal.any([options.signal, close.signal]),
      redirect: "error", // The key is only for this host.
    });
    if (!response.ok || !response.body) {
      throw new ApiError("http", PATH, `The live roster answered ${response.status}`, response.status);
    }
    const players = new Map<string, Row>();
    for await (const { event, data } of events(response.body)) {
      if (event === "error" || event === "end") throw new ApiError("http", PATH, "The live roster ended early");
      if (event !== "message") continue;
      // Steam IDs do not fit a JavaScript number: keep them as text.
      const row = rowSchema.safeParse(parse(data.replace(/("m_steamID"\s*:\s*)(\d+)/g, '$1"$2"')));
      if (!row.success) throw new ApiError("schema", PATH, "The live roster has an unexpected format");
      // Bots share the ID 0, so the hero tells them apart.
      const id = row.data.m_steamID;
      players.set(id === "0" ? `bot-${row.data.m_PlayerDataGlobal__m_nHeroID}` : id, row.data);
      const rows = [...players.values()];
      const roster = toRoster(rows, accountId);
      if (roster) return { roster, players: toPlayers(rows, accountId) };
    }
    throw new ApiError("http", PATH, "The live roster ended early");
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("offline", PATH, `No live roster: ${(error as Error).name}`);
  } finally {
    close.abort();
  }
}
