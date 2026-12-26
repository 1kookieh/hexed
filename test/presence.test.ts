import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activityOf, openPresence, presenceAfter, type Presence, type PresenceHero } from "../src/core/presence.ts";

const ME = 1001;
const FRIEND = 1002;
const OTHER = 1003;

const MAP = (name: string): string => `[Client] Map: "${name}"`;
const SERVER_MAP = "[Server] Created physics for dl_hideout";
const CLIENT_MAP = "[Client] Created physics for dl_hideout";
/** The number is the one of the player in that Hideout. The bots have their own. */
const HERO = (name: string, slot = 359): string => `[Server] Loaded hero ${slot}/${name}`;
const BOT = (slot: number): string => `Created bot ${slot}/hero_inferno/hero_inferno at location 1.0 -8.0 -3.5`;
const CAMERA = (model: string): string =>
  ` VMDL Camera Pose Success! "models/${model}.vmdl" has loaded camera poses from vmdl:  "near_" Poses: 3`;
const PLAYERS = (n: number, bots = 0): string => `[Client] Players: ${n} (${bots} bots) / 31 humans`;
const START = "[GCClient] Send msg 9010 (k_EMsgClientToGCStartMatchmaking), 30 bytes";
const STOP = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 10 bytes";
const CLOCK = "OnGameStateChanged: GameInProgress (7)";
const LOBBY = "Lobby 111 for Match 900001 created";
const NO_LOBBY = "[Hideout] Hideout Lobby Connection State: NoLobby (0)";
const SHARED = (state: string): string => `[Hideout] Hideout Lobby Connection State: ${state}`;
const CLOSED = "[SOCache] CGCSOCacheUnsubscribedJob(owner=<Party:555>)";
const JOIN = (id: number): string =>
  `CMsgGCToClientPartyEvent: { party_id: 555 event: k_eJoinedParty initiator_account_id: ${id} }`;
const LEFT = (id: number): string =>
  `CMsgGCToClientPartyEvent: { party_id: 555 event: k_eLeftParty initiator_account_id: ${id} }`;
const HIDEOUT = [MAP("dl_hideout"), PLAYERS(1), SERVER_MAP, CLIENT_MAP, CLOCK, HERO("hero_viper")];

/** Each line one second after the one before, from `from`. */
const run = (lines: string[], presence = openPresence(0), from = 1, me: number | null = ME): Presence =>
  lines.reduce((now, line, i) => presenceAfter(now, line, from + i, me), presence);

