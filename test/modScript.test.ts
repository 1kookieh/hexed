/** Runs the script of the mod on a small imitation of Panorama. It proves the logic, not that the game behaves like this. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, test } from "vitest";
import { decodeBuildCode, encodeBuildCode } from "../src/core/buildCode.ts";
import { type LogEvent, parseLogLine } from "../src/core/logParser.ts";

const source = readFileSync("mod/match_build.js", "utf8").replace("__VERSION__", "1.2.3");
const LABELS = {
  items: { "snow day": 501, "yule log": 502, "dia de neve": 501, ember: 503 },
  heroes: { haze: 16 },
  marks: { 16: { 501: ["S", 12, 56], 502: ["", 0, null], 503: ["A", 40, 52] } },
  words: { picked: "picked", won: "won" },
};
const code = (name: string): string =>
  encodeBuildCode({ heroId: 16, name, language: 0, categories: [], abilitySteps: [] });

class Panel {
  children: Panel[] = [];
  parent: Panel | null = null;
  visible = true;
  text = "";
  heroid = 0;
  style: Record<string, string | undefined> = {};
  hittest = true;
  classes: Set<string>;
  attributes = new Map<string, string>();
  constructor(
    readonly id = "",
    classes = "",
    readonly paneltype = "Panel",
  ) {
    this.classes = new Set(classes.split(" "));
  }
  add(...panels: Panel[]): this {
    for (const panel of panels) panel.parent = this;
    this.children.push(...panels);
    return this;
  }
  GetParent = (): Panel | null => this.parent;
  GetChildCount = (): number => this.children.length;
  GetChild = (index: number): Panel | undefined => this.children[index];
  IsValid = (): boolean => true;
  BHasClass = (name: string): boolean => this.classes.has(name);
  GetAttributeString = (key: string, other: string): string => this.attributes.get(key) ?? other;
  SetAttributeString = (key: string, value: string): unknown => this.attributes.set(key, value);
  DeleteAsync = (): void => {
    if (this.parent) this.parent.children = this.parent.children.filter((panel) => panel !== this);
  };
  all = (): Panel[] => this.children.flatMap((panel) => [panel, ...panel.all()]);
  FindChildTraverse = (id: string): Panel | null => this.all().find((panel) => panel.id === id) ?? null;
  FindChildrenWithClassTraverse = (name: string): Panel[] => this.all().filter((panel) => panel.classes.has(name));
}
const label = (text: string, classes = ""): Panel => Object.assign(new Panel("", classes, "Label"), { text });

/** The parts of the HUD that the script reads, with the store events that it fires. */
function game(
  options: {
    builds?: string[];
    /** The first of "builds" without it. */
    selected?: string;
    refuses?: boolean;
    me?: "TeamFriendly" | "TeamEnemy";
    labels?: boolean;
    hero?: number;
    /** Clicks in the list of builds that the game ignores. */
    deaf?: number;
  } = {},
) {
  let now = 1_000_000;
  const timers: { at: number; work: () => void }[] = [];
  const lines: string[] = [];
  const fired: string[] = [];
  const saved = options.builds ?? [];
  let clipboard = "text of the player";
  let deaf = options.deaf ?? 0;

  const clock = Object.assign(new Panel("GameTime"), { text: "0:05" });
  const card = (hero: number, isMe = false): Panel =>
    new Panel("", isMe ? "LocalPlayer" : "").add(
      Object.assign(new Panel("HeroBadge"), { heroid: hero }),
      new Panel("PlayerNameNWContainer").add(new Panel().add(label("secret player"), label("Hero"))),
    );
  const side = (id: string, cards: Panel[]): Panel => new Panel(id).add(new Panel("PlayersContainer").add(...cards));
  const mine = [card(options.hero ?? 16, true), ...[1, 2, 3, 4, 5].map((hero) => card(hero))];
  const theirs = [11, 12, 13, 14, 15, 17].map((hero) => card(hero));
  const top = new Panel("TopBar").add(
    side("TeamFriendly", options.me === "TeamEnemy" ? theirs : mine),
    side("TeamEnemy", options.me === "TeamEnemy" ? mine : theirs),
  );

  const selected = label(options.selected ?? saved[0] ?? "", "SelectedBuildName");
  const list = Object.assign(new Panel("FavoriteBuildList"), { visible: false });
  const queue = new Panel("QuickbuyQueue");
  const store = new Panel("", "shopModsBuild").add(
    new Panel("CategoryContainer"),
    new Panel("SelectedBuildOuter").add(selected),
    new Panel("ControlButtons").add(
      Object.assign(new Panel("PasteFromClipboardButton"), { visible: false }),
      new Panel("EditHeroBuildButton"),
      new Panel("AddToQueueButton"),
    ),
    list,
  );
  const shop = new Panel("Shop").add(store);
  const draftScreen = new Panel("ItemDraft");
  const members = new Panel("PartyMembersList");
  const self = new Panel("LocalPlayer", "PartyMember");
  const party = new Panel("CitadelParty").add(new Panel("", "PartyList").add(members, self));
  new Panel("Hud").add(draftScreen, clock, top, shop, queue, party);

  let draft: string | null = null;
  let before = "";
  let edited = ""; // The build that is open in the editor. A pasted code also gives it its name.
  const events: Record<string, (panel: Panel) => void> = {
    TextEntryInsertFromClipboard: (panel) => (panel.text = clipboard),
    CitadelHudHeroBuildsToggleFavoriteSelector() {
      list.visible = !list.visible;
      list.children = [];
      for (const name of saved)
        list.add(new Panel("", "FavoriteBuildEntryContainer").add(label(name, "FavoriteBuildEntryLabel")));
    },
    Activated(panel) {
      if (deaf > 0) deaf--;
      else selected.text = panel.children[0]?.text ?? "";
    },
    CitadelHudHeroBuildsEditSelectedBuild: () => (draft = edited = selected.text),
    CitadelHudHeroBuildsCreateNewBuild() {
      before = selected.text;
      draft = edited = "";
      selected.text = "New build";
    },
    CitadelHudHeroBuildsPasteBuildFromClipboard() {
      // The game takes the name from the code on the clipboard, and refuses what is not a build.
      const pasted = nameOf(clipboard);
      if (options.refuses || !pasted) return;
      draft = pasted;
      selected.text = draft;
      shop.classes.add("PasteToast");
    },
    CitadelHudHeroBuildsSaveEdits() {
      if (draft && saved.includes(edited)) saved[saved.indexOf(edited)] = draft;
      else if (draft && !saved.includes(draft)) saved.push(draft);
      draft = null;
    },
    CitadelHudHeroBuildsDiscardEdits: () => undefined,
    CitadelHudHeroBuildsDiscardEditsConfirmed() {
      draft = null;
      if (!saved.includes(selected.text)) selected.text = before; // A new build is gone with its edits.
    },
    CitadelHudHeroBuildsQuickbuyQueueFullBuild: () => queue.add(new Panel()),
  };
  const $ = {
    Msg: (text: string) => lines.push(`12/23 21:00:00 [PanoramaScript] ${text}`),
    Schedule: (seconds: number, work: () => void) => timers.push({ at: now + seconds * 1000, work }),
    GetContextPanel: () => store,
    CreatePanel(type: string, parent: Panel, id: string) {
      const panel = new Panel(id, "", type);
      parent.add(panel);
      return panel;
    },
    DispatchEvent(event: string, panel: Panel) {
      if (event.startsWith("CitadelHud")) fired.push(event.replace("CitadelHudHeroBuilds", ""));
      const work = events[event];
      if (!work) throw new Error(`Unknown event ${event}`);
      work(panel);
      shop.classes.delete("gEditingBuilds");
      if (draft !== null) shop.classes.add("gEditingBuilds");
    },
  };
  const code = source.replace("__LABELS__", options.labels ? JSON.stringify(LABELS) : "null");
  vm.runInNewContext(code, {
    $,
    Date: { now: () => now },
  });
  return {
    lines,
    fired,
    saved,
    selectedName: () => selected.text,
    queue,
    clock,
    draftScreen,
    members,
    self,
    /** Without the party, which has a test of its own. */
    events: (): LogEvent[] =>
      lines.flatMap((line) => parseLogLine(line) ?? []).filter(({ type }) => type !== "party-size"),
    sizes: () =>
      lines.flatMap((line) => {
        const event = parseLogLine(line);
        return event?.type === "party-size" ? [event.size] : [];
      }),
    openShop: (on: boolean) => (on ? shop.classes.add("gShopOpen") : shop.classes.delete("gShopOpen")),
    copy: (text: string) => (clipboard = text),
    run(seconds: number) {
      const end = now + seconds * 1000;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const [next] = timers;
        if (!next || next.at > end) break;
        timers.shift();
        now = next.at;
        next.work();
      }
      now = end;
    },
  };
}
/** Name of the build inside a code, or nothing when the text is not a build. */
const nameOf = (text: string): string => {
  try {
    return decodeBuildCode(text).name;
  } catch {
    return "";
  }
};
const typesOf = (events: LogEvent[]): string[] => events.map(({ type }) => type);

