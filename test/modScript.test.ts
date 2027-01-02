/** Runs the script of the mod on a small imitation of Panorama. It proves the logic, not that the game behaves like this. */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { decodeBuildCode, encodeBuildCode } from "../src/core/buildCode.ts";
import { type LogEvent, parseLogLine } from "../src/core/logParser.ts";

const source = readFileSync("mod/match_build.js", "utf8").replace("__VERSION__", "1.2.3");
const LABELS = {
  items: { "snow day": 501, "yule log": 502, "dia de neve": 501, ember: 503 },
  heroes: { haze: 16 },
  marks: { 16: { 501: ["S", 12, 56], 502: ["", 0, null], 503: ["A", 40, 52], "501+": ["D", 3, 47] } },
  skills: { 16: "4334" },
};
const code = (name: string, updatedAt = 1): string =>
  encodeBuildCode({ heroId: 16, name, updatedAt, language: 0, categories: [], abilitySteps: [] });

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
  AddClass = (name: string): unknown => this.classes.add(name);
  RemoveClass = (name: string): unknown => this.classes.delete(name);
  GetAttributeString = (key: string, other: string): string => this.attributes.get(key) ?? other;
  SetAttributeString = (key: string, value: string): unknown => this.attributes.set(key, value);
  DeleteAsync = (): void => {
    if (this.parent) this.parent.children = this.parent.children.filter((panel) => panel !== this);
  };
  all = (): Panel[] => this.children.flatMap((panel) => [panel, ...panel.all()]);
  FindChildTraverse = (id: string): Panel | null => this.all().find((panel) => panel.id === id) ?? null;
  FindChildrenWithClassTraverse = (name: string): Panel[] => this.all().filter((panel) => panel.classes.has(name));
}
const label = (text: string, classes = ""): Panel =>
  Object.assign(new Panel(classes === "SoulsValue" ? classes : "", classes, "Label"), { text });

/** The parts of the HUD that the script reads, with the store events that it fires. */
function game(
  options: {
    builds?: string[];
    /** The first of "builds" without it. */
    selected?: string;
    refuses?: boolean;
    me?: "TeamFriendly" | "TeamEnemy";
    labels?: boolean;
    /** What the player turned on. Without it, the grades and the next ability. */
    options?: object;
    hero?: number;
    /** The Hideout: a clock and a scoreboard with one bot. */
    hideout?: boolean;
    /** Clicks in the list of builds that the game ignores. */
    deaf?: number;
    /** Seconds that the game takes to do what the script asks. */
    slow?: number;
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
      label("9,000", "SoulsValue"),
      new Panel("PlayerNameNWContainer").add(new Panel().add(label("secret player"), label("Hero"))),
    );
  const side = (id: string, cards: Panel[]): Panel => new Panel(id).add(new Panel("PlayersContainer").add(...cards));
  const mine = [card(options.hero ?? 16, true), ...[1, 2, 3, 4, 5].map((hero) => card(hero))];
  const theirs = (options.hideout ? [11] : [11, 12, 13, 14, 15, 17]).map((hero) => card(hero));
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
  const map = new Panel("minimap_persp");
  const boss = new Panel("RejuvenatorTimer").add(new Panel("MidbossTimerLabel"));
  const hudRoot = new Panel("Hud").add(draftScreen, clock, top, shop, queue, party, new Panel().add(map), boss);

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
      else if (panel.classes.has("FavoriteBuildEntryContainer")) selected.text = panel.children[0]?.text ?? "";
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
    CreatePanel(type: string, parent: Panel, id: string, props?: { text?: string }) {
      const panel = new Panel(id, "", type);
      if (props?.text !== undefined) panel.text = props.text;
      parent.add(panel);
      return panel;
    },
    DispatchEvent(event: string, panel: Panel) {
      if (event.startsWith("CitadelHud")) fired.push(event.replace("CitadelHudHeroBuilds", ""));
      const work = events[event];
      if (!work) throw new Error(`Unknown event ${event}`);
      const act = (): void => {
        work(panel);
        shop.classes.delete("gEditingBuilds");
        if (draft !== null) shop.classes.add("gEditingBuilds");
      };
      if (options.slow && event !== "TextEntryInsertFromClipboard")
        timers.push({ at: now + options.slow * 1000, work: act });
      else act();
    },
  };
  const code = source
    .replace("__LABELS__", options.labels ? JSON.stringify(LABELS) : "null")
    .replace("__OPTIONS__", JSON.stringify(options.options ?? { draft: true, skills: true }));
  vm.runInNewContext(code, {
    $,
    Date: { now: () => now },
  });
  return {
    lines,
    fired,
    saved,
    selectedName: () => selected.text,
    /** The player picks a build in the store. */
    select: (name: string) => (selected.text = name),
    queue,
    clock,
    top,
    theirs,
    mine,
    map,
    boss,
    root: () => hudRoot,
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

test("the build chosen during the match takes the place of the last one, and nothing else changes", () => {
  const base = "✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed";
  const other = "✧ Guided Owl Grey Talon ❖ SPIRIT | Hexed";
  const [first, second] = [base, other].map((name) => name.replace(" | Hexed", " · Match | Hexed")) as [string, string];
  const hud = game({ builds: ["My own build", base, other, first], selected: base });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  for (const name of [first, second, "✦ Grey Talon ◎ GUN · Match | Hexed", first]) {
    hud.copy(code(name));
    hud.run(8);
    expect(hud.saved).toEqual(["My own build", base, other, name]);
    expect(hud.selectedName()).toBe(name);
  }
  expect(hud.fired).not.toContain("CreateNewBuild");
  expect(hud.events().filter(({ type }) => type === "import-done")).toHaveLength(4);
  // Quick Buy already had the items of the first one.
  expect(hud.queue.GetChildCount()).toBe(1);
});

test("a copy that the player made of a match build is never edited, and stays selected", () => {
  const copy = "Copy of ✦ Haze ◎ GUN · Match | Hexed";
  for (const wanted of ["✧ Haze ❖ SPIRIT · Match | Hexed", "✦ Haze ◎ GUN · Match | Hexed"]) {
    const hud = game({ builds: [copy] });
    hud.run(3);
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(wanted));
    hud.run(8);
    expect(hud.saved).toEqual([copy, wanted]);
    expect(hud.selectedName()).toBe(copy);
  }
});