describe("presenceAfter", () => {
  it("follows a whole session", () => {
    let presence = openPresence(0);
    const step = (at: number, line: string): Presence => (presence = presenceAfter(presence, line, at, ME));

    step(10, `12/24 19:55:32 ${MAP("dl_hideout")}`);
    expect(presence).toMatchObject({ place: "hideout", since: 10, heroClass: null });
    step(11, SERVER_MAP);
    step(12, CLIENT_MAP);
    step(13, CLOCK);
    step(14, HERO("hero_viper"));
    step(15, HERO("hero_inferno", 352));
    expect(presence).toMatchObject({ since: 10, hideoutAt: 10, heroClass: "hero_viper", party: 1 });

    expect(step(20, JOIN(FRIEND)).party).toBe(2);
    expect(step(30, START)).toMatchObject({ place: "queue", since: 30 });
    expect(step(40, STOP)).toMatchObject({ place: "hideout", since: 10 });
    step(50, START);
    expect(step(60, LOBBY)).toMatchObject({ place: "match", since: 60, matchId: "900001", party: 2 });
    step(61, MAP("start"));
    step(62, PLAYERS(5));
    step(63, MAP("dl_midtown"));
    step(64, HERO("hero_atlas"));
    step(65, LEFT(FRIEND));
    step(66, CLOSED);
    expect(presence).toMatchObject({ place: "match", since: 60, heroClass: "hero_viper", party: 2 });
    expect(step(70, CLOCK).since).toBe(70);
    step(80, LOBBY);
    step(81, CLOCK);
    expect(presence.since).toBe(70);
    step(90, "Lobby 111 for Match 900001 destroyed");
    expect(presence.place).toBe("match");

    step(100, MAP("<empty>"));
    step(101, MAP("dl_hideout"));
    step(102, SERVER_MAP);
    step(103, HERO("hero_orion"));
    expect(presence).toMatchObject({ place: "hideout", since: 101, heroClass: "hero_orion", matchId: null });

    step(110, LOBBY.replace("900001", "900002"));
    expect(step(120, CLOCK)).toMatchObject({ place: "match", since: 120, matchId: "900002" });
  });

  it("goes from one match to another", () => {
    const next = run([LOBBY, CLOCK, LOBBY.replace("900001", "900002")], run(HIDEOUT), 20);
    expect(next).toMatchObject({ since: 22, matchId: "900002" });
    expect(run([CLOCK], next, 30).since).toBe(30);
  });

  it("still learns the hero when the queue starts before it loads", () => {
    const lines = [MAP("dl_hideout"), SERVER_MAP, CLIENT_MAP, START, HERO("hero_viper"), HERO("hero_atlas", 354)];
    expect(run(lines)).toMatchObject({ place: "queue", since: 4, heroClass: "hero_viper" });
  });

  it("follows each change of hero in the Hideout, and not the bots", () => {
    const hideout = run([...HIDEOUT, HERO("hero_inferno", 352), HERO("hero_atlas", 354)]);
    expect(hideout.heroClass).toBe("hero_viper");
    const ghost = run([HERO("hero_ghost")], hideout, 20);
    expect(ghost).toMatchObject({ place: "hideout", since: 1, heroClass: "hero_ghost" });
    // A bot that comes back and a friend who changes are not the player.
    expect(run([HERO("hero_atlas", 354), HERO("hero_nano", 361)], ghost, 30)).toBe(ghost);
    expect(run([START, HERO("hero_haze")], ghost, 40)).toMatchObject({ place: "queue", heroClass: "hero_haze" });
  });

  it("learns the number of the player again when the Hideout loads again", () => {
    const again = run([MAP("<empty>"), MAP("dl_hideout"), SERVER_MAP, HERO("hero_orion", 401)], run(HIDEOUT), 20);
    expect(again.heroClass).toBe("hero_orion");
    expect(run([HERO("hero_atlas", 359)], again, 30).heroClass).toBe("hero_orion");
    expect(run([HERO("hero_nano", 401)], again, 30).heroClass).toBe("hero_nano");
  });

  it("does not take a bot that loads before the player", () => {
    // As the game wrote it on 2026-12-26.
    const bots = [BOT(352), BOT(354), HERO("hero_inferno", 352), HERO("hero_atlas", 354)];
    const own = run([MAP("dl_hideout"), SERVER_MAP, ...bots]);
    expect(own.heroClass).toBeNull();
    const seven = run([HERO("hero_gigawatt", 357)], own, 20);
    expect(seven).toMatchObject({ heroClass: "hero_gigawatt", heroSlot: "357" });
    // The numbers change when the Hideout loads again.
    expect(run([SERVER_MAP, BOT(357), HERO("hero_haze", 352)], seven, 30).heroClass).toBe("hero_haze");
  });

  it("follows the camera in the Hideout of a friend, and not in a match", () => {
    const there = run([MAP("dl_hideout"), CLIENT_MAP, CAMERA("heroes_wip/ivy/ivy")], run(HIDEOUT), 20);
    expect(there.heroModel).toBe("models/heroes_wip/ivy/ivy");
    const back = run([CAMERA("heroes_wip/inferno/inferno"), CAMERA("heroes_wip/ivy/ivy")], there, 30);
    expect(back).toEqual(there);
    expect(run([LOBBY, MAP("start"), CAMERA("heroes_staging/viper/viper")], there, 40).heroModel).toBe(there.heroModel);
    const stamped = `12/26 14:09:23 [Client]${CAMERA("heroes_staging/nano/nano_v2/nano")}`;
    expect(presenceAfter(there, stamped, 50, ME).heroModel).toBe("models/heroes_staging/nano/nano_v2/nano");
    // At home the server says it, and the camera that goes to a bot changes nothing.
    const home = run(HIDEOUT);
    expect(run([CAMERA("heroes_wip/inferno/inferno")], home, 50)).toBe(home);
    // At home again, the line of the server counts.
    expect(run([SERVER_MAP, HERO("hero_haze")], there, 60)).toMatchObject({ heroClass: "hero_haze", heroModel: null });
  });

  it("takes the hero only from the Hideout", () => {
    const sandbox = [MAP("hero_testing"), "[Server] Created physics for hero_testing", HERO("hero_atlas")];
    expect(run(sandbox, run(HIDEOUT))).toMatchObject({ place: "sandbox", heroClass: "hero_viper" });
    expect(run([MAP("dl_hideout"), SERVER_MAP, ...sandbox]).heroClass).toBeNull();
  });

  it("queues only from the menu and the Hideout", () => {
    expect(run([START.replace("9010", "12345")]).place).toBe("queue");
    for (const line of [MAP("hero_testing"), LOBBY, "Playing Broadcast (x)"]) {
      const elsewhere = run([line], run(HIDEOUT), 20);
      expect(presenceAfter(elsewhere, START, 30, ME)).toBe(elsewhere);
    }
  });

  it("joins the party of a friend and keeps its own hero there", () => {
    const there = [JOIN(ME), MAP("dl_hideout"), PLAYERS(2, 2), CLIENT_MAP, CLOCK];
    const presence = run(there, run(HIDEOUT), 20);
    expect(presence).toMatchObject({ place: "hideout", since: 1, party: 2, heroClass: "hero_viper" });
    expect(run([JOIN(OTHER)], presence).party).toBe(3);
    expect(run([JOIN(ME)], presence).party).toBe(2);
  });

  it("counts the friend who invited, also when the player loads the Hideout first", () => {
    const invited = [JOIN(ME), SHARED("NoServer (1)"), SHARED("TryingToConnect (4)")];
    const first = [...invited, MAP("dl_hideout"), PLAYERS(1, 2), SHARED("Connected (5)")];
    const pair = run(first, run(HIDEOUT), 20);
    expect(pair.party).toBe(2);
    // The rest of the session of that friend: a match, and back in the Hideout before the other.
    const match = run([LOBBY, SHARED("Invalid (-1)"), MAP("start"), PLAYERS(5), CLOCK], pair, 30);
    expect(match).toMatchObject({ place: "match", party: 2 });
    expect(run([MAP("dl_hideout"), PLAYERS(1, 2), SHARED("Connected (5)")], match, 40).party).toBe(2);
    expect(run([JOIN(OTHER)], pair, 30).party).toBe(3);
    expect(run([JOIN(OTHER), LEFT(OTHER)], pair, 30).party).toBe(2);
    for (const line of [LEFT(FRIEND), LEFT(ME), CLOSED, NO_LOBBY]) {
      expect(run([line], pair, 30)).toMatchObject({ party: 1, hasStranger: false });
    }
    // Who left during the match is not counted after it.
    expect(run([LEFT(FRIEND), MAP("dl_hideout"), PLAYERS(1)], match, 40).party).toBe(1);
  });

  it("knows a party by its Hideout alone, and who made it counts only the friend", () => {
    expect(run([SHARED("Connected (5)")], run(HIDEOUT)).party).toBe(2);
    expect(run([JOIN(FRIEND), SHARED("NoServer (1)"), SHARED("Connected (5)")], run(HIDEOUT)).party).toBe(2);
    expect(run([SHARED("Invalid (-1)")], run(HIDEOUT)).party).toBe(1);
  });

  it("believes the mod, which sees the whole party", () => {
    const SIZE = (n: number): string => `[PanoramaScript] [Hexed] party n=${n}`;
    // Invited to a party of four, and the first one in its Hideout.
    const arrival = [JOIN(ME), SHARED("NoServer (1)"), MAP("dl_hideout"), PLAYERS(1, 2), SHARED("Connected (5)")];
    const four = run([SIZE(1), ...arrival, SIZE(4)], run(HIDEOUT), 20);
    expect(four.party).toBe(4);
    // The game may say it before the mod or after it.
    expect(run([SIZE(5), JOIN(OTHER)], four, 40).party).toBe(5);
    expect(run([JOIN(OTHER), SIZE(5)], four, 40).party).toBe(5);
    expect(run([LEFT(FRIEND), SIZE(3)], four, 40).party).toBe(3);
    expect(run([PLAYERS(2), PLAYERS(6), NO_LOBBY], four, 40).party).toBe(4);
    expect(run([LEFT(ME), SIZE(1)], four, 40).party).toBe(1);
    // When the mod cannot tell, the lines of the game count again.
    const unread = "[PanoramaScript] [Hexed] party unread list=true own=false size=0";
    expect(run([unread], four, 40).party).toBe(4);
    expect(run([unread, NO_LOBBY], four, 40).party).toBe(1);
    // One leaves during the match. The size stays until the end of it.
    const match = run([LOBBY, MAP("start"), LEFT(FRIEND), SIZE(3)], four, 50);
    expect(match).toMatchObject({ place: "match", party: 4 });
    expect(run([MAP("dl_hideout"), PLAYERS(1)], match, 60).party).toBe(3);
    for (const line of [
      "somebody: [Hexed] party n=6",
      "[Hexed] party n=0",
      "[Hexed] party n=12",
      "[Hexed] party n=2 x",
    ])
      expect(run([line], four, 40)).toBe(four);
  });

  it("counts nobody twice", () => {
    const base = run(HIDEOUT);
    expect(run([JOIN(FRIEND), JOIN(FRIEND)], base).party).toBe(2);
    expect(run([JOIN(FRIEND), PLAYERS(2), JOIN(FRIEND)], base).party).toBe(2);
    expect(run([JOIN(FRIEND), LEFT(FRIEND), JOIN(FRIEND)], base).party).toBe(2);
    expect(run([2, 3, 4, 5, 6, 7, 8].map(JOIN), base).party).toBe(6);
  });

  it("is alone again", () => {
    const three = run([JOIN(FRIEND), JOIN(OTHER)], run(HIDEOUT));
    expect(run([LEFT(OTHER)], three).party).toBe(2);
    for (const line of [LEFT(ME), CLOSED, NO_LOBBY]) {
      expect(run([line], three)).toMatchObject({ party: 1, joined: [] });
    }
    const kicked =
      "CMsgGCToClientPartyEvent: { party_id: 555 event: k_ePlayerKicked initiator_account_id: 1002 " +
      `target_account_id: ${ME} }`;
    expect(run([kicked], three).party).toBe(1);
    expect(run([LEFT(FRIEND), LEFT(OTHER), LEFT(OTHER)], three).party).toBe(1);
  });

  it("keeps the party while the others still load the Hideout", () => {
    const three = run([JOIN(FRIEND), JOIN(OTHER)], run(HIDEOUT));
    for (const n of [1, 2, 3]) expect(run([PLAYERS(n)], three)).toMatchObject({ party: 3 });
    expect(run([PLAYERS(1), LEFT(FRIEND)], three).party).toBe(2);
  });

  it("remembers who left during a match", () => {
    const match = run([JOIN(FRIEND), JOIN(OTHER), LOBBY, LEFT(FRIEND)], run(HIDEOUT));
    expect(match.party).toBe(3);
    expect(run([MAP("dl_hideout"), PLAYERS(2), JOIN(FRIEND)], match).party).toBe(3);
    // The last map is still the Hideout until the one of the match loads.
    expect(run([PLAYERS(5), NO_LOBBY], match).party).toBe(3);
  });

  it("counts its own arrival as another person while the account is unknown", () => {
    expect(run([JOIN(ME)], run(HIDEOUT), 20, null).party).toBe(2);
  });

  it("counts players only in the Hideout", () => {
    expect(run([MAP("<empty>"), PLAYERS(5)], run(HIDEOUT)).party).toBe(1);
    expect(run([PLAYERS(9)], run(HIDEOUT)).party).toBe(6);
    expect(run([PLAYERS(0)], run(HIDEOUT)).party).toBe(1);
  });

  it("goes back to the menu from a queue of the menu", () => {
    expect(run([START, STOP], openPresence(0), 5)).toMatchObject({ place: "menu", since: 0 });
  });

  it("watches until the Hideout loads", () => {
    const watching = run(["[Client] Playing Broadcast"], run(HIDEOUT), 40);
    expect(watching).toMatchObject({ place: "watching", since: 40 });
    expect(run([MAP("dl_hideout")], watching, 50)).toMatchObject({ place: "hideout", since: 50 });
  });

  it("knows the sandbox and the tutorial", () => {
    expect(run([MAP("hero_testing")]).place).toBe("sandbox");
    expect(run(["[Server] Created physics for new_player_basics"]).place).toBe("tutorial");
  });

  it("begins in the middle", () => {
    expect(run([`\uFEFF${CLIENT_MAP}\r`]).place).toBe("hideout");
    expect(run([CLOCK, STOP, HERO("hero_viper"), PLAYERS(3)])).toEqual(openPresence(0));
    expect(run([LOBBY, CLOCK], openPresence(0), 7)).toMatchObject({ place: "match", since: 8 });
  });

  it("ignores chat that imitates the game", () => {
    const base = run([JOIN(OTHER), SERVER_MAP], run(HIDEOUT));
    const lines = [MAP("hero_testing"), HERO("hero_atlas"), LOBBY, START, "Playing Broadcast", PLAYERS(6)];
    lines.push(JOIN(FRIEND), CLOSED, NO_LOBBY, BOT(1), CAMERA("heroes_wip/ivy/ivy"));
    for (const line of lines) expect(presenceAfter(base, `12/24 20:00:00 somebody: ${line}`, 99, ME)).toBe(base);
  });

  it("ignores a clock that chat imitates", () => {
    const match = run([LOBBY], run(HIDEOUT));
    expect(presenceAfter(match, `somebody: ${CLOCK}`, 99, ME)).toBe(match);
  });

  it("gives the same object for lines that change nothing", () => {
    const base = run(HIDEOUT);
    const lines = ["", "whatever", CLOCK, HERO("hero_atlas", 354), CLIENT_MAP, NO_LOBBY, PLAYERS(1), LEFT(ME), STOP];
    for (const line of lines) expect(presenceAfter(base, line, 99, ME)).toBe(base);
  });

  it("reads the simulated session", () => {
    const lines = readFileSync("test/fixtures/simulated-session.log", "utf8").split("\n");
    expect(run(lines)).toMatchObject({ place: "match", matchId: "900002", clocked: true });
  });
});