test("tells the teams once they are stable, without the names of the players", () => {
  for (const me of ["TeamFriendly", "TeamEnemy"] as const) {
    const hud = game({ me });
    hud.run(5);
    expect(hud.events()).toEqual([
      { type: "mod-loaded", version: "1.2.3" },
      { type: "team", me: "16", enemies: ["11", "12", "13", "14", "15", "17"], laneEnemies: [], total: 12 },
    ]);
    expect(hud.lines.join()).not.toContain("secret");
  }
});

test("creates the match build, saves it and fills an empty Quick Buy", () => {
  const hud = game({ builds: ["Sample Base Gun | Hexed"] });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  expect(typesOf(hud.events())).toContain("want-match");
  // Something else in the clipboard is not for us.
  hud.copy(code("A build of somebody"));
  hud.run(3);
  expect(hud.fired).toEqual([]);
  hud.copy(code("Sample Match Gun | Hexed"));
  hud.run(8);
  expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([
    { type: "import-done", ok: true, reason: "" },
  ]);
  expect(hud.fired).toEqual([
    "ToggleFavoriteSelector",
    "ToggleFavoriteSelector",
    "CreateNewBuild",
    "PasteBuildFromClipboard",
    "SaveEdits",
    "QuickbuyQueueFullBuild",
  ]);
  expect(hud.saved).toEqual(["Sample Base Gun | Hexed", "Sample Match Gun | Hexed"]);
  expect(hud.selectedName()).toBe("Sample Match Gun | Hexed");
  expect(hud.queue.GetChildCount()).toBe(1);
});