test("another build still goes in after the shop was opened many times without a new one", () => {
  const [first, second] = ["✦ Haze ◎ GUN · Match | Hexed", "✧ Haze ❖ SPIRIT · Match | Hexed"];
  const hud = game({ builds: [first] });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code(first));
  hud.run(8);
  hud.copy("what the player had copied");
  for (let i = 0; i < 8; i++) {
    hud.openShop(false);
    hud.run(20);
    hud.openShop(true);
    hud.run(10);
  }
  // Also longer than one opening asks for.
  hud.run(130);
  hud.openShop(false);
  hud.run(5);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code(second));
  hud.run(8);
  expect(hud.saved).toEqual([second]);
  expect(hud.selectedName()).toBe(second);
  const done = { type: "import-done", ok: true, reason: "" };
  expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([done, done]);
});

test("the player who chose a build of their own keeps it when the match build changes", () => {
  const [first, second] = ["✦ Haze ◎ GUN · Match | Hexed", "✧ Haze ❖ SPIRIT · Match | Hexed"];
  const hud = game({ builds: ["My own build", first] });
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  hud.copy(code(second));
  hud.run(8);
  expect(hud.saved).toEqual(["My own build", second]);
  expect(hud.selectedName()).toBe("My own build");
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
  // Two that it could be: one can be a copy that the player made, so none of them is touched.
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
  "another choice comes in the same shop opening, and the base of %s gives its place to the match build",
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
    // The first build is in; the mod goes on asking, for a player who changes the build in the app.
    hud.copy(code(second));
    hud.run(8);
    expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([
      { type: "import-done", ok: true, reason: "" },
      { type: "import-done", ok: true, reason: "" },
    ]);
    expect(typesOf(hud.events())).toContain("want-match");
    expect(hud.saved).toEqual([base, second]);
    expect(hud.selectedName()).toBe(second);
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
  expect(own.saved).toEqual(["My own build", "Another", second]);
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

test("the store asks three times while that build is open, and takes ours after a base is selected", () => {
  const base = "✦ Sample ◎ GUN | Hexed";
  const hud = game({ builds: [base], selected: "Build of a streamer" });
  hud.run(3);
  const open = (opening: number): void => {
    hud.copy("text of the player");
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(`✦ Sample ◎ GUN · Match | Hexed`));
    hud.run(8);
    hud.openShop(false);
    hud.run(2);
    expect(hud.events().filter(({ type }) => type === "import-done")).toHaveLength(opening);
  };
  for (let opening = 1; opening <= 5; opening++) open(Math.min(opening, 3));
  expect(hud.saved).toEqual([base]);
  hud.select(base);
  open(4);
  expect(hud.saved).toEqual([base, "✦ Sample ◎ GUN · Match | Hexed"]);
  expect(hud.events().findLast(({ type }) => type === "import-done")).toMatchObject({ ok: true });
});

test("a code that was lent before the store opened again is not taken, and a new one for the same build is", () => {
  const name = "✦ Sample ◎ GUN · Match | Hexed";
  const hud = game({ builds: ["My own build"] });
  const taken = (): number => hud.events().filter(({ type }) => type === "import-done").length;
  hud.run(3);
  hud.openShop(true);
  hud.run(0.6);
  hud.openShop(false);
  hud.run(1);
  hud.copy(code(name));
  hud.openShop(true);
  hud.run(8);
  expect(taken()).toBe(0);
  hud.copy(code(name, 2));
  hud.run(8);
  expect(taken()).toBe(1);
  expect(hud.saved).toContain(name);
});

test("a store closed in the middle of the import is asked for again, however often it happens", () => {
  const name = "✦ Sample ◎ GUN · Match | Hexed";
  // The list ignores the clicks, so every import is still waiting when the store closes.
  const hud = game({ builds: ["My own build", name], deaf: 1000 });
  hud.run(3);
  for (let opening = 1; opening <= 5; opening++) {
    hud.copy("text of the player");
    hud.openShop(true);
    hud.run(1);
    hud.copy(code(name, opening));
    hud.run(1);
    hud.openShop(false);
    hud.run(20);
  }
  const closed = { type: "import-done", ok: false, reason: "the store was closed" };
  expect(hud.events().filter(({ type }) => type === "import-done")).toEqual(Array.from({ length: 5 }, () => closed));
  expect(hud.selectedName()).toBe("My own build");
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
  expect(cards.map(tagOf)).toEqual([null, ["?", "<1% PR"], null]);
  rename(cards[0], "DIA DE NEVE");
  hud.run(5);
  expect(cards.map(tagOf)).toEqual([["S", "56% WR", "12% PR"], ["?", "<1% PR"], null]);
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

test("the letter takes the color of the grade, and is centered in its place", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const cards = [offer("Snow Day"), offer("Ember"), offer("Yule Log")] as const;
  hud.draftScreen.add(new Panel("OptionsContainer").add(...cards));
  hud.run(5);
  const letters = cards.map((card) => card.FindChildTraverse("HexedOffer")?.children[0]?.children[0]);
  expect(letters.map((letter) => letter?.style.color)).toEqual(["#1dff8a", "#a8ff2b", "#b9b5ab"]);
  expect(letters[0]?.style).toMatchObject({ width: "100%", textAlign: "center", verticalAlign: "middle" });
});

test("an enhanced item has a grade of its own, or none, and a name that is not known goes to the log", () => {
  const hud = game({ labels: true });
  hud.run(2);
  const cards = [offer("Snow Day"), offer("Ember"), offer("Snow Day")] as const;
  for (const card of cards.slice(0, 2)) card.classes.add("isEnhanced");
  hud.draftScreen.add(new Panel("OptionsContainer").add(...cards));
  hud.run(5);
  expect(cards.map(tagOf)).toEqual([["D", "47% WR", "3% PR"], null, ["S", "56% WR", "12% PR"]]);
  // The word "Enhanced" of the game ends at 336 px.
  const tops = [cards[0], cards[2]].map((card) => card.FindChildTraverse("HexedOffer")?.style.marginTop);
  expect(tops).toEqual(["338px", "300px"]);
  rename(cards[1], "Snow Daylight");
  hud.run(5);
  expect(hud.lines.filter((line) => line.includes("unknown=Snow Daylight"))).toHaveLength(1);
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
  expect(tagOf(card)).toEqual(["S", "56% WR", "12% PR"]);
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

test("in Street Brawl the next ability of the order gets the mark of the game, and nowhere else", () => {
  const hud = game({ labels: true });
  const icons = [1, 2, 3, 4].map((slot) =>
    new Panel(`slot_signature_${slot}`, "ability_container Tier0 not_trained ability_upgradable").add(
      new Panel("", "build_suggestion_container"),
    ),
  );
  hud.root().add(new Panel("hud_signature").add(...icons));
  const marked = () => icons.flatMap((icon, i) => (icon.children[0]?.style.visibility === "visible" ? [i + 1] : []));
  const set = (slot: number, classes: string): void => {
    const icon = icons[slot - 1];
    if (icon) icon.classes = new Set(`ability_container ${classes}`.split(" "));
  };
  hud.run(6);
  expect(marked()).toEqual([]);
  hud.top.AddClass("gStreetBrawl");
  hud.run(1);
  expect(marked()).toEqual([4]);
  // All are open from the start there, and that is no step of the order.
  for (const slot of [1, 2, 3, 4]) set(slot, "Tier0 ability_upgradable");
  hud.run(1);
  expect(marked()).toEqual([4]);
  set(4, "Tier1 ability_upgradable");
  hud.run(1);
  expect(marked()).toEqual([3]);
  // Another way than the order: the first step that is still missing.
  set(3, "Tier2 ability_upgradable");
  hud.run(1);
  expect(marked()).toEqual([4]);
  expect(icons[3]?.classes.has("build_suggestion")).toBe(true);
  // Not enough points for it.
  set(4, "Tier1");
  hud.run(1);
  expect(marked()).toEqual([]);
  // The order is over.
  set(4, "Tier2 ability_upgradable");
  hud.run(1);
  expect(marked()).toEqual([]);
  hud.top.RemoveClass("gStreetBrawl");
  hud.run(1);
  expect(icons.map((icon) => icon.children[0]?.style.visibility)).toEqual([null, null, null, null]);
  expect(hud.fired).toEqual([]);
  expect(hud.lines.join()).not.toContain("error");
});

const chosenIn = (events: LogEvent[]): string[] =>
  events.flatMap((event) => (event.type === "chose" ? [event.name] : []));

test("a base picked in the store is told once, and its match build comes in the same opening", () => {
  const [gun, spirit] = ["✦ Haze ◎ GUN | Hexed", "✧ Haze ❖ SPIRIT | Hexed"] as const;
  const [first, second] = [gun, spirit].map((name) => name.replace(" | Hexed", " · Match | Hexed")) as [string, string];
  const hud = game({ builds: ["My own build", gun, spirit], selected: spirit });
  hud.run(3);
  hud.openShop(true);
  // What was already selected is no choice, and neither is what the import selects.
  hud.run(1);
  hud.copy(code(first));
  hud.run(8);
  expect(hud.saved).toEqual(["My own build", gun, spirit, first]);
  expect(hud.selectedName()).toBe(spirit);
  expect(chosenIn(hud.events())).toEqual([]);

  hud.select(gun);
  hud.run(1);
  hud.select("My own build");
  hud.run(1);
  expect(chosenIn(hud.events())).toEqual([gun]);
  // The script stops asking after two minutes, until the player picks another base.
  hud.run(200);
  const asked = hud.events().length;
  hud.run(20);
  expect(hud.events()).toHaveLength(asked);
  hud.select(spirit);
  hud.run(1);
  expect(chosenIn(hud.events())).toEqual([gun, spirit]);
  expect(typesOf(hud.events().slice(asked))).toEqual(["chose", "want-match"]);
  hud.copy(code(second));
  hud.run(8);
  expect(hud.saved).toEqual(["My own build", gun, spirit, second]);
  expect(hud.selectedName()).toBe(second);
  expect(chosenIn(hud.events())).toHaveLength(2);
});

test("a base that was selected with the store closed, or outside a match, is no choice", () => {
  const [gun, spirit] = ["✦ Haze ◎ GUN | Hexed", "✧ Haze ❖ SPIRIT | Hexed"] as const;
  const hud = game({ builds: [gun, spirit] });
  hud.openShop(true);
  hud.run(1);
  hud.openShop(false);
  hud.run(1);
  hud.select(spirit);
  hud.openShop(true);
  hud.run(5);
  expect(chosenIn(hud.events())).toEqual([]);
});

test("the souls (and kills when shown) of everybody are told every 2m 30s after the lane", () => {
  const hud = game();
  const souls = (): LogEvent[] => hud.events().filter(({ type }) => type === "souls");
  const values = hud.top.FindChildrenWithClassTraverse("SoulsValue");
  hud.clock.text = "2:00";
  hud.run(5);
  hud.clock.text = "9:59";
  hud.run(5);
  expect(souls()).toEqual([]);
  // A card that is still empty is read again, and told once.
  (values[3] as Panel).text = "";
  hud.clock.text = "10:00";
  hud.run(5);
  expect(souls()).toEqual([]);
  expect(hud.lines.filter((line) => line.includes("souls unread"))).toHaveLength(1);
  for (const [at, text] of ["12.3k", "9,8k", "<b>11,234</b>", "8.765", "7k", "10 000"].entries())
    (values[at] as Panel).text = text;
  hud.run(5);
  expect(souls()).toHaveLength(1);
  const [first] = souls();
  expect(first?.type === "souls" && first.players.slice(0, 7)).toEqual([
    { hero: "16", souls: 12_300 },
    { hero: "1", souls: 9800 },
    { hero: "2", souls: 11_234 },
    { hero: "3", souls: 8765 },
    { hero: "4", souls: 7000 },
    { hero: "5", souls: 10_000 },
    { hero: "11", souls: 9000 },
  ]);
  // Next reading happens at 12:30 (2m 30s later), and includes kills when cards carry ".kills".
  for (const [at, card] of [...hud.mine, ...hud.theirs].entries())
    card.add(Object.assign(new Panel("", "PlayerStat kills", "Label"), { text: String(at === 6 ? 7 : 1) }));
  hud.clock.text = "12:29";
  hud.run(30);
  expect(souls()).toHaveLength(1);
  hud.clock.text = "12:30";
  hud.run(5);
  expect(souls()).toHaveLength(2);
  const second = souls()[1];
  expect(second?.type === "souls" && second.players[6]).toEqual({ hero: "11", souls: 9000, kills: 7 });
  // Another match starts from the beginning.
  hud.clock.text = "0:01";
  hud.run(5);
  hud.clock.text = "10:01";
  hud.run(5);
  expect(souls()).toHaveLength(3);
});

const EARLY = "✦ Sample ◎ GUN · Match | Hexed";
const EARLY_BASE = "✦ Sample ◎ GUN | Hexed";

test("at the start of the match the build goes in with the store closed, and Quick Buy waits for the store", () => {
  const hud = game({ builds: [EARLY_BASE, EARLY, "My own build"], selected: EARLY_BASE });
  hud.run(3);
  expect(typesOf(hud.events())).toContain("want-early");
  expect(typesOf(hud.events())).not.toContain("want-match");
  hud.copy(code(EARLY));
  hud.run(4);
  expect(hud.events().filter(({ type }) => type === "import-done")).toEqual([
    { type: "import-done", ok: true, reason: "" },
  ]);
  expect([hud.selectedName(), hud.queue.GetChildCount()]).toEqual([EARLY, 0]);
  // Another one, for the lane, before the store opens.
  hud.copy(code(EARLY, 2));
  hud.run(4);
  expect(hud.events().filter(({ type }) => type === "import-done")).toHaveLength(2);
  hud.openShop(true);
  hud.run(2);
  expect(hud.queue.GetChildCount()).toBe(0);
  hud.run(4);
  expect(hud.queue.GetChildCount()).toBe(1);
  expect(hud.fired).not.toContain("CreateNewBuild");
  expect(hud.saved).toEqual([EARLY_BASE, EARLY, "My own build"]);
});

/** The app beside the script: it lends a code when asked, for 20 s, and only once while the store is closed. */
function lender(hud: ReturnType<typeof game>, readyAfter: number) {
  let [read, codes, lentAt, isEarlyUsed, isIn] = [0, 0, -1, false, false];
  let time = 0;
  const lend = (): void => {
    lentAt = time;
    hud.copy(code(EARLY, ++codes));
  };
  const giveBack = (): void => {
    lentAt = -1;
    hud.copy("text of the player");
  };
  return (seconds: number): void => {
    for (let step = 0; step < seconds; step += 0.5) {
      hud.run(0.5);
      time += 0.5;
      const events = hud.lines.slice(read).flatMap((line) => parseLogLine(line) ?? []);
      const said = typesOf(events);
      read = hud.lines.length;
      if (said.includes("import-done") || said.includes("early-failed")) giveBack();
      if (lentAt >= 0 && time - lentAt >= 20) giveBack();
      isIn ||= events.some((event) => event.type === "import-done" && event.ok);
      if (isIn || time < readyAfter) continue;
      if (said.includes("want-match")) lend();
      else if (said.includes("want-early") && lentAt < 0 && !isEarlyUsed) {
        isEarlyUsed = true;
        lend();
      }
    }
  };
}

test("a player who opens and closes the store at any moment of the start still gets the build, once", async () => {
  const seconds = (max: number) => fc.integer({ min: 1, max: max * 2 }).map((half) => half / 2);
  await fc.assert(
    fc.property(
      fc.array(fc.tuple(seconds(8), seconds(8)), { maxLength: 6 }),
      fc.constantFrom(0, 0.2, 0.5, 0.9),
      seconds(20),
      fc.constantFrom(EARLY_BASE, "My own build"),
      fc.boolean(),
      (visits, slow, readyAfter, selected, hasSeed) => {
        const builds = [EARLY_BASE, ...(hasSeed ? [EARLY] : []), "My own build"];
        const hud = game({ builds: [...builds], selected, slow });
        const play = lender(hud, readyAfter);
        for (const [closed, open] of visits) {
          play(closed);
          hud.openShop(true);
          play(open);
          hud.openShop(false);
        }
        play(1);
        hud.openShop(true);
        play(45);
        expect(hud.events().filter((event) => event.type === "import-done" && event.ok)).toHaveLength(1);
        expect([...hud.saved].sort()).toEqual([EARLY_BASE, EARLY, "My own build"].sort());
        expect(hud.selectedName()).toBe(selected === EARLY_BASE ? EARLY : selected);
        expect(hud.root().FindChildrenWithClassTraverse("gEditingBuilds")).toEqual([]);
      },
    ),
    { numRuns: 40 },
  );
}, 30_000);

test("the player keeps the build that was selected when another goes in with the store closed", () => {
  const hud = game({ builds: ["My own build", EARLY] });
  hud.run(3);
  hud.copy(code(EARLY));
  hud.run(6);
  expect(typesOf(hud.events())).toContain("import-done");
  hud.openShop(true);
  hud.run(6);
  expect([hud.selectedName(), hud.queue.GetChildCount()]).toEqual(["My own build", 0]);
});

test("with the store closed nothing is created nor taken for another, and one failure leaves the store as before", () => {
  for (const builds of [["My own build"], ["My own build", "✦ Other Hero ◎ GUN · Match | Hexed"]]) {
    const hud = game({ builds: [...builds] });
    hud.run(3);
    hud.copy(code(EARLY));
    hud.run(30);
    expect(hud.events().filter(({ type }) => type === "early-failed")).toEqual([
      { type: "early-failed", reason: "the build is not in the list" },
    ]);
    expect(typesOf(hud.events())).not.toContain("import-done");
    expect(hud.saved).toEqual(builds);
    expect(hud.selectedName()).toBe("My own build");
    // A page that the game makes again does not try once more, and the store has all its tries.
    const before = typesOf(hud.events()).filter((type) => type === "want-early").length;
    hud.run(20);
    expect(typesOf(hud.events()).filter((type) => type === "want-early")).toHaveLength(before);
    expect(hud.root().GetAttributeString("hexed_early", "")).not.toBe("");
    hud.openShop(true);
    hud.run(1);
    expect(typesOf(hud.events())).toContain("want-match");
    hud.copy(code(EARLY, 2));
    hud.run(8);
    expect(hud.events().filter(({ type }) => type === "import-done")).toMatchObject([{ ok: true }]);
  }
});

test("after the start, or without a selected build, the script waits for the store", () => {
  const late = game({ builds: ["My own build", EARLY] });
  late.clock.text = "1:31";
  late.run(10);
  const empty = game({ builds: [] });
  empty.run(10);
  for (const hud of [late, empty]) expect(typesOf(hud.events())).not.toContain("want-early");
});

test("tells who starts in the lane of the player, and tells it again when it changes", () => {
  const hud = game();
  const lanes = (): string[][] => hud.events().flatMap((event) => (event.type === "team" ? [event.laneEnemies] : []));
  hud.run(3);
  for (const card of hud.theirs.slice(0, 2)) card.classes.add("IsInLocalPlayerLane");
  hud.run(3);
  hud.theirs[0]?.classes.delete("IsInLocalPlayerLane");
  hud.theirs[5]?.classes.add("IsInLocalPlayerLane");
  hud.run(3);
  expect(lanes()).toEqual([[], ["11", "12"], ["12", "17"]]);
  // The marks can come after the first minute.
  const slow = game();
  slow.clock.text = "1:05";
  slow.run(5);
  slow.clock.text = "1:15";
  for (const card of slow.theirs.slice(0, 2)) card.classes.add("IsInLocalPlayerLane");
  slow.run(3);
  expect(
    slow
      .events()
      .flatMap((event) => (event.type === "team" ? [event.laneEnemies] : []))
      .at(-1),
  ).toEqual(["11", "12"]);
  // Street Brawl has one lane, so the mark is on everybody and says nothing.
  for (const card of hud.theirs) card.classes.add("IsInLocalPlayerLane");
  hud.run(3);
  expect(lanes().at(-1)).toEqual([]);
});

const baseCode = (name: string, heroId = 16, updatedAt = 1): string =>
  encodeBuildCode({
    ...{ heroId, name, updatedAt, language: 0, categories: [], abilitySteps: [] },
    description: `Gun build.\n[mf:base:${heroId}:gun:8]`,
  });
const GUN = "✦ Sample ◎ GUN | Hexed";
const SPIRIT = "✧ Owl Sample ❖ SPIRIT | Hexed";
const inHideout = (options: Parameters<typeof game>[0]): ReturnType<typeof game> => {
  const hud = game({ hideout: true, ...options });
  hud.run(3);
  expect(typesOf(hud.events())).toEqual(["mod-loaded"]); // Nothing while the store is closed.
  hud.openShop(true);
  hud.run(1);
  expect(hud.events().at(-1)).toEqual({ type: "want-base", hero: String(options?.hero ?? 16) });
  return hud;
};
const endsOf = (hud: ReturnType<typeof game>): LogEvent[] =>
  hud.events().filter(({ type }) => type === "base-done" || type === "import-done");

test("in the Hideout the bases of the hero change one by one, and the build of the player comes back", () => {
  const match = "✦ Sample ◎ GUN · Match | Hexed";
  const hud = inHideout({ builds: ["My own build", GUN, SPIRIT, match] });
  // The star and the ability can change with the rank.
  hud.copy(baseCode("✧ Sample ◎ GUN | Hexed"));
  hud.run(8);
  hud.copy(baseCode("✦ Shot Sample ❖ SPIRIT | Hexed", 16, 2));
  hud.run(8);
  expect(hud.saved).toEqual(["My own build", "✧ Sample ◎ GUN | Hexed", "✦ Shot Sample ❖ SPIRIT | Hexed", match]);
  expect(hud.selectedName()).toBe("My own build");
  expect(endsOf(hud)).toEqual(Array(2).fill({ type: "base-done", ok: true, reason: "" }));
  expect(hud.fired).not.toContain("CreateNewBuild");
  expect(hud.queue.GetChildCount()).toBe(0);
});

test("who has the base selected stays on it, under its new name", () => {
  const hud = inHideout({ builds: [GUN, SPIRIT] });
  hud.copy(baseCode("✧ Shot Sample ◎ GUN | Hexed"));
  hud.run(8);
  expect(hud.selectedName()).toBe("✧ Shot Sample ◎ GUN | Hexed");
});

test("in the Hideout only a base that the app offers for this hero goes in", () => {
  const hud = inHideout({ builds: ["My own build", GUN] });
  const copied = { heroId: 16, name: GUN, updatedAt: 3, language: 0, categories: [], abilitySteps: [] };
  for (const text of [
    encodeBuildCode(copied), // Copied by the player: without the marker.
    baseCode(GUN, 17), // Of another hero.
    baseCode("✦ Sample ◎ GUN · Match | Hexed"),
    baseCode("A build of somebody"),
  ]) {
    hud.copy(text);
    hud.run(5);
  }
  expect(hud.fired).toEqual([]);
});

test("a base that is not in the list, or could be two, is never created", () => {
  for (const builds of [
    ["My own build", SPIRIT],
    ["My own build", "✦ Shot Sample ◎ GUN | Hexed", "✧ Bomb Sample ◎ GUN | Hexed"],
  ]) {
    const hud = inHideout({ builds: [...builds] });
    hud.copy(baseCode(GUN));
    hud.run(8);
    expect(hud.saved).toEqual(builds);
    expect(hud.selectedName()).toBe("My own build");
    expect(endsOf(hud)[0]).toMatchObject({ type: "base-done", ok: false });
    expect(hud.fired).not.toContain("EditSelectedBuild");
  }
});

test("without the hero on the scoreboard, only a base with the same name goes in", () => {
  const hud = game({ hideout: true, builds: ["My own build", GUN] });
  hud.top.children = [];
  hud.run(3);
  hud.openShop(true);
  hud.run(1);
  expect(hud.events().at(-1)).toEqual({ type: "want-base", hero: null });
  hud.copy(baseCode("✦ Another ◎ GUN | Hexed", 17));
  hud.run(8);
  expect(hud.saved).toEqual(["My own build", GUN]);
  hud.copy(baseCode(GUN));
  hud.run(8);
  expect(endsOf(hud).map((event) => "ok" in event && event.ok)).toEqual([false, true]);
});

test("a base that the game refuses leaves everything as it was", () => {
  const hud = inHideout({ builds: ["My own build", GUN], refuses: true });
  hud.copy(baseCode(GUN));
  hud.run(12);
  expect(hud.saved).toEqual(["My own build", GUN]);
  expect(hud.selectedName()).toBe("My own build");
  expect(endsOf(hud)[0]).toMatchObject({ type: "base-done", ok: false });
});

test("a store that closes during the import of a base is not a failure of the mod", () => {
  const hud = inHideout({ builds: ["My own build", GUN], slow: 1 });
  hud.copy(baseCode(GUN));
  hud.run(1);
  hud.openShop(false);
  hud.run(20);
  expect(endsOf(hud)[0]).toEqual({ type: "base-done", ok: false, reason: "the store was closed" });
});

const OBJECTIVES = {
  ...{
    bridge: "Bridge buffs",
    boss: "Mid Boss",
    rift: "Rift",
    urn: "Urn",
    small: "Small camps",
    medium: "Medium camps",
  },
  ...{ large: "Large camps", sinners: "Sinners", boxes: "Boxes", up: "Alive", now: "Now" },
};
/** What the list beside the minimap says, from top to bottom. */
const objectivesOn = (hud: ReturnType<typeof game>): string[] => {
  const list = hud.root().FindChildTraverse("HexedObjectives");
  if (!list?.visible) return [];
  return list.children
    .filter(({ visible }) => visible)
    .flatMap(({ children: [names, time] }) =>
      (names?.children ?? []).map((row) => `${row.children[1]?.text} ${time?.text}`),
    );
};

test("the objectives count down with the clock of the game, and a first time goes away when it comes", () => {
  const hud = game({ options: { objectives: OBJECTIVES } });
  const at = (time: string): string[] => {
    hud.clock.text = time;
    hud.run(1);
    return objectivesOn(hud);
  };
  hud.run(3);
  expect(at("0:10")).toEqual(["Small camps 1:50", "Boxes 2:50", "Bridge buffs 4:50", "Medium camps 4:50"]);
  expect(hud.root().FindChildTraverse("HexedObjectives")?.children).toHaveLength(3);
  expect(hud.root().FindChildTraverse("HexedObjectives")?.style.backgroundColor).toBeUndefined();
  expect(hud.root().FindChildTraverse("HexedObjectives")?.style.width).toBe("fit-children");
  expect(hud.root().FindChildTraverse("HexedObjectives")?.style.marginRight).toBe("372px");
  expect(hud.root().FindChildTraverse("HexedObjectives")?.style.marginBottom).toBe("172px");
  expect(at("2:00")).toEqual(["Boxes 1:00", "Bridge buffs 3:00", "Medium camps 3:00"]);
  expect(at("3:00")).toEqual(["Bridge buffs 2:00", "Medium camps 2:00", "Large camps 5:00", "Sinners 5:00"]);
  expect(at("6:30")).toEqual(["Large camps 1:30", "Sinners 1:30", "Bridge buffs 3:30", "Urn 3:30", "Rift ~4:30"]);
  expect(at("11:00")).toEqual(["Bridge buffs 4:00", "Urn 4:00"]);
  // The Mid Boss is only what the game shows.
  hud.boss.classes.add("midboss_cooldown");
  (hud.boss.children[0] as Panel).text = "1:13";
  expect(at("14:59")).toEqual(["Bridge buffs 0:01", "Urn 0:01", "Mid Boss 1:13"]);
  (hud.boss.children[0] as Panel).text = "15";
  expect(at("15:00")).toEqual(["Mid Boss 15", "Bridge buffs 5:00", "Urn 5:00"]);
  expect(hud.root().FindChildTraverse("HexedObjectives")?.children[0]?.children[1]?.style.color).toBe("#ffe12b");
  hud.boss.classes.delete("midboss_cooldown");
  hud.boss.classes.add("midboss_available");
  expect(at("15:01")).toEqual(["Bridge buffs 4:59", "Urn 4:59", "Mid Boss Alive"]);
  expect(
    hud
      .root()
      .all()
      .filter(({ id }) => id === "HexedObjectives"),
  ).toHaveLength(1);
});

test("the rift and the urn follow what the game draws, and not a mark that is there all the time", () => {
  const hud = game({ options: { objectives: OBJECTIVES } });
  const canvas = new Panel("canvas");
  const part = (name: string, text: string): Panel => label(text, `minimap_notice_${name}`);
  const notice = new Panel("MinimapNotice", "show").add(
    part("title", "Rift"),
    part("time", "0:30"),
    part("status", "A"),
  );
  hud.map.add(new Panel("hud_minimap").add(canvas), notice);
  // A mark from the start says nothing, nor does a hidden one.
  const always = new Panel("", "map_button idol_return_enemy");
  const hidden = Object.assign(new Panel("", "map_button idol_spawn"), { visible: false });
  const rift = Object.assign(new Panel("", "map_button capture_point koth_warning"), { visible: false });
  canvas.add(always, hidden, rift);
  const at = (time: string): string[] => {
    hud.clock.text = time;
    hud.run(3);
    return objectivesOn(hud).filter((row) => /Rift|Urn/.test(row));
  };
  hud.run(3);
  expect(at("9:00")).toEqual(["Urn 1:00", "Rift ~2:00"]);
  rift.visible = true;
  hidden.visible = true;
  expect(at("10:30")).toEqual(["Rift Now", "Urn Now"]);
  // The end of the warning is the start of the rift.
  rift.classes.delete("koth_warning");
  expect(at("10:40")).toEqual(["Rift Now", "Urn Now"]);
  rift.visible = false;
  hidden.visible = false;
  // The next rift is too far away for the list.
  expect(at("12:00")).toEqual(["Urn 3:00"]);
  expect(at("15:00")).toEqual(["Rift ~4:00", "Urn 5:00"]);
  expect(hud.lines.filter((line) => line.includes("notice title=Rift time=0:30 status=A"))).toHaveLength(1);
  expect(hud.lines.filter((line) => line.includes("signs "))).toHaveLength(4);
  expect(hud.lines.join()).not.toContain("error");
});

test("the objectives stay out of the Hideout, of Street Brawl, and of what covers them", () => {
  const options = { objectives: OBJECTIVES };
  const hideout = game({ options, hideout: true });
  hideout.run(10);
  expect(objectivesOn(hideout)).toEqual([]);
  const hud = game({ options });
  hud.run(5);
  expect(objectivesOn(hud)).not.toEqual([]);
  for (const [panel, name] of [
    [hud.top, "gStreetBrawl"],
    [hud.top, "gShopOpen"],
    [hud.top, "gScoreboardOpen"],
    [hud.top, "wants_scoreboard"],
    [hud.map, "gMinimapTargeting"],
  ] as const) {
    panel.classes.add(name);
    hud.run(name === "wants_scoreboard" ? 0.06 : 1);
    expect(objectivesOn(hud)).toEqual([]);
    panel.classes.delete(name);
    hud.run(name === "wants_scoreboard" ? 0.06 : 1);
    expect(objectivesOn(hud)).not.toEqual([]);
  }
  const off = game({});
  off.run(5);
  expect(off.root().FindChildTraverse("HexedObjectives")).toBeNull();
});

test("the ultimate of the other team counts on from what the scoreboard showed, and is never read without it", () => {
  for (const me of ["TeamFriendly", "TeamEnemy"] as const) {
    const hud = game({ me, options: { ults: true } });
    const wait = (card: Panel, time: string): void => {
      const icon = new Panel("AbilityButton4").add(new Panel("", "cooling_down").add(label(time, "cooldown_timer")));
      card.add(icon, new Panel("PlayerDetailsContainer"));
      card.classes.add("UltimateUnlocked");
    };
    const [first, second, third] = hud.mine as [Panel, Panel, Panel];
    wait(first, "121");
    wait(second, "4.6");
    wait(third, "{s:cooldown_sec}");
    for (const card of hud.theirs) wait(card, "33");
    hud.run(4);
    const signs = (): string[] =>
      hud
        .root()
        .all()
        .filter(({ id, visible }) => id === "HexedUlt" && visible)
        .map(({ text }) => text);
    expect(signs()).toEqual(["121", "4"]);
    expect(hud.lines.filter((line) => line.includes("ults"))).toHaveLength(1);
    first.classes.add("UltimateCooldownReady");
    hud.run(1);
    expect(signs()).toEqual(["4"]);
    hud.top.classes.add("gScoreboardOpen");
    hud.run(1);
    expect(signs()).toEqual([]);
    // Not yet the class that shows the abilities of the cards.
    expect(hud.lines.filter((line) => line.includes("ults enem"))).toEqual([]);
    hud.top.classes.add("wants_scoreboard");
    hud.run(1);
    expect(signs()).toEqual([]);
    expect(hud.lines.filter((line) => line.includes("ults enemy read"))).toHaveLength(1);
    expect(hud.lines.filter((line) => line.includes("ults enemies cards=6 unlocked=6 ready=0"))).toHaveLength(1);
    // Closed again: the number of the game changes, and only the clock goes on.
    for (const card of hud.theirs)
      for (const timer of card.FindChildrenWithClassTraverse("cooldown_timer")) timer.text = "90";
    // A teammate whose number clears after closing the scoreboard also keeps counting from the last read.
    for (const timer of second.FindChildrenWithClassTraverse("cooldown_timer")) timer.text = "";
    hud.top.classes.delete("gScoreboardOpen");
    hud.top.classes.delete("wants_scoreboard");
    hud.run(3);
    expect(Number(second.FindChildTraverse("HexedUlt")?.text)).toBeGreaterThan(0);
    expect(second.FindChildTraverse("HexedUlt")?.visible).toBe(true);
    const enemies = (): number[] =>
      hud.theirs
        .map((card) => card.FindChildTraverse("HexedUlt"))
        .filter((sign) => sign?.visible)
        .map((sign) => Number(sign?.text));
    expect(enemies()).toHaveLength(hud.theirs.length);
    for (const left of enemies()) expect(left).toBeGreaterThan(25);
    for (const left of enemies()) expect(left).toBeLessThan(33);
    hud.theirs[0]?.classes.add("UltimateCooldownReady");
    hud.run(1);
    expect(enemies()).toHaveLength(hud.theirs.length - 1);
    // Casting again right after ready does not bring the old countdown back.
    hud.theirs[0]?.classes.delete("UltimateCooldownReady");
    hud.run(1);
    expect(enemies()).toHaveLength(hud.theirs.length - 1);
    hud.run(40);
    expect(enemies()).toEqual([]);
  }
});

test("native {i:ult_cooldown} reads live seconds for both teams without Tab and yields to HUD++", () => {
  const hud = game({ options: { ults: true } });
  for (const card of [...hud.mine, ...hud.theirs]) {
    card.add(new Panel("PlayerDetailsContainer"));
    card.classes.add("UltimateUnlocked");
  }
  hud.run(3);
  const ally = hud.mine[0] as Panel;
  const enemy = hud.theirs[0] as Panel;
  const enemyWithHudpp = hud.theirs[1] as Panel;
  (ally.FindChildTraverse("HexedUltSrc") as Panel).text = "71";
  (enemy.FindChildTraverse("HexedUltSrc") as Panel).text = "42";
  (enemyWithHudpp.FindChildTraverse("HexedUltSrc") as Panel).text = "88";
  enemyWithHudpp.add(Object.assign(new Panel("CMUltCd"), { text: "88" }));
  hud.run(1);
  expect(ally.FindChildTraverse("HexedUlt")?.text).toBe("71");
  expect(ally.FindChildTraverse("HexedUlt")?.visible).toBe(true);
  expect(enemy.FindChildTraverse("HexedUlt")?.text).toBe("42");
  expect(enemy.FindChildTraverse("HexedUlt")?.visible).toBe(true);
  // Another HUD mod (HUD++) already shows CMUktCd on that card, so Hexed hides its own label.
  expect(enemyWithHudpp.FindChildTraverse("HexedUlt")?.visible).toBe(false);
});

test("each option of the draft works without the other", () => {
  const card = (): Panel => {
    const name = Object.assign(new Panel("ItemName"), { text: "Snow Day" });
    return new Panel("", "DraftOption").add(name);
  };
  for (const options of [{ draft: true }, { skills: true }]) {
    const hud = game({ labels: true, options });
    hud.draftScreen.add(card());
    hud.run(2);
    expect(hud.root().FindChildTraverse("HexedOffer") !== null).toBe("draft" in options);
  }
});

test("match counters HUD shows item icons, target enemies and crisp situational tips in the right gutter", () => {
  const countersOption = {
    title: "Match counters",
    tags: { S: "Strong", L: "Lane", M: "Match", C: "Option" },
    items: {
      "101": [
        "Metal Skin",
        "v",
        3200,
        "items/vitality/metal_skin_psd.vtex",
        "Protects from bullets. Use it when enemies start to hit you.",
      ],
      "202": [
        "Dispel Magic",
        "v",
        3200,
        "items/vitality/dispel_magic_psd.vtex",
        "Removes or blocks debuffs. Use it when enemies slow or weaken you.",
      ],
    },
  };
  const hud = game({
    builds: [EARLY_BASE, EARLY],
    selected: EARLY_BASE,
    options: { counters: countersOption },
  });
  const matchCode = encodeBuildCode({
    heroId: 16,
    name: EARLY,
    description: "Against Haze and Infernus.\n[mf:c:101S:Haze|202L:Infernus,Lady Geist]\n[mf:match:gun:99]",
    updatedAt: 1,
    language: 0,
    categories: [
      {
        name: "Mid",
        mods: [
          {
            itemId: 101,
            note: "Haze is strong in this match. Protects from bullets. Bought more often against Haze (2.1x, 26,042 matches).",
          },
          {
            itemId: 202,
            note: "Removes or blocks debuffs. Use it when enemies slow or weaken you. Mostly against Infernus (12,623 matches).",
          },
        ],
      },
    ],
    abilitySteps: [],
  });
  hud.openShop(true);
  hud.run(3);
  hud.copy(matchCode);
  hud.run(4);
  const panel = hud.root().FindChildTraverse("HexedCounters");
  expect(panel?.visible).toBe(true);
  expect(panel?.style.width).toBe("164px");
  expect(panel?.style.marginRight).toBe("4px");
  const texts =
    panel
      ?.all()
      .map(({ text }) => text)
      .filter(Boolean) ?? [];
  const images =
    panel
      ?.all()
      .map(({ style }) => style.backgroundImage)
      .filter(Boolean) ?? [];
  expect(images).toContain('url("s2r://panorama/images/items/vitality/metal_skin_psd.vtex")');
  expect(images).toContain('url("s2r://panorama/images/items/vitality/dispel_magic_psd.vtex")');
  expect(texts).toContain("Match counters");
  expect(texts).toContain("2");
  expect(texts).toContain("Metal Skin");
  expect(texts).toContain("Strong");
  expect(texts).toContain("3200");
  expect(texts).toContain("vs Haze");
  expect(texts).toContain("Protects from bullets. Use it when enemies start to hit you.");
  expect(texts).toContain("Dispel Magic");
  expect(texts).toContain("Lane");
  expect(texts).toContain("vs Infernus, Lady Geist");
  // Closing the shop hides the counter HUD immediately.
  hud.openShop(false);
  hud.run(1);
  expect(panel?.visible).toBe(false);
  // Opening the shop again brings it right back.
  hud.openShop(true);
  hud.run(1);
  expect(panel?.visible).toBe(true);
});