const VYPER = { id: 1, className: "hero_viper", name: "Vyper", image: "https://x/viper.png", hideout: "Coiled Up" };
const ABRAMS = { id: 2, className: "hero_atlas", name: "Abrams", image: null };
const HEROES: PresenceHero[] = [VYPER, ABRAMS];

describe("activityOf", () => {
  const at = (place: Presence["place"], more: Partial<Presence> = {}): Presence => ({
    ...openPresence(5),
    place,
    heroClass: "hero_viper",
    ...more,
  });
  const facts = { heroes: HEROES, matchHeroId: null, mode: null };
  const picture = { url: "https://x/viper.png", name: "Vyper" };
  const solo = { state: "Playing Solo", party: { size: 1, max: 6 } };

  it("says every place", () => {
    expect(activityOf(at("menu"), facts)).toEqual({ details: "Main Menu", since: 5 });
    expect(activityOf(at("hideout"), facts)).toEqual({ details: "Coiled Up", since: 5, picture, ...solo });
    expect(activityOf(at("queue", { party: 2 }), facts)).toEqual({
      details: "Finding Match",
      since: 5,
      picture,
      state: "In a Party",
      party: { size: 2, max: 6 },
    });
    expect(activityOf(at("watching"), facts)).toEqual({ details: "Spectating a Match", since: 5 });
    expect(activityOf(at("sandbox"), facts)).toEqual({ details: "Sandbox Mode", since: 5 });
    expect(activityOf(at("tutorial"), facts)).toEqual({ details: "Tutorial", since: 5 });
  });

  it("knows the hero by the model that the camera follows", () => {
    const heroes = [{ ...VYPER, model: "models/heroes_staging/viper/viper" }, ABRAMS];
    const followed = at("hideout", { heroClass: "hero_atlas", heroModel: "models/heroes_staging/viper/viper" });
    expect(activityOf(followed, { ...facts, heroes })).toMatchObject({ details: "Coiled Up", picture });
    // A skin with a model of its own: better no hero than the one of before.
    const skin = at("hideout", { heroModel: "models/heroes_wip/new/new" });
    expect(activityOf(skin, { ...facts, heroes })).toEqual({ details: "Relaxing In The Hideout", since: 5, ...solo });
    // Heroes from before the API told the models.
    expect(activityOf(skin, facts).details).toBe("Coiled Up");
  });

  it("does without a hero it does not know", () => {
    const unknown = { heroClass: "hero_new" };
    expect(activityOf(at("hideout", unknown), facts)).toEqual({
      details: "Relaxing In The Hideout",
      since: 5,
      ...solo,
    });
    expect(activityOf(at("hideout", { heroClass: "hero_atlas" }), facts)).toEqual({
      details: "Relaxing In The Hideout",
      since: 5,
      ...solo,
    });
  });

  it("names the match by its own hero and mode", () => {
    const match = at("match");
    expect(activityOf(match, facts)).toEqual({ details: "In a Match", since: 5, ...solo });
    expect(activityOf(match, { ...facts, matchHeroId: 1 })).toMatchObject({ details: "Deadlock: Vyper", picture });
    expect(activityOf(match, { ...facts, matchHeroId: 2, mode: "ranked" }).details).toBe("Ranked: Abrams");
    expect(activityOf(match, { ...facts, mode: "standard" }).details).toBe("Standard");
    expect(activityOf(at("match", { party: 6 }), { ...facts, mode: "brawl" })).toMatchObject({
      details: "Street Brawl",
      party: { size: 4, max: 4 },
    });
  });
});