test("edits the match build that is already there, and never another one", () => {
  const hud = game({ builds: ["My own build", "Sample Match Gun | Hexed"] });
  hud.queue.add(new Panel());
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code("Sample Match Gun | Hexed"));
  hud.run(8);
  expect(hud.fired).toContain("EditSelectedBuild");
  expect(hud.fired).not.toContain("CreateNewBuild");
  expect(hud.fired).not.toContain("QuickbuyQueueFullBuild");
  expect(hud.saved).toHaveLength(2);
});

test("a build with the name of an older version is edited, and keeps its place with the new name", () => {
  const [old, now] = ["Sample Match Gun | Hexed", "« SAMPLE » Match Gun | Hexed"] as const;
  for (const [before, name] of [
    [old, now],
    [now, now],
    [now, old],
  ] as const) {
    const hud = game({ builds: ["My own build", before] });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(name));
    hud.run(8);
    expect(hud.fired).not.toContain("CreateNewBuild");
    expect(hud.saved).toEqual(["My own build", name]);
    expect(hud.selectedName()).toBe("My own build");
  }
  // The base with the new name gives its place to the match build of its style.
  const hud = game({ builds: ["« SAMPLE » Base Gun | Hexed"] });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code(now));
  hud.run(8);
  expect(hud.selectedName()).toBe(now);
  expect(hud.queue.GetChildCount()).toBe(1);
});

test("styled UTF-8 build names distinguish two builds of the same style", () => {
  const base1 = "✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed";
  const match1 = "✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed";
  const match2 = "✧ Guided Owl Grey Talon ❖ SPIRIT · Match | Hexed";
  const hud = game({ builds: [base1, match1, match2] });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code(match2));
  hud.run(8);
  expect(hud.fired).toContain("EditSelectedBuild");
  expect(hud.saved).toEqual([base1, match1, match2]);
  // Player had base1 selected, so pasting match2 gives base1 back.
  expect(hud.selectedName()).toBe(base1);
  // Now paste match1: player had base1 selected, so match1 stays selected and queued.
  hud.copy(code(match1));
  hud.run(8);
  expect(hud.selectedName()).toBe(match1);
  expect(hud.queue.GetChildCount()).toBe(1);
});

