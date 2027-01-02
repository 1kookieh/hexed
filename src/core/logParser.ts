/** Lines of console.log that matter: the lobby of a match, the party, the clock and the messages of the mod. */

export type LogEvent =
  | { type: "match-created"; matchId: string }
  | { type: "match-destroyed"; matchId: string }
  /** The clock started. The Hideout writes the same line, so it means nothing without a match. */
  | { type: "clock-started" }
  | { type: "mod-loaded"; version: string }
  /** Somebody came into the party of the local player, or left it. */
  | { type: "party"; joined: boolean; accountId: number }
  | { type: "party-closed" }
  /** How many are in the party, as the mod counts them on the screen. Null when it cannot tell. */
  | { type: "party-size"; size: number | null }
  /** Heroes as the mod wrote them: IDs, or names in the client's language. */
  | { type: "team"; me: string; enemies: string[]; laneEnemies: string[]; total: number }
  | { type: "want-match" }
  /** The same at the start of the match, with the store closed. A failure there leaves the normal way as it was. */
  | { type: "want-early" }
  | { type: "early-failed"; reason: string }
  /** The hero is in the map, before the clock starts. */
  | { type: "map-ready" }
  /** The player selected a base of Hexed in the store during a match. */
  | { type: "chose"; name: string }
  /** Souls (and optional kills) of every player on the scoreboard, by hero as in "team". The first one is of the local player. */
  | { type: "souls"; players: { hero: string; souls: number; kills?: number }[] }
  | { type: "import-done"; ok: boolean; reason: string }
  /** The store is open outside a match. The hero is as in "team", or null when the scoreboard does not tell it. */
  | { type: "want-base"; hero: string | null }
  | { type: "base-done"; ok: boolean; reason: string };

const TIME = /^(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d) /;
/** Only channel tags may come before the message, so that chat text cannot imitate the mod. */
const MOD = /^(?:\[\w+\] )*\[Hexed\] (.*)$/;

/** The mod percent-encodes each name, because hero names have spaces. Throws on a broken escape. */
const list = (text: string | undefined): string[] =>
  text ? text.split(",").filter(Boolean).map(decodeURIComponent) : [];

function parseMod(message: string): LogEvent | null {
  const loaded = /^v(\S+) loaded$/.exec(message);
  if (loaded) return { type: "mod-loaded", version: loaded[1] ?? "" };
  if (message === "want match") return { type: "want-match" };
  if (message === "want early") return { type: "want-early" };
  if (message.startsWith("done early failed: ")) return { type: "early-failed", reason: message.slice(19) };
  const wantsBase = /^want base (\S+)$/.exec(message)?.[1];
  if (wantsBase) {
    try {
      return { type: "want-base", hero: wantsBase === "?" ? null : decodeURIComponent(wantsBase) };
    } catch {
      return null;
    }
  }
  const chose = /^chose (\S+)$/.exec(message)?.[1];
  if (chose) {
    try {
      return { type: "chose", name: decodeURIComponent(chose) };
    } catch {
      return null;
    }
  }
  const done = /^done (base )?(?:(ok)|failed(?:: (.*))?)$/.exec(message);
  if (done) return { type: done[1] ? "base-done" : "import-done", ok: done[2] === "ok", reason: done[3] ?? "" };
  const size = /^party n=([1-6])$/.exec(message)?.[1];
  if (size) return { type: "party-size", size: Number(size) };
  if (message.startsWith("party unread ")) return { type: "party-size", size: null };
  const souls = /^souls ((?:[^\s,:]+:\d{1,7}(?::\d{1,3})?(?:,|$)){2,12})$/.exec(message)?.[1];
  if (souls) {
    try {
      const players = souls.split(",").map((part) => {
        const [hero = "", own, kills] = part.split(":");
        return {
          hero: decodeURIComponent(hero),
          souls: Number(own),
          ...(kills === undefined ? {} : { kills: Number(kills) }),
        };
      });
      return { type: "souls", players };
    } catch {
      return null;
    }
  }
  if (!message.startsWith("team ")) return null;
  const fields = new Map(
    message
      .split(" ")
      .slice(1)
      .map((part) => part.split("=", 2) as [string, string]),
  );
  const total = Number(fields.get("n"));
  const me = fields.get("me");
  if (!me || !Number.isInteger(total)) return null;
  try {
    const [enemies, laneEnemies] = [list(fields.get("enemies")), list(fields.get("lane"))];
    return { type: "team", me: decodeURIComponent(me), enemies, laneEnemies, total };
  } catch {
    return null;
  }
}

/** Local time of a line in ms. The log has no year: a date in the future belongs to the year before. */
export function lineTime(line: string, now: number): number | null {
  const parts = TIME.exec(line.replace(/^\uFEFF/, ""))
    ?.slice(1)
    .map(Number);
  if (!parts) return null;
  const [month = 1, day = 1, hour, minute, second] = parts;
  const at = (year: number): number => new Date(year, month - 1, day, hour, minute, second).getTime();
  const year = new Date(now).getFullYear();
  return at(year) > now + 86_400_000 ? at(year - 1) : at(year);
}

export function parseLogLine(line: string): LogEvent | null {
  const text = line
    .replace(/^\uFEFF/, "")
    .replace(TIME, "")
    .trimEnd();
  const mod = MOD.exec(text)?.[1];
  if (mod !== undefined) return parseMod(mod);
  const lobby = /^Lobby \d+ for Match (\d+) (created|destroyed)$/.exec(text);
  if (lobby) return { type: lobby[2] === "created" ? "match-created" : "match-destroyed", matchId: lobby[1] ?? "" };
  const party =
    /^CMsgGCToClientPartyEvent: \{ party_id: \d+ event: k_e(JoinedParty|LeftParty|PlayerKicked) initiator_account_id: (\d+)(?: target_account_id: (\d+))?/.exec(
      text,
    );
  if (party) {
    const [, event, initiator, target] = party;
    // A kick names who did it first, and then who left.
    if (event === "PlayerKicked" && !target) return null;
    return {
      type: "party",
      joined: event === "JoinedParty",
      accountId: Number(event === "PlayerKicked" ? target : initiator),
    };
  }
  if (/^\[SOCache\] CGCSOCacheUnsubscribedJob\(owner=<Party:\d+>\)$/.test(text)) return { type: "party-closed" };
  if (text === "OnGameStateChanged: PreGameWait (6)") return { type: "map-ready" };
  if (text === "OnGameStateChanged: GameInProgress (7)") return { type: "clock-started" };
  return null;
}
