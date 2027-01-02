// Hexed helper: a Panorama script that runs inside the store's builds tab.
//
// Panorama cannot reach the network or other programs, so the two sides talk like this:
// - this script writes "[Hexed] ..." lines to console.log, which the app reads;
// - the app puts the build code of the match in the clipboard, and this script pastes it with the
//   same events that the game's own buttons fire: edit or create, paste, save.
// The protocol and the rules are in docs/MOD.md. The approach follows the build loader of Deadlock Stats
// (GPL-3.0, github.com/PharellJay/deadlock-stats), see THIRD_PARTY.md.
//
// It only reads what the screen shows, never writes player names, and never deletes a build.
"use strict";
(() => {
  const TICK_S = 0.5;
  const WANT_EVERY_MS = 4000; // The app forgets a request after 8 s.
  const GIVE_UP_MS = 120000; // Per opening of the store.
  const TEAM_AGAIN_MS = 30000; // The app may start in the middle of a match.
  const FIND_AGAIN_MS = 5000; // A search from the root visits the whole HUD.
  const OWNER_MS = 3000;
  const IMPORT_MS = 18000; // Longer than all the waits of one import together, shorter than the loan of the clipboard.
  const MAX_TRIES = 3; // Per match. After that the player pastes by hand.
  const SOULS_FROM_S = 600; // The lane is over, and souls + kills say who is strong.
  const SOULS_EVERY_S = 150;
  const LANE_UNTIL_S = 120; // The app changes the build for the lane until then (LANE_UNTIL_MS).
  const EARLY_UNTIL_S = 90; // Until then the build can go in with the store closed. Later the player is in a fight.
  const EARLY_AGAIN_MS = 600000; // After it failed once, the rest of the start waits for the store.
  const QUEUE_AFTER_MS = 3000; // A newer build may come first when the store opens.
  const NOT_IN_LIST = "the build of the player is not in the list"; // The app knows this text, and the next one.
  const STORE_CLOSED = "the store was closed";
  const MIN_TEAM = 4; // The Hideout also has a clock, a store and a scoreboard, with a bot.
  /** A match build made by Hexed, in the current ("· Match | Hexed") or legacy ("Match Gun | Hexed") format. */
  const MATCH_BUILD = /(?: (?:◎|❖|◈|■|✚) [A-Z]+ · Match| Match [A-Z][a-z]+) \| Hexed$/;
  /** The whole name, as Hexed writes it now. A copy that has a word before the star is a build of the player. */
  const STARRED_MATCH = /^[✦✧] .+ (?:◎|❖|◈|■|✚) [A-Z]+ · Match \| Hexed$/;
  /** A base, as Hexed writes it now. */
  const BASE_BUILD = /^[✦✧] .+ (?:◎|❖|◈|■|✚) [A-Z]+ \| Hexed$/;
  /** Legacy Hexed build ending, kept so older builds are still recognized and upgraded in place. */
  const LEGACY_OURS = / (?:Base|Match) ([A-Z][a-z]+) \| Hexed$/;
  /** Style word of a Hexed build, in lowercase ("gun", "spirit", ...). */
  function styleOf(name) {
    const styled = / (?:◎|❖|◈|■|✚) ([A-Z]+)(?: · Match)? \| Hexed$/.exec(name);
    if (styled) return styled[1].toLowerCase();
    const legacy = LEGACY_OURS.exec(name);
    return legacy ? legacy[1].toLowerCase() : "";
  }
  const isOurs = (name) => / \| Hexed$/.test(name) && styleOf(name) !== "";

  /** Items and heroes by name, and what to write on the cards of Street Brawl and the Broker. Null when turned off. */
  const LABELS = __LABELS__;
  /** What the player turned on in the app: "draft", "skills", "ults", and the names of the "objectives". */
  const OPTIONS = __OPTIONS__;

  const here = $.GetContextPanel();
  const me = String(Math.random()).slice(2);
  const log = (text) => $.Msg(`[Hexed] ${text}`);
  let lastError = "";
  /** An error in one round must not stop the next ones, nor fill the log. */
  const safely =
    (work) =>
    (...args) => {
      try {
        return work(...args);
      } catch (error) {
        if (String(error) !== lastError) log(`error ${(lastError = String(error))}`);
      }
    };
  const later = (seconds, work) => $.Schedule(seconds, safely(work));
  const alive = (panel) => !!panel && panel.IsValid();
  const children = (panel) => Array.from({ length: panel.GetChildCount() }, (_, i) => panel.GetChild(i));

  function root() {
    let panel = here;
    while (panel.GetParent()) panel = panel.GetParent();
    return panel;
  }

  // The game can create this layout more than once. One copy works; another takes over when it goes quiet.
  function isOwner() {
    const [id, at] = root().GetAttributeString("hexed_owner", "").split(" ");
    if (id && id !== me && Date.now() - Number(at) < OWNER_MS) return false;
    root().SetAttributeString("hexed_owner", `${me} ${Date.now()}`);
    return true;
  }

  const kept = {};
  function hudPanel(id) {
    const entry = kept[id];
    if (entry && alive(entry.panel)) return entry.panel;
    if (entry && Date.now() - entry.at < FIND_AGAIN_MS) return null;
    kept[id] = { panel: root().FindChildTraverse(id), at: Date.now() };
    return kept[id].panel;
  }

  function waitFor(test, seconds, next) {
    const end = Date.now() + seconds * 1000;
    const poll = () => {
      if (test()) next(true);
      else if (Date.now() >= end) next(false);
      else later(0.1, poll);
    };
    poll();
  }

  // ---- Party

  const PARTY_MAX = 6;
  let party = { seen: "", said: "" };
  /** How many are in the party. The player has a place of their own, and the others are in the list with the free places. */
  function readParty() {
    const panel = hudPanel("CitadelParty");
    const list = panel && panel.FindChildTraverse("PartyMembersList");
    const own = panel && panel.FindChildTraverse("LocalPlayer");
    // The game gives it to the player together with the list. Before that the list is empty, and is not a party of one.
    const isIn = (place) => place.BHasClass("FullMember");
    const size = list && own && isIn(own) ? 1 + children(list).filter(isIn).length : 0;
    // What is missing goes to the log, because only the real game shows whether this reading is right.
    const line = size > 0 && size <= PARTY_MAX ? `n=${size}` : `unread list=${!!list} own=${!!own} size=${size}`;
    // Two equal readings: the panel is drawn piece by piece.
    if (line === party.seen && line !== party.said) log(`party ${(party.said = line)}`);
    party.seen = line;
  }

  // ---- Teams

  // Text of the hero label, in the language of the client: the last label of the row. The one before it has
  // the player's name and is never read.
  function heroName(card) {
    const box = card.FindChildTraverse("PlayerNameNWContainer");
    for (const row of box ? children(box) : []) {
      const labels = children(row).filter((panel) => panel.paneltype === "Label");
      if (labels.length < 2) continue;
      const text = String(labels[labels.length - 1].text || "").trim();
      return /[#{]/.test(text) ? "" : encodeURIComponent(text);
    }
    return "";
  }
  function heroOf(card) {
    const badge = card.FindChildTraverse("HeroBadge");
    const id = badge ? Number(badge.heroid) : 0;
    return id > 0 ? String(id) : heroName(card);
  }

  /** Cards of the own team and of the other one, or null while the scoreboard is not there. */
  function readSides() {
    const bar = hudPanel("TopBar");
    const sides = ["TeamFriendly", "TeamEnemy"].map((id) => {
      const side = bar && bar.FindChildTraverse(id);
      const holder = side && side.FindChildTraverse("PlayersContainer");
      return holder ? children(holder).filter((card) => card.visible) : [];
    });
    // The player's own side is the one with the local player, whichever panel it is in.
    const mine = sides.findIndex((cards) => cards.some((card) => card.BHasClass("LocalPlayer")));
    return mine < 0 ? null : [sides[mine], sides[1 - mine]];
  }

  let team = { line: "", seen: "", at: 0, done: false };
  function readTeams(clock) {
    if (team.done) {
      if (Date.now() - team.at >= TEAM_AGAIN_MS) sayTeam();
      return;
    }
    const sides = readSides();
    if (!sides) return;
    const [own, other] = sides;
    if (other.length < MIN_TEAM) return;
    const local = heroOf(own.find((card) => card.BHasClass("LocalPlayer")));
    const allies = own
      .filter((card) => !card.BHasClass("LocalPlayer"))
      .map(heroOf)
      .filter(Boolean)
      .sort();
    const enemies = other.map(heroOf).filter(Boolean).sort();
    if (!local || enemies.length === 0) return;
    // The game marks who starts in the lane of the player. A mark on everybody, or a hero without a name, says nothing.
    const near = other.filter((card) => card.BHasClass("IsInLocalPlayerLane"));
    const lane = enemies.length === other.length && near.length < other.length ? near.map(heroOf).sort() : [];
    const line = `team me=${local} allies=${allies.join()} enemies=${enemies.join()} lane=${lane.join()} n=${own.length + other.length}`;
    // Two equal readings: the scoreboard is drawn piece by piece.
    if (line === team.seen && line !== team.line) {
      team.line = line;
      sayTeam();
    }
    team.seen = line;
    // For a while the scoreboard can still show the match before this one.
    // The marks of the lane can come later than the heroes.
    const settled = clock > (lane.length > 0 ? 60 : LANE_UNTIL_S);
    team.done = line === team.line && enemies.length === other.length && settled;
  }
  function sayTeam() {
    team.at = Date.now();
    log(team.line);
  }

  /** "12,345", "12.3k" or "12,3k" on a card, as a number. Zero when it is something else. */
  function soulsOn(card) {
    const text = plain(card.FindChildTraverse("SoulsValue")).replace(/\s/g, "");
    if (/^\d{1,3}(?:[.,]\d+)?k$/i.test(text)) return Math.round(parseFloat(text.replace(",", ".")) * 1000);
    return /^\d{1,3}(?:[.,']?\d{3})*$/.test(text) ? Number(text.replace(/\D/g, "")) : 0;
  }
  /** Kills shown on a card (".kills" label or "{i:kills}" binding), or null when unreadable. */
  function killsOn(card) {
    const label = card.FindChildrenWithClassTraverse("kills")[0];
    const raw = label ? plain(label) : "";
    if (/^\d{1,3}$/.test(raw)) return Number(raw);
    const bound = typeof $.Localize === "function" ? String($.Localize("{i:kills}", card) || "").trim() : "";
    return /^\d{1,3}$/.test(bound) ? Number(bound) : null;
  }
  let soulsRound = -1;
  let soulsSaid = false;
  /** Souls (and kills when readable) on the top scoreboard, every 2m 30s after the lane. */
  function readSouls(clock) {
    const round = Math.floor((clock - SOULS_FROM_S) / SOULS_EVERY_S);
    if (round < 0 || round <= soulsRound || !team.done) return;
    const sides = readSides();
    if (!sides) return;
    const isMe = (card) => card.BHasClass("LocalPlayer");
    const cards = [...sides[0].filter(isMe), ...sides[0].filter((card) => !isMe(card)), ...sides[1]];
    const players = cards.map((card) => ({ hero: heroOf(card), souls: soulsOn(card), kills: killsOn(card) }));
    if (players.every(({ hero, souls }) => hero && souls > 0)) {
      soulsRound = round;
      const hasKills = players.every(({ kills }) => kills !== null);
      return log(
        `souls ${players.map(({ hero, souls, kills }) => (hasKills ? `${hero}:${souls}:${kills}` : `${hero}:${souls}`)).join()}`,
      );
    }
    // Only the real game shows how the number is written. Once is enough to know.
    if (soulsSaid) return;
    soulsSaid = true;
    const text = (card) => plain(card.FindChildTraverse("SoulsValue")) || "nothing";
    log(`souls unread ${encodeURIComponent(cards.map(text).join(" "))}`);
  }

  function readClock() {
    const label = hudPanel("GameTime");
    const parts = /^\s*(-?)(\d+):(\d{2})\s*$/.exec(label ? String(label.text) : "");
    if (!parts) return null;
    return (parts[1] ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3]));
  }

  // ---- Store

  function store() {
    const all = root().FindChildrenWithClassTraverse("shopModsBuild").filter(alive);
    return all.find((panel) => panel.visible && panel.FindChildTraverse("ControlButtons")) || here;
  }
  const inStore = (id) => store().FindChildTraverse(id);
  /** A class on the store or on any panel around it. */
  function hasClass(name) {
    for (let panel = store(); panel; panel = panel.GetParent()) if (panel.BHasClass(name)) return true;
    return false;
  }
  function isOpen() {
    for (let panel = store(); panel; panel = panel.GetParent()) if (!panel.visible) return false;
    return hasClass("gShopOpen");
  }
  function isEditing() {
    const paste = inStore("PasteFromClipboardButton");
    return hasClass("gEditingBuilds") || (!!paste && paste.visible);
  }
  const fire = (event, id) => $.DispatchEvent(event, inStore(id) || store());

  function plain(label) {
    let text = String((label && label.text) || "");
    // Again until nothing changes: a tag can appear when the one inside it leaves.
    for (let last = ""; last !== text;) {
      last = text;
      text = text.replace(/<[^>]*>/g, "");
    }
    return text.trim();
  }
  function textOf(panel, className) {
    const labels = panel ? panel.FindChildrenWithClassTraverse(className) : [];
    return plain(labels.find(({ text }) => text));
  }
  const selected = () => textOf(inStore("SelectedBuildOuter"), "SelectedBuildName");

  function rows() {
    const list = inStore("FavoriteBuildList");
    if (!list || !list.visible) return [];
    const found = list.FindChildrenWithClassTraverse("FavoriteBuildEntryContainer");
    return found.map((panel) => ({ panel, name: textOf(panel, "FavoriteBuildEntryLabel") }));
  }

  /** Every text of the open build: it changes when the paste is accepted. */
  function contents() {
    const texts = [];
    const visit = (panel) => {
      if (panel.text) texts.push(String(panel.text));
      children(panel).forEach(visit);
    };
    const box = inStore("CategoryContainer");
    if (box) visit(box);
    return texts.join("|");
  }

  // ---- Clipboard

  function clipboard() {
    if (!alive(clipboard.box)) {
      clipboard.box = $.CreatePanel("Panel", here, "HexedClipboard");
      Object.assign(clipboard.box.style, { width: "4px", height: "4px", opacity: "0.01" });
      clipboard.box.hittest = false;
    }
    const entry = $.CreatePanel("TextEntry", clipboard.box, "");
    entry.text = "";
    $.DispatchEvent("TextEntryInsertFromClipboard", entry);
    const text = String(entry.text || "").trim();
    entry.DeleteAsync(0);
    return text;
  }

  /** Decodes a UTF-8 byte array without TextDecoder (which Panorama's JS engine may omit). */
  function utf8(bytes, start, end) {
    let out = "";
    for (let i = start; i < end;) {
      const a = bytes[i++];
      if (a < 0x80) out += String.fromCharCode(a);
      else if (a < 0xe0) out += String.fromCharCode(((a & 0x1f) << 6) | (bytes[i++] & 0x3f));
      else if (a < 0xf0)
        out += String.fromCharCode(((a & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      else {
        const cp =
          (((a & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) -
          0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  }

  /** Walks a protobuf slice [start, end) calling onField(field, wire, valStart, valEnd, num). */
  function walkProto(bytes, start, end, onField) {
    let at = start;
    const varint = () => {
      let [value, shift] = [0, 0];
      while (at < end) {
        const b = bytes[at++];
        value += (b & 0x7f) * 2 ** shift;
        if (b < 0x80) return value;
        shift += 7;
      }
      return -1;
    };
    while (at < end) {
      const key = varint();
      if (key <= 0) break;
      const [field, wire] = [Math.floor(key / 8), key & 7];
      if (wire === 0) {
        const num = varint();
        if (num < 0) break;
        if (onField(field, 0, at, at, num) === false) break;
      } else if (wire === 2) {
        const len = varint();
        if (len < 0 || at + len > end) break;
        if (onField(field, 2, at, at + len, 0) === false) break;
        at += len;
      } else if (wire === 5) at += 4;
      else if (wire === 1) at += 8;
      else break;
    }
  }

  /**
   * Name, description and match counter notes inside a code, or empty values when the code is not ours. The app stores
   * the build in one uncompressed zstd block (12-byte header), so fields 5 (name), 6 (description) and 10 (details) of
   * CMsgHeroBuild can be read straight from base64.
   */
  function readCode(code) {
    const found = { name: "", description: "", counters: [] };
    if (!/^[A-Za-z0-9+/]{40,}={0,2}$/.test(code)) return found;
    const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const bytes = [];
    let [bits, size] = [0, 0];
    for (const char of code.replace(/=+$/, "")) {
      bits = ((bits << 6) | digits.indexOf(char)) & 0xffff;
      size += 6;
      if (size >= 8) {
        size -= 8;
        bytes.push((bits >> size) & 0xff);
      }
    }
    // Check zstd magic (28 b5 2f fd) and skip the 12-byte stored-block header.
    if (bytes.length < 16 || bytes[0] !== 0x28 || bytes[1] !== 0xb5 || bytes[2] !== 0x2f || bytes[3] !== 0xfd)
      return found;
    let wantedCounters = [];
    let wantSet = null;
    const notes = {};
    walkProto(bytes, 12, bytes.length, (field, wire, start, end) => {
      if (wire !== 2) return;
      if (field === 5) found.name = utf8(bytes, start, end);
      else if (field === 6) {
        found.description = utf8(bytes, start, end);
        const match = /\[mf:c:([^\]]+)\]/.exec(found.description);
        if (!match) return false;
        const parts = match[1].includes("|") || match[1].includes(":") ? match[1].split("|") : match[1].split(",");
        wantedCounters = parts
          .map((part) => {
            const parsed = /^(\d+)([SLMC])(?::(.*))?$/.exec(part);
            return parsed ? { id: Number(parsed[1]), kind: parsed[2], vs: (parsed[3] || "").trim() } : null;
          })
          .filter(Boolean);
        wantSet = {};
        for (const entry of wantedCounters) wantSet[entry.id] = true;
      } else if (field === 10 && wantSet) {
        walkProto(bytes, start, end, (catField, catWire, catStart, catEnd) => {
          if (catField !== 1 || catWire !== 2) return;
          walkProto(bytes, catStart, catEnd, (modField, modWire, modStart, modEnd) => {
            if (modField !== 1 || modWire !== 2) return;
            let [id, note] = [0, ""];
            walkProto(bytes, modStart, modEnd, (entryField, entryWire, eStart, eEnd, num) => {
              if (entryField === 1 && entryWire === 0) id = num;
              else if (entryField === 2 && entryWire === 2) note = utf8(bytes, eStart, eEnd);
            });
            if (id && wantSet[id] && note && !notes[id]) notes[id] = note;
          });
        });
        return false;
      }
    });
    found.counters = wantedCounters.map(({ id, kind, vs }) => ({ id, kind, vs, note: notes[id] || "" }));
    return found;
  }
  /** Full name of the match build inside a code, or nothing. Also caches its counter items for the shop HUD. */
  function matchIn(code) {
    const { name, counters } = readCode(code);
    if (!MATCH_BUILD.test(name)) return "";
    if (OPTIONS.counters) root().SetAttributeString("hexed_counters", JSON.stringify(counters));
    return name;
  }
  /** Full name of the base that the app offers for this hero, or nothing. One that the player copied has no marker. */
  function baseIn(code, hero) {
    const { name, description } = readCode(code);
    const marker = /\[mf:base:(\d+):[^\]]*\]\s*$/.exec(description);
    const isOther = marker && /^\d+$/.test(hero) && marker[1] !== hero;
    return marker && !isOther && BASE_BUILD.test(name) ? name : "";
  }

  // ---- One import

  let busySince = 0; // An import that stopped halfway must not block the next ones.
  let tries = 0;
  let early = false; // This import began with the store closed.
  let isBase = false; // This import is of a base, in the Hideout.
  let isSure = false; // The scoreboard said which hero that base has to be of.
  let wanted = ""; // Full name of the build that is going in.
  let own = ""; // Name of the build that was selected before this import.
  let owed = ""; // The same, when it could not be selected again.
  let replaced = ""; // Name of the match build that "wanted" takes the place of.
  let refusedWith = ""; // Build of the player that is not in the list. With another one selected, the tries start again.
  let last = ""; // Name of the match build that this script saved last.
  /**
   * A match build that can be "wanted" under another name. The name has the ability and the star of the build, and both
   * can change with the builds of the day, while the ones in the game wait for it to close. Older names have no star.
   */
  const isWanted = (name) => {
    if (isBase) return BASE_BUILD.test(name) && styleOf(name) === styleOf(wanted);
    if (!MATCH_BUILD.test(name) || styleOf(name) !== styleOf(wanted)) return false;
    return LEGACY_OURS.test(name) || LEGACY_OURS.test(wanted) || name[0] === wanted[0];
  };
  /**
   * The build to edit. A hero has one match build, so the one of another style gives its place when the player changes
   * the build. Among several, only a name that is known: one of them can be a copy that the player made.
   */
  function rowToEdit(list) {
    const only = (test) => {
      const found = list.filter(({ name }) => test(name));
      return found.length === 1 ? found[0] : undefined;
    };
    const named = (wantedName) => list.find(({ name }) => name === wantedName);
    // With the store closed, only the exact name, which has the hero in it: the page may still be of another hero.
    if (early) return named(wanted);
    // Its star and its ability can change with the rank. Of two with this style, or without a sure hero, only the
    // exact name, which has the hero in it.
    if (isBase) return named(wanted) || (isSure ? only(isWanted) : undefined);
    return named(wanted) || (last && named(last)) || only(isWanted) || only((name) => STARRED_MATCH.test(name));
  }
  /** True when the player had a match build, which "wanted" replaces, or the base that "wanted" comes from. */
  const matchesWanted = (mine) => {
    if (!isOurs(mine)) return false;
    if (STARRED_MATCH.test(mine)) return true;
    const match = MATCH_BUILD.test(mine) ? mine : mine.replace(/ \| Hexed$/, " · Match | Hexed");
    if (match === wanted || match === replaced) return true;
    const legacy = LEGACY_OURS.test(mine) || LEGACY_OURS.test(wanted);
    return legacy && styleOf(mine) === styleOf(wanted);
  };
  function finish(error) {
    if (!busySince) return; // It ended before, because it took too long.
    if (isBase) return finishBase(error);
    if (error) log(`stores=${root().FindChildrenWithClassTraverse("shopModsBuild").length} open=${isOpen()}`);
    if (error && !early && !isOpen()) error = STORE_CLOSED; // Whatever failed, that is why.
    const done = () => {
      if (!busySince) return;
      busySince = 0;
      log(error ? `done ${early ? "early " : ""}failed: ${error}` : "done ok");
      if (error && early) return root().SetAttributeString("hexed_early", String(Date.now()));
      if (error === NOT_IN_LIST) refusedWith = mine;
      if (error === STORE_CLOSED) {
        tries -= 1;
        request = null; // The player may have opened it again already.
      }
      if (error) return;
      tries = 0;
      last = wanted;
      request = null; // The player can choose another build during the match.
    };
    // Once per import: the time limit can come here again while the list is still opening.
    const mine = own;
    own = "";
    // Who had the base or the match build of this style stays on what just came in, with it in Quick Buy.
    if (!error && matchesWanted(mine)) {
      // The lane can still change the first items, so Quick Buy waits for the store.
      root().SetAttributeString("hexed_queue", early ? wanted : "");
      return early ? done() : queue(done);
    }
    giveBack(mine, done);
  }

  /** The app offers the next base of the hero, if there is one, when the mod asks again. */
  function finishBase(error) {
    const mine = own;
    own = "";
    const done = () => {
      if (!busySince) return;
      busySince = 0;
      log(error ? `done base failed: ${isOpen() ? error : STORE_CLOSED}` : "done base ok");
      baseRequest = null;
    };
    // Who had this base selected stays on it, under its new name.
    if (!error && mine === replaced) return done();
    giveBack(mine, done);
  }
  /** The game only edits the selected build, so the one of the player comes back at the end. */
  function giveBack(mine, done) {
    if (mine && selected() !== mine) {
      owed = mine;
      if (!isEditing())
        return pick(
          (name) => name === mine,
          () => {
            owed = "";
            done();
          },
          (reason) => {
            log(`the build of the player was not selected again: ${reason}`);
            done();
          },
        );
    }
    done();
  }

  /** The selected build is the one that an import left there, and not a choice of the player. */
  const isLeft = () => MATCH_BUILD.test(selected()) || (isBase && selected() === wanted);

  /** One more try to give the build of the player back, unless the player chose another one meanwhile. */
  function repay() {
    const mine = owed;
    owed = "";
    if (!isLeft()) return;
    busySince = Date.now();
    const done = () => {
      busySince = 0;
    };
    pick((name) => name === mine, done, done);
  }

  /** Only for an editor that this script opened. */
  function discard(error) {
    fire("CitadelHudHeroBuildsDiscardEdits", "PasteFromClipboardButton");
    later(0.2, () => {
      if (isEditing()) fire("CitadelHudHeroBuildsDiscardEditsConfirmed", "PasteFromClipboardButton");
      waitFor(
        () => !isEditing(),
        2,
        (closed) => finish(closed ? error : `${error}, and the editor is still open`),
      );
    });
  }

  function importBuild(base = false) {
    busySince = Date.now();
    isBase = base;
    early = !base && !isOpen();
    if (!early && !base) tries += 1;
    own = (MATCH_BUILD.test(selected()) && owed) || selected();
    owed = "";
    replaced = "";
    pick(
      (name) => name === wanted,
      () => {
        replaced = selected();
        edit(true);
      },
      finish,
      early || base ? finish : () => edit(false),
      rowToEdit,
    );
  }

  /** Selects a build by its name. "missing" runs when the player does not have it, and "choose" finds it in the list. */
  function pick(isIt, found, failed, missing = failed, choose = (list) => list.find(({ name }) => isIt(name))) {
    if (isIt(selected())) return found();
    const toggle = () => fire("CitadelHudHeroBuildsToggleFavoriteSelector", "SelectedBuildOuter");
    const wasOpen = rows().length > 0;
    if (!wasOpen) toggle();
    waitFor(
      () => rows().length > 0,
      2,
      () => {
        const list = inStore("FavoriteBuildList");
        if (!list || !list.visible) return failed("the build list did not open");
        // A build that is not in the list could not be selected again, so it is not left for another one.
        if (own && !isOurs(own) && !rows().some(({ name }) => name === own)) {
          if (!wasOpen || rows().length > 0) toggle();
          return failed(NOT_IN_LIST);
        }
        const row = choose(rows());
        if (!row) {
          // An empty list also has to close again.
          if (!wasOpen || rows().length > 0) toggle();
          return missing("the build is not in the list");
        }
        // The click lands on the row or on the panel around it.
        for (let panel = row.panel, i = 0; panel && i < 3 && selected() !== row.name; i++, panel = panel.GetParent())
          $.DispatchEvent("Activated", panel, "mouse");
        waitFor(
          () => selected() === row.name,
          1.5,
          (picked) => {
            if (rows().length > 0) toggle(); // Picking a build may already have closed the list.
            if (picked) found();
            else failed("the build could not be selected");
          },
        );
      },
    );
  }

  function edit(exists) {
    if (isEditing()) return finish("the build editor is open");
    if (!early && !isOpen()) return finish(STORE_CLOSED);
    if (exists) fire("CitadelHudHeroBuildsEditSelectedBuild", "EditHeroBuildButton");
    else fire("CitadelHudHeroBuildsCreateNewBuild", "ControlButtons");
    waitFor(isEditing, 3, (opened) => {
      if (!opened) return finish("the build editor did not open");
      const before = contents();
      fire("CitadelHudHeroBuildsPasteBuildFromClipboard", "PasteFromClipboardButton");
      // A build that already had this name proves nothing by its name.
      const accepted = () => !exists || hasClass("PasteToast") || contents() !== before;
      waitFor(
        () => isWanted(selected()) && accepted(),
        2,
        (pasted) => {
          if (!pasted) return discard("the game did not accept the build");
          fire("CitadelHudHeroBuildsSaveEdits", "PasteFromClipboardButton");
          waitFor(
            () => !isEditing(),
            2,
            (saved) => (saved ? finish("") : discard("the build was not saved")),
          );
        },
      );
    });
  }

  /** Puts the path in Quick Buy, only when Quick Buy is empty. Auto-buy stays as the player left it. */
  function queue(next) {
    waitFor(
      () => {
        const button = inStore("AddToQueueButton");
        return !!button && button.visible && isWanted(selected());
      },
      1,
      (ready) => {
        next();
        const items = hudPanel("QuickbuyQueue");
        if (!ready || !items) return log("queue skipped: Quick Buy was not found");
        if (items.GetChildCount() > 0) return log("queue skipped: Quick Buy has items");
        fire("CitadelHudHeroBuildsQuickbuyQueueFullBuild", "AddToQueueButton");
        log("queue sent");
      },
    );
  }

  /** Quick Buy for a build that came in with the store closed. */
  function queueLater() {
    const name = root().GetAttributeString("hexed_queue", "");
    if (!name || !isOpen() || isEditing() || !request || Date.now() - request.since < QUEUE_AFTER_MS) return;
    root().SetAttributeString("hexed_queue", "");
    if (selected() !== name) return;
    wanted = name;
    isBase = false;
    queue(() => undefined);
  }

  // ---- Broker

  /** The same folding as in src/game/heroNames.ts. */
  const fold = (name) =>
    name
      .trim()
      .toLowerCase()
      .replace(/\u00df/g, "ss")
      .replace(/\u0131/g, "i")
      .replace(/\u0307/g, "");
  let brokerSaid = "";
  function sayBroker(text) {
    if (text !== brokerSaid) log(`broker ${(brokerSaid = text)}`);
  }
  function localHero() {
    const bar = hudPanel("TopBar");
    const card = bar && bar.FindChildrenWithClassTraverse("LocalPlayer")[0];
    const hero = card ? heroOf(card) : "";
    return /^\d+$/.test(hero) ? hero : LABELS.heroes[fold(decodeURIComponent(hero))];
  }

  /** From green to red, for a choice that has only a few seconds. */
  const COLORS = { S: "#1dff8a", A: "#a8ff2b", B: "#ffe12b", C: "#ffa01f", D: "#ff6a2b", F: "#ff3355" };

  /**
   * Grade and share of the picks under each item of a draft. Street Brawl and the Broker use the same screen. The
   * labels live inside the cards, so they go away with them. They only repeat what the app shows, and nothing here
   * touches the choice.
   */
  function markOffers() {
    if (!LABELS || !OPTIONS.draft) return;
    const host = hudPanel("ItemDraft");
    const cards = host ? host.FindChildrenWithClassTraverse("DraftOption").filter((card) => card.visible) : [];
    if (cards.length === 0) return;
    const marks = LABELS.marks[localHero()];
    if (!marks) sayBroker("without a known hero");
    let marked = 0;
    const unknown = [];
    for (const card of cards) {
      const name = plain(card.FindChildTraverse("ItemName"));
      const item = LABELS.items[fold(name)];
      if (!item) unknown.push(name);
      // An enhanced item is graded against other enhanced ones, and never with the grade of the normal one.
      const mark = marks && marks[card.BHasClass("isEnhanced") ? `${item}+` : item];
      let tag = card.FindChildTraverse("HexedOffer");
      if (!mark) {
        if (tag) tag.visible = false;
        continue;
      }
      marked += 1;
      if (!tag) tag = createTag(card);
      const [grade, picked, won] = mark;
      const [sign, lines] = children(tag);
      const [letter] = children(sign);
      const [rate, share] = children(lines);
      letter.text = grade || "?";
      letter.style.color = COLORS[grade] || "#b9b5ab";
      rate.visible = won !== null;
      rate.text = won === null ? "" : `${won}% WR`;
      share.text = `${picked < 1 ? "<1" : picked}% PR`;
      // The same card can come back with another item.
      tag.style.marginTop = card.BHasClass("isEnhanced") ? "338px" : "300px";
      tag.visible = true;
    }
    const missed = unknown.length > 0 ? ` unknown=${unknown.join(", ")}` : "";
    if (marks) sayBroker(`cards=${cards.length} marked=${marked}${missed}`);
  }
  /**
   * A dark plate with the grade in italics, and beside it the win rate over the picks. The parts of a card, 400 px
   * high, lie on top of each other: the name ends at 300, and the word of an enhanced item at 336.
   */
  function createTag(card) {
    const tag = add("Panel", card, "HexedOffer", {
      flowChildren: "right",
      horizontalAlign: "center",
      height: "56px",
      padding: "0px 12px 0px 6px",
      ...PLATE,
    });
    const grade = add("Panel", tag, "", { width: "50px", height: "100%", overflow: "noclip" });
    text(grade, {
      width: "100%",
      textAlign: "center",
      verticalAlign: "middle",
      fontSize: "46px",
      fontStyle: "italic",
    });
    const lines = add("Panel", tag, "", { flowChildren: "down", verticalAlign: "middle", marginLeft: "4px" });
    text(lines, { fontSize: "24px", lineHeight: "26px" });
    text(lines, { fontSize: "16px", lineHeight: "18px", color: "#b9b5ab" });
    return tag;
  }

  /** A panel that only shows something: the mouse goes through it. */
  function add(type, parent, id, style, props) {
    const panel = props ? $.CreatePanel(type, parent, id, props) : $.CreatePanel(type, parent, id);
    panel.hittest = false;
    for (const [name, value] of Object.entries(style)) safely(() => (panel.style[name] = value))();
    return panel;
  }
  const text = (parent, style, id = "") =>
    add("Label", parent, id, { fontFamily: "VALVEOracle", fontWeight: "bold", color: "#efdebf", ...style });
  const write = (label, words) => {
    if (label.text !== words) label.text = words;
  };

  // ---- Ability points of Street Brawl

  let skillsSaid = "";
  let skillsMarked = false;
  /**
   * The game marks the next ability of the selected build, but not in Street Brawl. There this shows the same mark of
   * the game on the next ability of the order of Hexed. It only draws: the player spends the points.
   */
  function markSkills() {
    const bar = LABELS && OPTIONS.skills && hudPanel("TopBar");
    const isBrawl = !!bar && bar.BHasClass("gStreetBrawl");
    if (!isBrawl && !skillsMarked) return;
    const row = hudPanel("hud_signature");
    const icons = row ? [1, 2, 3, 4].map((slot) => iconOf(row.FindChildTraverse(`slot_signature_${slot}`))) : [];
    if (icons.length === 0 || !icons.every(Boolean)) return isBrawl ? saySkills("without the icons") : undefined;
    const order = (isBrawl && LABELS.skills[localHero()]) || "";
    // Every ability is open from the start there, so the order only has the upgrades: three for each.
    const taken = icons.map(tierOf);
    const left = [...taken];
    // The first step that the player does not have yet, also when they took another way.
    const next = [...order].find((slot) => left[slot - 1]-- <= 0);
    icons.forEach((icon, index) => {
      const isNext = String(index + 1) === next;
      const canTake = icon.BHasClass("ability_upgradable") || icon.BHasClass("ability_upgrade_available");
      if (isNext) icon.AddClass("build_suggestion");
      else icon.RemoveClass("build_suggestion");
      // The game may take the class away again, so the word "Next" does not depend on it.
      const sign = icon.FindChildrenWithClassTraverse("build_suggestion_container")[0];
      if (sign) sign.style.visibility = isBrawl ? (isNext && canTake ? "visible" : "collapse") : null;
    });
    skillsMarked = isBrawl;
    if (isBrawl) saySkills(`order=${order || "none"} taken=${taken.join("")} next=${next || "none"}`);
  }
  function saySkills(text) {
    if (text !== skillsSaid) log(`skills ${(skillsSaid = text)}`);
  }
  const TIERS = ["Tier0", "Tier1", "Tier2", "Tier3"];
  const tierOf = (panel) => TIERS.findIndex((name) => panel.BHasClass(name));
  /** The icon in a place of the row: the place itself, or a panel in it. */
  const iconOf = (slot) =>
    slot && [slot, ...slot.FindChildrenWithClassTraverse("ability_container")].find((panel) => tierOf(panel) >= 0);

  // ---- Timers

  const PLATE = { backgroundColor: "#15110fe0", borderRadius: "7px" };
  const FAST_S = 0.05;
  const isUp = (panel, name) => !!panel && panel.BHasClass(name);
  let boardHost = null;
  /** The class that opens the top-down scoreboard on Tab. It lives on TopBar or an ancestor around it. */
  function wantsScoreboard() {
    if (alive(boardHost) && boardHost.BHasClass("wants_scoreboard")) return true;
    let panel = hudPanel("TopBar");
    while (panel && !panel.BHasClass("wants_scoreboard")) panel = panel.GetParent();
    if (panel) boardHost = panel;
    return !!panel;
  }
  /** The scoreboard and the store cover the places of the timers. */
  const isCovered = () =>
    wantsScoreboard() || ["gShopOpen", "gScoreboardOpen"].some((name) => isUp(hudPanel("TopBar"), name));
  const objectivesHidden = (map) =>
    isCovered() ||
    ["gMinimapTargeting", "gDetailView", "gAbilityUpgradeMenu"].some((name) => isUp(map, name)) ||
    ["gStreetBrawl", "gDetailView"].some((name) => isUp(hudPanel("TopBar"), name));
  const minutes = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  const SOON_S = 20;
  const SIGNS_EVERY_MS = 2000;
  const EARLY_S = 300; // A first time shows up this long before, so the list stays short.
  /**
   * The rows from top to bottom: the picture of the game, its color, and the second of the match when it comes first.
   * The buffs of the bridges and the urn come again at a fixed time ("every"). The camps and boxes come back some time
   * after somebody cleared them, which the screen does not show. The game draws the time of the rift: about 11:00, and
   * then about 7 minutes ("again") after the last one is gone.
   * "zoom" is in percent: the pictures of the camps are mostly empty around the drawing.
   */
  const ROWS = [
    { key: "bridge", icon: "hud/modifiers/icon_powerup.vsvg", color: "#ffcc80", at: 300, every: 300 },
    { key: "boss", icon: "hud/icons/rejuvenator.vsvg", color: "#ffd34d" },
    { key: "rift", icon: "minimap/minimap_icon_koth.vsvg", color: "#99ffdd", at: 660, again: 420, isAbout: true },
    { key: "urn", icon: "minimap/soul_jar_marker_psd.vtex", zoom: 125, at: 600, every: 300 },
    { key: "small", icon: "minimap/neutral_small_psd.vtex", zoom: 250, at: 120 },
    { key: "medium", icon: "minimap/neutral_medium_psd.vtex", zoom: 230, at: 300 },
    { key: "large", icon: "minimap/neutral_large_psd.vtex", zoom: 190, at: 480 },
    { key: "sinners", icon: "minimap/neutral_vault_psd.vtex", zoom: 230, at: 480 },
    { key: "boxes", icon: "hud/icons/icon_treasure.vsvg", color: "#e9c46a", zoom: 86, at: 180 },
  ];
  /** Seconds until something of a row comes, or null when that is over or far away. */
  function leftOf({ at, every }, clock) {
    if (clock >= at) return every ? every - ((clock - at) % every) : null;
    return at - clock <= EARLY_S ? at - clock : null;
  }
  let bossSaid = "";
  /** The Mid Boss as the top bar of the game shows it: the time until he is back, or that he is there. */
  function bossNow() {
    const sign = hudPanel("RejuvenatorTimer");
    if (isUp(sign, "midboss_available")) return OPTIONS.objectives.up;
    const time = isUp(sign, "midboss_cooldown") ? plain(sign.FindChildTraverse("MidbossTimerLabel")) : "";
    if (/^\d+(?::\d{2})?$/.test(time)) return time;
    if (time && time !== bossSaid) log(`boss time not read: ${(bossSaid = time).slice(0, 40)}`);
    return "";
  }

  /**
   * What the minimap and the top bar draw while a rift or the urn is there. Only a sign that this match also showed as
   * off counts, because the game may keep a hidden or empty one there all the time.
   */
  const SIGNS = {
    rift: [({ on }) => on("capture_point").length > 0, ({ meter }) => isUp(meter, "koth_enabled")],
    urn: ["idol_spawn", "idol_dropping", "idol_return_friendly", "idol_return_enemy"].map(
      (name) =>
        ({ on }) =>
          on(name).length > 0,
    ),
  };
  let signs = { at: -Infinity, wasOff: {}, isOn: {}, next: {}, said: "" };
  function readSigns(clock) {
    if (Date.now() - signs.at < SIGNS_EVERY_MS) return;
    signs.at = Date.now();
    sayNotice(clock);
    const map = hudPanel("hud_minimap");
    const canvas = map && map.FindChildTraverse("canvas");
    if (!canvas) return saySigns(`unread map=${!!map}`, clock);
    const on = (name) =>
      canvas.FindChildrenWithClassTraverse(name).filter((mark) => mark.visible && mark.BHasClass("map_button"));
    const place = { on, meter: hudPanel("KothCashInMeter") };
    const line = Object.entries(SIGNS).map(([key, tests]) => {
      const now = tests.map((test) => test(place));
      const wasOff = (signs.wasOff[key] = now.map((isOn, i) => !isOn || !!(signs.wasOff[key] || [])[i]));
      const isOn = now.some((is, i) => is && wasOff[i]);
      if (signs.isOn[key] && !isOn) signs.next[key] = clock;
      signs.isOn[key] = isOn;
      return `${key}=${now.map(Number).join("")}`;
    });
    // Only the real game shows which of them it uses, and what the warning of a rift comes with.
    const warns = on("capture_point").some((mark) => mark.BHasClass("koth_warning"));
    saySigns(`${line.join(" ")} warning=${Number(warns)} meter=${Number(!!place.meter)}`, clock);
  }
  let noticeSaid = "";
  /** The notice of the game above the minimap has a title, a time and a state. What it says there is not known yet. */
  function sayNotice(clock) {
    const notice = hudPanel("MinimapNotice");
    if (!isUp(notice, "show")) return;
    const [title, time, status] = ["title", "time", "status"].map((part) =>
      plain(notice.FindChildrenWithClassTraverse(`minimap_notice_${part}`)[0]).slice(0, 40),
    );
    if (`${title}${status}` === noticeSaid) return;
    noticeSaid = `${title}${status}`;
    log(`notice title=${title} time=${time} status=${status} at=${clock}`);
  }
  function saySigns(text, clock) {
    if (text !== signs.said) log(`signs ${(signs.said = text)} at=${clock}`);
  }
  /** What a row says now. */
  function wordsOf(row, clock) {
    if (row.key === "boss") {
      const words = bossNow();
      return /^\d/.test(words) ? { words, left: secondsOf(words) } : { words };
    }
    if (signs.isOn[row.key]) return { words: OPTIONS.objectives.now, left: -1 };
    const ended = row.again ? signs.next[row.key] : undefined;
    const left = leftOf(ended === undefined ? row : { at: ended + row.again }, clock);
    return left === null ? { words: "" } : { words: `${row.isAbout ? "~" : ""}${minutes(left)}`, left };
  }

  let objectives = null;
  let objectivesHasRows = false;
  /** The time until the next objectives, at the left of the minimap. Only in a match of the normal map. */
  function showObjectives() {
    if (!OPTIONS.objectives) return;
    const clock = team.line ? readClock() : null;
    if (!team.line) signs = { at: -Infinity, wasOff: {}, isOn: {}, next: {}, said: "" };
    const map = hudPanel("minimap_persp");
    if (clock === null || !map || isUp(hudPanel("TopBar"), "gStreetBrawl")) {
      objectivesHasRows = false;
      if (alive(objectives)) objectives.visible = false;
      return;
    }
    if (objectivesHidden(map)) {
      if (alive(objectives)) objectives.visible = false;
      return;
    }
    readSigns(clock);
    // Another copy of this script may have made it.
    if (!alive(objectives)) {
      objectivesShape = null;
      objectives = map.GetParent().FindChildTraverse("HexedObjectives") || createObjectives(map);
    }
    const groups = groupsOf(clock);
    const shape = groups.map(({ rows }) => rows.map(({ key }) => key).join()).join("|");
    // The panels only change when something comes or goes. In between only the times do.
    if (shape !== objectivesShape) fillObjectives(groups);
    objectivesShape = shape;
    times.forEach((label, index) => {
      const { words, left } = groups[index];
      write(label, words);
      label.style.color = left < 0 ? COLORS.S : left <= SOON_S ? COLORS.B : index === 0 ? "#fff6e5" : FAR;
    });
    objectivesHasRows = groups.length > 0;
    objectives.visible = objectivesHasRows;
  }
  let objectivesShape = null;
  let times = [];
  const FAR = "#d7d0c2";
  const HUD_SHADOW = "0px 1px 3px 2.0 #000000cc";
  /** What comes next, from the first to the last. Things with the same time are together, under one number. */
  function groupsOf(clock) {
    const groups = [];
    for (const row of ROWS) {
      const { words, left = Infinity } = wordsOf(row, clock);
      if (!words) continue;
      // The time of the Mid Boss is the text of the game, which can be a second beside the others.
      const same = row.key !== "boss" && groups.find((group) => group.words === words && group.rows[0].key !== "boss");
      if (same) same.rows.push(row);
      else groups.push({ words, left, rows: [row] });
    }
    return groups.sort((a, b) => (a.left === b.left ? 0 : a.left - b.left));
  }
  function createObjectives(map) {
    return add("Panel", map.GetParent(), "HexedObjectives", {
      flowChildren: "down",
      horizontalAlign: "right",
      verticalAlign: "bottom",
      width: "fit-children",
      marginRight: "372px",
      marginBottom: "172px",
    });
  }
  function fillObjectives(groups) {
    for (const old of children(objectives)) {
      old.visible = false;
      old.DeleteAsync(0);
    }
    times = groups.map(({ rows }, index) => {
      const isNext = index === 0;
      const group = add("Panel", objectives, "", {
        flowChildren: "right",
        horizontalAlign: "right",
        width: "fit-children",
        padding: "3px 4px",
        ...(isNext ? {} : { marginTop: "3px" }),
      });
      const names = add("Panel", group, "", {
        flowChildren: "down",
        horizontalAlign: "right",
        width: "fit-children",
        verticalAlign: "middle",
      });
      for (const { key, icon, color, zoom = 100 } of rows) {
        const row = add("Panel", names, "", { flowChildren: "right", width: "fit-children", height: "22px" });
        add("Panel", row, "", {
          width: "18px",
          height: "18px",
          verticalAlign: "middle",
          backgroundImage: `url("s2r://panorama/images/${icon}")`,
          backgroundSize: `${zoom}% ${zoom}%`,
          backgroundPosition: "50% 50%",
          backgroundRepeat: "no-repeat",
          opacity: isNext ? "1" : "0.88",
          ...(color ? { washColor: color } : {}),
        });
        const name = {
          maxWidth: "120px",
          verticalAlign: "middle",
          marginLeft: "6px",
          fontFamily: "Radiance, Noto Sans, sans-serif",
          fontWeight: "semi-bold",
          fontSize: "14px",
          textOverflow: "shrink",
          textShadow: HUD_SHADOW,
          color: isNext ? "#fff6e5" : FAR,
        };
        write(text(row, name), OPTIONS.objectives[key]);
      }
      return text(group, {
        width: "52px",
        verticalAlign: "middle",
        marginLeft: "10px",
        textAlign: "right",
        textOverflow: "shrink",
        fontSize: isNext ? "22px" : "17px",
        fontStyle: "italic",
        textShadow: HUD_SHADOW,
      });
    });
  }

  let ults = { at: -Infinity, cards: [], isWhole: false };
  let ultsSaid = [];
  const ENEMY_LINES = 12;
  /**
   * The time until the ultimate of each player, under the sign of the game for it. It is the number that the game
   * writes on the icon of that ability. The icons of the other team are only read while the scoreboard shows them:
   * after that the clock goes on from the last number that the player could see.
   */
  function showUlts() {
    if (!OPTIONS.ults) return;
    if (!team.line) {
      for (const { sign } of ults.cards) if (alive(sign)) sign.visible = false;
      ultsSaid = [];
      ults = { at: -Infinity, cards: [], isWhole: false };
      return;
    }
    // Once every card is known, the search only comes back when one of them goes away.
    const isWhole = ults.isWhole && ults.cards.every(({ card, sign }) => alive(card) && alive(sign));
    if (!isWhole && Date.now() - ults.at >= FIND_AGAIN_MS) {
      const [own, other] = readSides() || [[], []];
      const all = [...own, ...other];
      const cards = all
        .map((card) =>
          ultOf(
            card,
            other.includes(card),
            ults.cards.find((known) => known.card === card),
          ),
        )
        .filter(Boolean);
      ults = { at: Date.now(), cards, isWhole: cards.length > 0 && cards.length === all.length };
      if (all.length > 0 && cards.length === 0) sayUlts("none", `without the icons, cards=${all.length}`);
    }
    const covered = isCovered();
    const top = isUp(hudPanel("TopBar"), "gStreetBrawl") ? "136px" : "151px";
    const isShown = wantsScoreboard();
    if (isShown) sayEnemies();
    const counts = { own: { read: 0, unread: 0, odd: "" }, enemy: { read: 0, unread: 0, odd: "" } };
    for (const ult of ults.cards) {
      const { card, icon, timer, src, sign, isEnemy } = ult;
      if (!alive(card) || !alive(sign)) continue;
      if (ults.top !== top) sign.style.marginTop = top;
      const isReady = isUp(card, "UltimateCooldownReady");
      const isWaiting = isUp(card, "UltimateUnlocked") && !isReady;
      const count = counts[isEnemy ? "enemy" : "own"];
      const hidden = covered || otherUlt(card);
      if (isUp(card, "UltimateUnlocked") && isReady) ult.until = 0;
      const native = isWaiting ? nativeUlt(card, src) : "";
      if (native) {
        count.read += 1;
        ult.until = Date.now() + Number(native) * 1000;
        write(sign, native);
        sign.visible = !hidden;
        continue;
      }
      if (!isShown) {
        const live = isEnemy || !alive(timer) || !alive(icon) ? "" : coolingTime(timer, icon, isReady);
        if (live) {
          counts.own.read += 1;
          ult.until = Date.now() + secondsOf(live) * 1000;
          write(sign, live.replace(/[.,]\d+$/, ""));
          sign.visible = !hidden;
          continue;
        }
        if (!isEnemy && isWaiting && ult.until <= Date.now()) {
          counts.own.unread += 1;
          counts.own.odd = counts.own.odd || (alive(timer) ? plain(timer) : "");
        }
        const left = Math.ceil((ult.until - Date.now()) / 1000);
        write(sign, left > 0 ? String(left) : "");
        sign.visible = left > 0 && !hidden;
        continue;
      }
      const time = alive(timer) && alive(icon) ? coolingTime(timer, icon, isReady) : "";
      if (time) count.read += 1;
      else if (isWaiting) {
        count.unread += 1;
        count.odd = count.odd || (alive(timer) ? plain(timer) : "");
      }
      ult.until = time ? Date.now() + secondsOf(time) * 1000 : 0;
      write(sign, time ? time.replace(/[.,]\d+$/, "") : "");
      sign.visible = !!time && !hidden;
    }
    ults.top = top;
    // Only the real game shows whether it writes the number of the others. Once for each answer is enough to know.
    for (const [side, { read, unread, odd }] of Object.entries(counts)) {
      const said = `${side} ${read > 0 ? "read" : "unread"}`;
      if (read + unread > 0) sayUlts(said, `${said} ${read}/${read + unread}${odd && ` text=${odd.slice(0, 40)}`}`);
    }
  }
  /** What the scoreboard has for the enemies, also when it is nothing. A few lines for each match. */
  function sayEnemies() {
    const enemies = ults.cards.filter(({ isEnemy, card }) => isEnemy && alive(card));
    const count = (test) => enemies.filter(test).length;
    const classes = ["UltimateUnlocked", "UltimateCooldownReady"].map((name) => count(({ card }) => isUp(card, name)));
    const cooling = count(({ icon }) => alive(icon) && isUp(icon, "cooling_down"));
    const numbers = count(
      ({ card, src, timer }) => !!nativeUlt(card, src) || (alive(timer) && /^\d/.test(plain(timer))),
    );
    const key = `enemies cards=${enemies.length} unlocked=${classes[0]} ready=${classes[1]} cooling=${cooling} numbers=${numbers}`;
    if (ultsSaid.filter((said) => said.startsWith("enemies")).length >= ENEMY_LINES) return;
    const first = enemies[0];
    const sample = first
      ? (nativeUlt(first.card, first.src) || (alive(first.timer) ? plain(first.timer) : "")).slice(0, 20)
      : "";
    const isOpen = Number(isUp(hudPanel("TopBar"), "gScoreboardOpen"));
    sayUlts(key, `${key} open=${isOpen} text=${sample}`);
  }
  function sayUlts(key, words) {
    if (ultsSaid.includes(key)) return;
    ultsSaid.push(key);
    log(`ults ${words}`);
  }
  const positiveInt = (raw) => (/^[1-9]\d*$/.test(raw) ? raw : "");
  /** Deadlock populates {i:ult_cooldown} on every TopBar player card (allies and enemies). */
  function nativeUlt(card, src) {
    const bound = alive(src) ? positiveInt(plain(src)) : "";
    if (bound) return bound;
    if (typeof $.Localize === "function") {
      const text = safely(() => String($.Localize("{i:ult_cooldown}", card) || "").trim())();
      if (text) return positiveInt(text);
    }
    return "";
  }
  /** Another HUD mod (e.g. HUD++) is already drawing an ultimate countdown on this portrait. */
  const otherUlt = (card) => plain(card.FindChildTraverse("CMUltCd")) !== "";
  function coolingTime(timer, icon, isReady) {
    if (isReady) return "";
    // The class is on the icon or on a panel between it and the number.
    let panel = timer;
    while (panel && panel !== icon && !panel.BHasClass("cooling_down")) panel = panel.GetParent();
    const time = isUp(panel, "cooling_down") ? plain(timer) : "";
    return /^\d+(?:[:.,]\d+)?$/.test(time) ? time : "";
  }
  /** "121", "4.6" or "1:05". */
  const secondsOf = (time) =>
    time.includes(":")
      ? time.split(":").reduce((sum, part) => sum * 60 + Number(part), 0)
      : Number(time.replace(",", "."));
  function ultOf(card, isEnemy, known) {
    const place = card.FindChildTraverse("PlayerDetailsContainer");
    if (!place) return null;
    const icon = card.FindChildTraverse("AbilityButton4");
    const timer = icon && icon.FindChildrenWithClassTraverse("cooldown_timer")[0];
    const src =
      card.FindChildTraverse("HexedUltSrc") ||
      add("Label", card, "HexedUltSrc", { visibility: "collapse" }, { text: "{i:ult_cooldown}" });
    const style = {
      horizontalAlign: "center",
      fontSize: "17px",
      fontStyle: "italic",
      color: "#fff6e5",
      textShadow: HUD_SHADOW,
    };
    const sign = place.FindChildTraverse("HexedUlt") || text(place, style, "HexedUlt");
    return { card, icon, timer, src, sign, isEnemy, until: known ? known.until : 0 };
  }

  // ---- Loop

  /** A build is selected, so the page is ready, and nothing failed at the start of this match. */
  const mayBeEarly = (clock) =>
    clock < EARLY_UNTIL_S &&
    selected() !== "" &&
    Date.now() - Number(root().GetAttributeString("hexed_early", "0")) >= EARLY_AGAIN_MS;

  /** One request per opening of the store, repeated until the code arrives. At the start also with the store closed. */
  let request = null;
  function ask(clock) {
    const closed = !isOpen();
    if (refusedWith && isOpen() && !isEditing() && selected() && selected() !== refusedWith) {
      refusedWith = "";
      tries = 0;
      request = null;
    }
    if (!team.line || (closed ? !mayBeEarly(clock) : tries >= MAX_TRIES)) {
      request = null;
      return;
    }
    if (!request) request = { since: Date.now(), said: 0, before: clipboard(), over: false, closed };
    if (request.over || isEditing()) return;
    if (Date.now() - request.since > GIVE_UP_MS) {
      request.over = true;
      return;
    }
    const code = clipboard();
    const name = code === request.before ? "" : matchIn(code);
    if (name) {
      request.over = true;
      wanted = name;
      importBuild();
    } else if (Date.now() - request.said >= WANT_EVERY_MS) {
      request.said = Date.now();
      log(closed ? "want early" : "want match");
    }
  }

  /**
   * Outside a match the app may have bases of another rank for the hero of the open store. It only answers in the
   * Hideout, and only after the player changed the rank. The player's own card says which hero it is.
   */
  let baseRequest = null;
  function askBase() {
    if (team.line || !isOpen()) return void (baseRequest = null);
    if (isEditing()) return;
    if (!baseRequest) baseRequest = { since: Date.now(), said: 0, before: clipboard() };
    if (Date.now() - baseRequest.since > GIVE_UP_MS) return;
    const bar = hudPanel("TopBar");
    const card = bar && bar.FindChildrenWithClassTraverse("LocalPlayer")[0];
    const hero = (card && heroOf(card)) || "?";
    const code = clipboard();
    const name = code === baseRequest.before ? "" : baseIn(code, hero);
    if (name) {
      wanted = name;
      isSure = hero !== "?";
      importBuild(true);
    } else if (Date.now() - baseRequest.said >= WANT_EVERY_MS) {
      baseRequest.said = Date.now();
      log(`want base ${hero}`);
    }
  }

  let seen = ""; // Build that was selected at the last look, while the store stays open.
  /**
   * The player picked a base of Hexed in the store: the same as a choice in the app. Only a change that happens here
   * counts. What was already selected can be older than the last choice in the app, and an import also selects builds.
   */
  function readChoice() {
    if (!team.line || !isOpen()) return void (seen = "");
    const name = isEditing() ? "" : selected();
    if (!name || name === seen) return;
    if (seen && isOurs(name) && !MATCH_BUILD.test(name)) {
      log(`chose ${encodeURIComponent(name)}`);
      tries = 0;
      request = null; // Asks again, also after it gave up in this opening.
    }
    seen = name;
  }

  // ---- Match counters HUD (docked cleanly in the right gutter while the shop is open)

  const SLOT_COLOR = { w: "#ffa41f", v: "#6be82f", s: "#b66dff" };
  const SLOT_BG = { w: "#3a250bcc", v: "#16340ecc", s: "#2a1640cc" };
  const TAG_COLOR = { S: "#ff7276", L: "#4de2ff", M: "#ffd24d", C: "#c6bedb" };
  const TAG_BG = { S: "#ff303833", L: "#2fd6ff29", M: "#ffc21f29", C: "#b5aec426" };
  let countersPanel = null;
  let countersShape = "";
  let countersCount = 0;

  /** Strips parenthetical sample numbers like "(26,042 matches)" when falling back to a build annotation. */
  function cleanNote(note) {
    return String(note || "")
      .replace(/\s*\([^)]*\d+[^)]*\)/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  function createCounters() {
    return add("Panel", root(), "HexedCounters", {
      flowChildren: "down",
      horizontalAlign: "right",
      verticalAlign: "top",
      width: "164px",
      marginTop: "40px",
      marginRight: "4px",
      padding: "0px 0px 7px 0px",
      backgroundColor: "#131117f2",
      border: "1px solid #ffffff1c",
      borderRadius: "8px",
      boxShadow: "0px 8px 24px 0px #000000aa",
    });
  }
  function fillCounters(list) {
    for (const old of children(countersPanel)) {
      old.visible = false;
      old.DeleteAsync(0);
    }
    add("Panel", countersPanel, "", { width: "100%", height: "3px", backgroundColor: "#ff3038" });
    const header = add("Panel", countersPanel, "", {
      flowChildren: "right",
      width: "100%",
      padding: "7px 8px 4px 8px",
    });
    write(
      text(header, {
        width: "fill-parent-flow( 1.0 )",
        verticalAlign: "middle",
        fontSize: "12px",
        color: "#f7ebd2",
        textTransform: "uppercase",
        textOverflow: "shrink",
      }),
      OPTIONS.counters.title,
    );
    const badge = add("Panel", header, "", {
      verticalAlign: "middle",
      marginLeft: "4px",
      padding: "1px 5px",
      borderRadius: "4px",
      backgroundColor: "#ff303830",
      border: "1px solid #ff303880",
    });
    write(
      text(badge, {
        fontFamily: "Radiance, Noto Sans, sans-serif",
        fontWeight: "bold",
        fontSize: "10px",
        color: "#ff8589",
      }),
      String(list.length),
    );
    for (const { id, kind, vs, note } of list) {
      const info = OPTIONS.counters.items[String(id)];
      if (!info) continue;
      const [name, slot, cost, icon = "", tip = ""] = info;
      const accent = SLOT_COLOR[slot] || "#b5aec4";
      const card = add("Panel", countersPanel, "", {
        flowChildren: "down",
        width: "100%",
        margin: "5px 6px 0px 6px",
        padding: "6px 7px",
        borderRadius: "6px",
        backgroundColor: "#1d1a24ee",
        border: "1px solid #ffffff14",
        borderLeft: `3px solid ${accent}`,
      });
      const top = add("Panel", card, "", { flowChildren: "right", width: "100%" });
      const frame = add("Panel", top, "", {
        width: "36px",
        height: "36px",
        verticalAlign: "top",
        borderRadius: "5px",
        backgroundColor: SLOT_BG[slot] || "#24212ccc",
        border: `1.5px solid ${accent}`,
      });
      if (icon) {
        add("Panel", frame, "", {
          width: "100%",
          height: "100%",
          backgroundImage: `url("s2r://panorama/images/${icon}")`,
          backgroundSize: "100% 100%",
          backgroundPosition: "50% 50%",
          backgroundRepeat: "no-repeat",
        });
      }
      const meta = add("Panel", top, "", {
        flowChildren: "down",
        width: "fill-parent-flow( 1.0 )",
        marginLeft: "7px",
        verticalAlign: "middle",
      });
      write(
        text(meta, {
          width: "100%",
          fontSize: "12px",
          lineHeight: "14px",
          color: "#fff6e5",
          whiteSpace: "normal",
        }),
        name,
      );
      const sub = add("Panel", meta, "", { flowChildren: "right", width: "100%", marginTop: "3px" });
      const tag = OPTIONS.counters.tags[kind];
      if (tag) {
        const pill = add("Panel", sub, "", {
          verticalAlign: "middle",
          padding: "1px 4px",
          borderRadius: "3px",
          backgroundColor: TAG_BG[kind] || "#b5aec426",
        });
        write(
          text(pill, {
            fontFamily: "Radiance, Noto Sans, sans-serif",
            fontWeight: "bold",
            fontSize: "10px",
            color: TAG_COLOR[kind] || "#d7d0c2",
          }),
          tag,
        );
      }
      if (cost > 0) {
        write(
          text(sub, {
            fontFamily: "Radiance, Noto Sans, sans-serif",
            fontWeight: "semi-bold",
            fontSize: "10px",
            color: "#98e8c1",
            marginLeft: tag ? "5px" : "0px",
            verticalAlign: "middle",
          }),
          String(cost),
        );
      }
      if (vs) {
        write(
          text(card, {
            width: "100%",
            marginTop: "5px",
            fontFamily: "Radiance, Noto Sans, sans-serif",
            fontWeight: "bold",
            fontSize: "11px",
            lineHeight: "13px",
            color: "#ffd98a",
            whiteSpace: "normal",
          }),
          `vs ${vs.replace(/,/g, ", ")}`,
        );
      }
      const desc = tip || cleanNote(note);
      if (desc) {
        write(
          text(card, {
            width: "100%",
            marginTop: "3px",
            fontFamily: "Radiance, Noto Sans, sans-serif",
            fontWeight: "normal",
            fontSize: "11px",
            lineHeight: "13px",
            color: "#cfc9be",
            whiteSpace: "normal",
          }),
          desc,
        );
      }
    }
  }
  function showCounters() {
    if (!OPTIONS.counters) return;
    if (!team.line) {
      countersCount = 0;
      if (alive(countersPanel)) countersPanel.visible = false;
      return;
    }
    const raw = root().GetAttributeString("hexed_counters", "");
    if (!alive(countersPanel)) {
      countersShape = "";
      countersPanel = root().FindChildTraverse("HexedCounters") || createCounters();
    }
    if (raw !== countersShape) {
      let list = [];
      try {
        list = raw ? JSON.parse(raw) : [];
      } catch {
        list = [];
      }
      const valid = Array.isArray(list) ? list.filter(({ id }) => !!OPTIONS.counters.items[String(id)]) : [];
      countersCount = valid.length;
      if (countersCount > 0) fillCounters(valid);
      countersShape = raw;
    }
    countersPanel.visible = countersCount > 0 && isOpen() && !isEditing();
  }

  let lastClock = null;
  function tick() {
    if (!alive(here)) return;
    later(TICK_S, tick);
    if (!isOwner()) return;
    safely(markOffers)();
    safely(markSkills)();
    safely(showObjectives)();
    safely(showUlts)();
    safely(showCounters)();
    safely(readParty)();
    if (busySince) seen = "";
    // Also during an import: a store that opened again by its end is another opening, with a request of its own.
    if (request && request.closed === isOpen()) request = null;
    if (busySince && Date.now() - busySince < IMPORT_MS) return;
    if (busySince) finish("it took too long");
    if (owed && isOpen() && !isEditing()) return repay();
    const clock = readClock();
    if (clock === null) return askBase();
    // The clock only goes back when another match starts.
    if (lastClock !== null && clock < lastClock - 3) {
      team = { line: "", seen: "", at: 0, done: false };
      tries = 0;
      request = null;
      seen = refusedWith = "";
      soulsRound = -1;
      root().SetAttributeString("hexed_queue", "");
      root().SetAttributeString("hexed_counters", "");
    }
    lastClock = clock;
    readTeams(clock);
    readSouls(clock);
    readChoice();
    askBase();
    if (!busySince) ask(clock);
    queueLater();
  }

  let hudWasHidden = false;
  let ultsWereHidden = false;
  let boardWasShown = false;
  let countersWereShown = false;
  /** Lightweight 50 ms check so Tab/Shop/Map hide and reappear instantly, and quick Tab taps still read ults. */
  function watchHud() {
    if (!alive(here)) return;
    later(FAST_S, watchHud);
    if (!team.line || !isOwner()) return;
    const map = hudPanel("minimap_persp");
    const hidden = !map || objectivesHidden(map);
    if (hidden !== hudWasHidden) {
      hudWasHidden = hidden;
      if (alive(objectives)) objectives.visible = !hidden && objectivesHasRows;
    }
    const ultsHidden = isCovered();
    if (ultsHidden !== ultsWereHidden) {
      ultsWereHidden = ultsHidden;
      if (ults.cards.length > 0) safely(showUlts)();
    }
    const shown = wantsScoreboard();
    if (shown && !boardWasShown && OPTIONS.ults) safely(showUlts)();
    boardWasShown = shown;
    if (OPTIONS.counters) {
      const wantCounters = countersCount > 0 && isOpen() && !isEditing();
      if (wantCounters !== countersWereShown) {
        countersWereShown = wantCounters;
        if (alive(countersPanel)) countersPanel.visible = wantCounters;
      }
    }
  }

  log("v__VERSION__ loaded");
  safely(tick)();
  if (OPTIONS.objectives || OPTIONS.ults || OPTIONS.counters) later(FAST_S, watchHud);
})();