test("a match build of every style goes in, and takes the place of its base", () => {
  for (const badge of ["◎ GUN", "❖ SPIRIT", "◈ MELEE", "■ TANK", "✚ SUPPORT"]) {
    const [base, match] = [`✦ Sample ${badge} | Hexed`, `✦ Sample ${badge} · Match | Hexed`];
    const hud = game({ builds: [base, match] });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(match));
    hud.run(8);
    expect(hud.fired).toContain("EditSelectedBuild");
    expect(hud.saved).toEqual([base, match]);
    expect(hud.selectedName()).toBe(match);
  }
});

test("a match build with another ability since the last installation is edited, unless it is not clear which one", () => {
  const paste = (builds: string[], name: string) => {
    const hud = game({ builds });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(name));
    hud.run(8);
    return hud;
  };
  const [base, old, now] = [
    "✦ One Hero ◎ GUN | Hexed",
    "✦ One Hero ◎ GUN · Match | Hexed",
    "✦ Two Hero ◎ GUN · Match | Hexed",
  ];
  const other = "✧ Three Hero ◎ GUN · Match | Hexed";
  const hud = paste([base, old, other], now);
  expect(hud.saved).toEqual([base, now, other]);
  // The player had the base of the build that just changed its name.
  expect(hud.selectedName()).toBe(now);
  const two = [other, "✧ Four Hero ◎ GUN · Match | Hexed"];
  expect(paste([...two], "✧ Five Hero ◎ GUN · Match | Hexed").saved).toEqual([
    ...two,
    "✧ Five Hero ◎ GUN · Match | Hexed",
  ]);
});

test("a refused build closes the editor, says why, and stops after three tries in the match", () => {
  const hud = game({ refuses: true });
  hud.run(3);
  for (let opening = 0; opening < 6; opening++) {
    hud.copy("text of the player");
    hud.openShop(true);
    hud.run(1);
    hud.copy(code("Sample Match Gun | Hexed"));
    hud.run(12);
    hud.openShop(false);
    hud.run(2);
  }
  const done = hud.events().filter(({ type }) => type === "import-done");
  expect(done).toEqual(Array(3).fill({ type: "import-done", ok: false, reason: "the game did not accept the build" }));
  expect(hud.fired).not.toContain("SaveEdits");
  expect(hud.fired.filter((event) => event === "DiscardEditsConfirmed")).toHaveLength(3);
  // Another match starts from zero.
  hud.clock.text = "-0:10";
  hud.run(1);
  hud.clock.text = "0:05";
  hud.run(3);
  hud.copy("text of the player");
  hud.openShop(true);
  hud.run(1);
  expect(typesOf(hud.events()).at(-1)).toBe("want-match");
});

test("one broken round does not stop the script, and is told once", () => {
  const hud = game();
  Object.defineProperty(hud.clock, "text", {
    configurable: true,
    get() {
      throw new Error("The panel is gone");
    },
  });
  hud.run(5);
  Object.defineProperty(hud.clock, "text", { value: "0:09" });
  hud.run(10);
  expect(hud.lines.filter((line) => line.includes("error"))).toHaveLength(1);
  expect(typesOf(hud.events())).toContain("team");
});

test.each(["Gun", "Spirit"])(
  "two builds come in one shop opening, and the base of %s gives its place to its match build",
  (style) => {
    const first = "Sample Match Gun | Hexed";
    const second = "Sample Match Spirit | Hexed";
    const base = `Sample Base ${style} | Hexed`;
    // The match build of the other language is the same build: the game takes the new name from the code.
    const hud = game({ builds: [base] });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(first));
    hud.run(8);
    expect(typesOf(hud.events()).filter((type) => type === "import-done")).toHaveLength(1);
    // The first build is in; the mod asks again for the second one in the same opening.
    hud.copy(code(second));
    hud.run(8);
    expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([
      { type: "import-done", ok: true, reason: "" },
      { type: "import-done", ok: true, reason: "" },
    ]);
    expect(typesOf(hud.events())).toContain("want-match");
    expect(hud.saved).toEqual([base, first, second]);
    expect(hud.selectedName()).toBe(`Sample Match ${style} | Hexed`);
    expect(hud.fired.filter((event) => event === "QuickbuyQueueFullBuild")).toHaveLength(1);
    expect(hud.queue.GetChildCount()).toBe(1);
  },
);

test("the build of the player stays selected, and Quick Buy stays empty, unless it is one of ours", () => {
  const [first, second] = ["Sample Match Gun | Hexed", "Sample Match Spirit | Hexed"] as const;
  const importBoth = (builds: string[], refuses = false) => {
    const hud = game({ builds, refuses });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    for (const name of [first, second]) {
      hud.copy(code(name));
      hud.run(8);
    }
    return hud;
  };
  const own = importBoth(["My own build", "Another"]);
  expect(own.events().filter(({ type }) => type === "import-done")).toHaveLength(2);
  expect(own.saved).toEqual(["My own build", "Another", first, second]);
  expect(own.selectedName()).toBe("My own build");
  expect(own.queue.GetChildCount()).toBe(0);
  // The player had the match build selected: it stays, with the new items in Quick Buy.
  const chosen = importBoth([second, "My own build"]);
  expect(chosen.selectedName()).toBe(second);
  expect(chosen.queue.GetChildCount()).toBe(1);
  // An import that the game refuses gives the build back too, also the base.
  expect(importBoth(["Sample Base Gun | Hexed"], true).selectedName()).toBe("Sample Base Gun | Hexed");
  const refused = importBoth(["My own build", first], true);
  expect(refused.saved).toHaveLength(2);
  expect(refused.selectedName()).toBe("My own build");
  expect(refused.events().filter(({ type }) => type === "import-done")).toHaveLength(1);
});

test("a build of the player that could not be selected again comes back a moment later", () => {
  const hud = game({ builds: ["My own build"], deaf: 3 });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code("Sample Match Gun | Hexed"));
  hud.run(12);
  expect(hud.selectedName()).toBe("My own build");
  expect(hud.events().filter(({ type }) => type === "import-done")).toHaveLength(1);
  expect(hud.queue.GetChildCount()).toBe(0);
});

test("a build of the player that is not in the list is never left", () => {
  const hud = game({ builds: ["Another"], selected: "Build of a streamer" });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code("Sample Match Gun | Hexed"));
  hud.run(8);
  expect(hud.selectedName()).toBe("Build of a streamer");
  expect(hud.saved).toEqual(["Another"]);
  expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([
    { type: "import-done", ok: false, reason: "the build of the player is not in the list" },
  ]);
});

/** A card as in citadel_item_draft_option.vxml of the game. */
const offer = (name: string): Panel =>
  new Panel("DraftOption1", "DraftOption").add(
    new Panel("IconContainer"),
    Object.assign(new Panel("ItemName", "", "Label"), { text: name }),
    Object.assign(new Panel("RareIndicator", "", "Label"), { text: "Rare" }),
  );
const rename = (card: Panel, text: string): unknown =>
  Object.assign(card.FindChildTraverse("ItemName") ?? {}, { text });
const tagOf = (card: Panel): string[] | null => {
  const tag = card.FindChildTraverse("HexedOffer");
  const texts = (panel: Panel): string[] =>
    panel.visible ? [...(panel.text ? [panel.text] : []), ...panel.children.flatMap(texts)] : [];
  return tag?.visible ? texts(tag) : null;
};

test("counts the party on the screen, without free places, invitations or names", () => {
  const hud = game();
  hud.run(3);
  // The panel is there, and the game has not filled it yet. That is not a party of one.
  expect(hud.sizes()).toEqual([null]);
  hud.self.classes.add("FullMember");
  const place = (state = "FullMember") => new Panel("", `PartyMember ${state}`).add(label("secret player"));
  const [friend, invited] = [place(), place("Invited")];
  hud.members.add(friend, invited, place("Empty"), place("Empty"), place("Empty"));
  hud.run(3);
  const turn = (panel: Panel, state: string) => (panel.classes = new Set(["PartyMember", state]));
  turn(invited, "FullMember");
  hud.run(3);
  // A place that is drawn again for an instant.
  turn(friend, "Empty");
  hud.run(0.5);
  turn(friend, "FullMember");
  hud.run(3);
  for (const other of [friend, invited]) turn(other, "Empty");
  hud.run(3);
  expect(hud.sizes()).toEqual([null, 2, 3, 1]);
  hud.members.add(...Array.from({ length: 6 }, () => place()));
  hud.run(3);
  expect(hud.sizes()).toEqual([null, 2, 3, 1, null]);
  expect(hud.lines.filter((line) => line.includes("party unread"))).toHaveLength(2);
  expect(hud.lines.join()).not.toMatch(/secret|error/);
});

test("the cards of the Broker get the grade, the picks and the wins, and lose them with the window", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const cards = [offer("{s:mod_name}"), offer("Yule Log"), offer("Something new")] as const;
  hud.draftScreen.add(new Panel("OptionsContainer").add(...cards));
  hud.run(1);
  // The name of the first card is not there yet.
  expect(cards.map(tagOf)).toEqual([null, ["?", "<1%", "picked"], null]);
  rename(cards[0], "DIA DE NEVE");
  hud.run(5);
  expect(cards.map(tagOf)).toEqual([["S", "12%", "picked", "56%", "won"], ["?", "<1%", "picked"], null]);
  expect(cards[0].all().filter(({ id }) => id === "HexedOffer")).toHaveLength(1);
  // The same card can come back with another item.
  rename(cards[0], "Something new");
  hud.run(1);
  expect(tagOf(cards[0])).toBeNull();
  hud.draftScreen.children = [];
  hud.run(5);
  expect(hud.lines.filter((line) => line.includes("broker"))).toHaveLength(3);
  expect(hud.lines.join()).not.toContain("error");
  expect(hud.fired).toEqual([]);
});

test("the tag of a card is drawn under the name of the item, over the other parts, and takes no clicks", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const card = offer("Ember");
  hud.draftScreen.add(new Panel("OptionsContainer").add(card));
  hud.run(1);
  const tag = card.children.at(-1);
  expect(tag?.id).toBe("HexedOffer");
  // The name starts at 245 px and is at most 55 px high.
  expect(Number.parseInt(tag?.style.marginTop ?? "", 10)).toBeGreaterThanOrEqual(295);
  expect(tag?.style.horizontalAlign).toBe("center");
  expect([tag, ...(tag?.all() ?? [])].every((panel) => panel?.hittest === false)).toBe(true);
});

test("the tile takes the color of the grade, and the letter is centered in it", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const cards = [offer("Snow Day"), offer("Ember"), offer("Yule Log")] as const;
  hud.draftScreen.add(new Panel("OptionsContainer").add(...cards));
  hud.run(5);
  const tiles = cards.map((card) => card.FindChildTraverse("HexedOffer")?.children[0]);
  expect(tiles.map((tile) => tile?.style.backgroundColor)).toEqual(["#1dff8a", "#a8ff2b", "#b9b5ab"]);
  expect(tiles[0]?.children[0]?.style).toMatchObject({ width: "100%", textAlign: "center", verticalAlign: "middle" });
});

test("a window closed and opened again keeps one tag per card", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const card = offer("Snow Day");
  const broker = new Panel("OptionsContainer").add(card);
  hud.draftScreen.add(broker);
  hud.run(5);
  hud.draftScreen.children = [];
  hud.run(3);
  hud.draftScreen.add(broker);
  hud.run(5);
  expect(card.all().filter(({ id }) => id === "HexedOffer")).toHaveLength(1);
  expect(tagOf(card)).toEqual(["S", "12%", "picked", "56%", "won"]);
});

test("without labels, or with a hero that they do not have, the window of the Broker stays as it is", () => {
  for (const options of [{}, { labels: true, hero: 77 }]) {
    const hud = game(options);
    const card = offer("Snow Day");
    hud.draftScreen.add(card);
    hud.run(5);
    expect(tagOf(card)).toBeNull();
    expect(hud.lines.join()).not.toContain("error");
  }
});
