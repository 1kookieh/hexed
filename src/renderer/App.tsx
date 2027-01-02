import { type ComponentType, type CSSProperties, useEffect, useRef, useState } from "react";
import { appState, bridge, morph, useAction, useAppState, useLoaded } from "./bridge.ts";
import { SEARCH_LENGTH } from "../core/config.ts";
import type { HeroRow, Notice } from "../core/contract.ts";
import type { PlayerView } from "../core/players.ts";
import { Feedback } from "./Feedback.tsx";
import { Guard } from "./design/Guard.tsx";
import { Snow } from "./design/Snow.tsx";
import { Icon, type IconName, Wordmark } from "./design/icons.tsx";
import { Answer, Button, Face, Picture, tint } from "./design/ui.tsx";
import { USAGE } from "../core/support.ts";
import { list, plural, t } from "../core/text.ts";
import { styleNames } from "./format.ts";
import { themeOf } from "./look.ts";
import { Hero } from "./screens/Hero.tsx";
import { Heroes } from "./screens/Heroes.tsx";
import { Items } from "./screens/Items.tsx";
import { Lobby } from "./screens/Lobby.tsx";
import { Match } from "./screens/Match.tsx";
import { Notes } from "./screens/Notes.tsx";
import { Overlay } from "./screens/Overlay.tsx";
import { Planner } from "./screens/Planner.tsx";
import { Avatar, useProfile } from "./screens/Person.tsx";
import { Player, Profile } from "./screens/Profile.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Setup } from "./screens/Setup.tsx";

const SCREENS: Record<string, { name: string; icon: IconName; tone: string; Screen: ComponentType }> = {
  match: { name: t("Match"), icon: "match", tone: "#ff3038", Screen: Match },
  lobby: { name: t("Lobby"), icon: "lobby", tone: "#ff8a3d", Screen: Lobby },
  planner: { name: t("Planner"), icon: "planner", tone: "#2fd6ff", Screen: Planner },
  heroes: { name: t("Heroes"), icon: "heroes", tone: "#ffc21f", Screen: Heroes },
  items: { name: t("Items"), icon: "items", tone: "#b66dff", Screen: Items },
  profile: { name: t("Profile"), icon: "person", tone: "#6be82f", Screen: Profile },
  notes: { name: t("Patch notes"), icon: "notes", tone: "#ff6fae", Screen: Notes },
};
/** In the order of use: the match, what to look up, and the player. The patch notes are in the footer. */
const MAIN = [["match", "lobby"], ["heroes", "planner", "items"], ["profile"]];
const here = (): string => location.hash.slice(1);
/** "#settings-game" opens Settings at its part "game", over the screen that is there. */
const partOf = (address: string): string | null => /^settings(?:-|$)(.*)/.exec(address)?.[1] ?? null;
/** The address is the state of the navigation, so that "back" works. "part" is null while Settings is closed. */
function useScreen(): { screen: string; part: string | null } {
  const [at, setAt] = useState(() => {
    const part = partOf(here());
    return { part, screen: (part === null && here()) || appState().settings.startScreen };
  });
  const shown = useRef(at.screen);
  useEffect(() => {
    const follow = (): void => {
      const part = partOf(here());
      const screen = part === null ? here() : shown.current;
      const change = (): void => setAt({ screen, part });
      if (screen === shown.current) return change();
      shown.current = screen;
      morph(change, "screen");
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return at;
}

export function App() {
  const state = useAppState();
  const { screen, part } = useScreen();
  const isSnowing = state.settings.snow && themeOf(state.settings.theme, new Date()) === "christmas";
  const heroId = Number(/^hero-(\d+)$/.exec(screen)?.[1]);
  const name = screen.replace(/-.*/, ""); // "items-12" is an item in Items.
  const playerId = Number(/^player-(\d+)$/.exec(screen)?.[1]);
  const current = playerId ? "player" : heroId ? "heroes" : Object.hasOwn(SCREENS, name) ? name : "match";
  const place = playerId ? screen : heroId || current;
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const shown = heroId ? state.heroes.find(({ id }) => id === heroId)?.name : SCREENS[current]?.name;
    document.title = `${shown ?? (playerId ? t("Player") : t("Hero"))} - Hexed`;
    // A new screen starts at its top, also for the keyboard and for a screen reader.
    main.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the place changes
  }, [place]);
  if (!state.setup.done)
    return (
      <>
        <Guard>
          <Setup />
        </Guard>
        {isSnowing && <Snow />}
      </>
    );
  const Screen = SCREENS[current]?.Screen ?? Heroes;
  const { updating, data, heroes, match } = state;
  const own = heroes.find(({ id }) => id === heroId)?.art.color;
  return (
    <div className="shell">
      <header className="bar">
        <a href="#heroes" className="brand">
          <Icon name="logo" size={34} />
          <Wordmark height={27} />
        </a>
        <Finder heroes={heroes} me={state.settings.accountId} />
        {/* During a match, the Match screen says it beside the hero. */}
        {!(match && current === "match") && (
          <p className={`status ${state.gameOpen && !state.paused ? "live" : ""}`} role="status">
            {state.status}
          </p>
        )}
        {state.update.status === "ready" && !match && <Restart next={state.update.next} />}
        {!state.gameOpen && <Play />}
        <Overlay />
        <Gear isOpen={part !== null} back={screen} />
      </header>
      <Rail inert={part !== null} current={heroId ? `hero-${heroId}` : current} heroes={heroes} live={match !== null} />
      {updating && (
        <div
          className="progress"
          role="progressbar"
          aria-labelledby="progress"
          aria-valuemax={updating.total}
          aria-valuenow={updating.done}
        >
          <span style={{ scale: `${updating.done / Math.max(1, updating.total)} 1` }} />
        </div>
      )}
      <main style={own ? tint(own) : undefined} key={place} ref={main} tabIndex={-1} inert={part !== null}>
        {isSnowing && <div className="lights" aria-hidden />}
        {current !== "notes" && <PatchBanner />}
        <Guard>{playerId ? <Player accountId={playerId} /> : heroId ? <Hero heroId={heroId} /> : <Screen />}</Guard>
      </main>
      <Notices className="standing" notices={state.notices.filter(({ sticky }) => sticky)} />
      <Notices className="notices" notices={state.notices.filter(({ sticky, id }) => !sticky && id !== USAGE)} />
      {state.notices
        .filter(({ id }) => id === USAGE)
        .map((notice) => (
          <Question key={notice.id} notice={notice} />
        ))}
      {isSnowing && <Snow />}
      <Settings part={part} onClose={() => (location.hash = screen)} />
      <footer>
        <p>
          <b>Hexed {state.update.version}</b>
          <a href="#notes" className="to-notes" aria-current={current === "notes" ? "page" : undefined}>
            <Icon name="notes" size={18} />
            {t("Patch notes")}
          </a>
          <span id="progress">
            {updating
              ? plural(
                  updating.total,
                  "Calculating today's builds: {done} of {total} hero.",
                  "Calculating today's builds: {done} of {total} heroes.",
                  { done: updating.done, total: updating.total },
                )
              : !data.at && t("No builds yet.")}
            {data.offline && ` ${t("Some heroes still wait for new data.")}`}
          </span>
        </p>
        {bridge.scenario && <Scenarios />}
        <Feedback />
      </footer>
    </div>
  );
}

const FRESH_PATCH_S = 3 * 24 * 60 * 60;
const SEEN_PATCH_KEY = "hexed-seen-patch";

/** Subtle top strip when Deadlock received a balance patch in the last 3 days. */
function PatchBanner() {
  const patches = useLoaded(() => bridge.patches(), "patch-banner", { name: "patches" });
  const { run } = useAction();
  const [dismissed, setDismissed] = useState<string>(() => {
    try {
      return localStorage.getItem(SEEN_PATCH_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const latest = patches?.[0];
  if (!latest) return null;
  const age = now - latest.start;
  if (age < 0 || age > FRESH_PATCH_S || dismissed === String(latest.start)) return null;
  const dismiss = (): void => {
    const id = String(latest.start);
    setDismissed(id);
    try {
      localStorage.setItem(SEEN_PATCH_KEY, id);
    } catch {
      /* ignore storage errors */
    }
  };
  return (
    <aside className="patch-banner" role="status">
      <Icon name="notes" size={18} />
      <p>
        <b>{latest.name ? t("Deadlock updated: {name}", { name: latest.name }) : t("Deadlock updated")}</b>{" "}
        <span className="dim">{t("Builds are adapting to the new patch.")}</span>
      </p>
      <a href="#notes-deadlock" onClick={dismiss}>
        {t("Patch notes")}
      </a>
      <button type="button" className="patch-link" onClick={() => void run({ type: "open-link", to: "discord" })}>
        Discord
      </button>
      <button type="button" className="patch-close" aria-label={t("Close")} onClick={dismiss}>
        <Icon name="shut" size={14} />
      </button>
    </aside>
  );
}

function Play() {
  const { run, busy, result } = useAction();
  return (
    <>
      <Button
        icon="play"
        busy={busy}
        title={t("Puts the builds in the game first")}
        onClick={() => void run({ type: "play" })}
      >
        {busy ? t("Opening") : t("Play")}
      </Button>
      {result && !result.ok && <Answer result={result} />}
    </>
  );
}

/** A new version is on the disk. During a match it waits. */
function Restart({ next }: { next: string | null }) {
  const { run, busy, result } = useAction();
  return (
    <>
      <Button kind="main" busy={busy} onClick={() => void run({ type: "update", step: "apply" })}>
        {t("Update to {version}", { version: next ?? "" })}
      </Button>
      {result && !result.ok && <Answer result={result} />}
    </>
  );
}

function Notices({ className, notices }: { className: string; notices: Notice[] }) {
  if (notices.length === 0) return null;
  return (
    <aside className={className} aria-label={t("Notices")}>
      {notices.map((notice) => (
        <Notified key={notice.id} notice={notice} />
      ))}
    </aside>
  );
}

function Notified({ notice: { id, tone, title, text, link, action, answers, sticky } }: { notice: Notice }) {
  const { run, busy, result } = useAction();
  return (
    <div className={`notice ${tone} ${answers ? "asks" : ""}`} role={tone === "danger" ? "alert" : "status"}>
      <div>
        {title && <h2>{title}</h2>}
        <p>{text}</p>
        <Answer result={result} />
      </div>
      {action && (
        <Button kind={answers ? "main" : "plain"} busy={busy} onClick={() => void run(action.action)}>
          {action.label}
        </Button>
      )}
      {!sticky &&
        (answers ?? [{ label: t("Dismiss"), action: { type: "dismiss" as const, id } }]).map((answer) => (
          <Button key={answer.label} kind="quiet" onClick={() => void run(answer.action)}>
            {answer.label}
          </Button>
        ))}
      {link && (
        <a className="button main" href={`#${link.to}`} onClick={() => void run({ type: "dismiss", id })}>
          {link.label}
        </a>
      )}
    </div>
  );
}

/** Asked once, in the middle of the window. Esc is the first of the other answers, a no. */
function Question({ notice: { title, text, action, answers = [] } }: { notice: Notice }) {
  const { run, busy, result } = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const no = answers[0]?.action;
  return (
    <dialog
      ref={dialog}
      className="letter question"
      aria-labelledby="question-title"
      aria-describedby="question-text"
      onCancel={(event) => {
        event.preventDefault();
        if (no) void run(no);
      }}
    >
      <Icon name="logo" size={72} />
      <h2 id="question-title">{title}</h2>
      <p id="question-text">
        {text} {t("You can change this at any time in Settings.")}
      </p>
      <Answer result={result} />
      <footer>
        {action && (
          <Button kind="main" busy={busy} onClick={() => void run(action.action)}>
            {action.label}
          </Button>
        )}
        {answers.map((answer) => (
          <Button key={answer.label} kind="quiet" onClick={() => void run(answer.action)}>
            {answer.label}
          </Button>
        ))}
      </footer>
    </dialog>
  );
}

const RECENT = 4;
/** The screens, and the heroes that the player used last. */
function Rail(props: { current: string; heroes: HeroRow[]; live: boolean; inert: boolean }) {
  const { current, heroes, live, inert } = props;
  const recent = heroes
    .filter(({ lastMatchAt }) => lastMatchAt !== null)
    .toSorted((a, b) => (b.lastMatchAt ?? 0) - (a.lastMatchAt ?? 0))
    .slice(0, RECENT);
  const profile = useProfile();
  return (
    <nav className="rail" aria-label={t("Screens")} inert={inert}>
      {MAIN.flatMap((group) => group.map((key, place) => ({ key, isFirst: place === 0 }))).map(
        ({ key, isFirst }, index) => {
          const screen = SCREENS[key];
          return (
            screen && (
              <a
                key={key}
                href={`#${key}`}
                style={{ "--tone": screen.tone } as CSSProperties}
                className={isFirst && index > 0 ? "apart" : undefined}
                title={`Ctrl+${index + 1}`}
                aria-current={key === current ? "page" : undefined}
              >
                {key === "profile" && profile?.person?.image ? (
                  <Avatar profile={profile} size={30} />
                ) : (
                  <Icon name={screen.icon} size={30} />
                )}
                <span data-long={screen.name.length > 10 || undefined}>{screen.name}</span>
                {key === "match" && live && (
                  <i role="img" aria-label={t("A match is running")} title={t("A match is running")} />
                )}
              </a>
            )
          );
        },
      )}
      {recent.length > 0 && (
        <div role="group" aria-label={t("Played last")}>
          {recent.map((hero) => (
            <a
              key={hero.id}
              href={`#hero-${hero.id}`}
              className="recent"
              style={tint(hero.art.color)}
              title={hero.name}
              aria-label={hero.name}
              aria-current={current === `hero-${hero.id}` ? "page" : undefined}
            >
              <Picture src={hero.image} />
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}

/** Settings sits next to the state of the app, on every screen. The same button closes it. */
function Gear({ isOpen, back }: { isOpen: boolean; back: string }) {
  return (
    <button
      type="button"
      className="gear"
      title={isOpen ? t("Close Settings") : t("Settings (Ctrl+,)")}
      aria-label={t("Settings")}
      aria-expanded={isOpen}
      onClick={() => (location.hash = isOpen ? back : "settings")}
    >
      <Icon name="settings" size={22} />
    </button>
  );
}

/** Waits for a pause in the typing. "undefined" while the answer is on its way. */
const PAUSE_MS = 300;
function usePlayers(text: string): PlayerView[] | null | undefined {
  const [asked, setAsked] = useState("");
  const isShort = text.length < SEARCH_LENGTH.min;
  useEffect(() => {
    const timer = setTimeout(() => setAsked(isShort ? "" : text), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, isShort]);
  const found = useLoaded(async () => (asked ? bridge.players(asked) : []), asked, { name: "players" });
  return isShort ? [] : asked === text ? found : undefined;
}

/** Goes to any hero, item or player from any screen. Ctrl+K puts the cursor here, and Ctrl+1 to Ctrl+7 open the screens. */
const FOUND = 6;
function Finder({ heroes, me }: { heroes: HeroRow[]; me: number | null }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const [isUsed, setUsed] = useState(false); // The items load with the first search.
  const { data } = useAppState();
  const items = useLoaded(async () => (isUsed ? bridge.insights() : null), `${isUsed} ${data.key}`)?.items;
  useEffect(() => {
    const focus = (event: KeyboardEvent): void => {
      if (!event.ctrlKey) return;
      const screen = MAIN.flat()[Number(event.key) - 1];
      if (screen) location.hash = screen;
      if (event.key === ",") location.hash = "settings";
      if (event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      box.current?.select();
    };
    const clear = (): void => setText(""); // Another screen opened, by a click or by a key.
    window.addEventListener("keydown", focus);
    window.addEventListener("hashchange", clear);
    return () => {
      window.removeEventListener("keydown", focus);
      window.removeEventListener("hashchange", clear);
    };
  }, []);
  const wanted = text.trim().toLowerCase();
  const has = ({ name }: { name: string }): boolean => name.toLowerCase().includes(wanted);
  const starts = (name: string): boolean => ` ${name.toLowerCase()}`.includes(` ${wanted}`);
  const things = wanted
    ? [
        ...heroes.filter(has).map((hero) => ({
          href: `#hero-${hero.id}`,
          view: hero,
          about: list(styleNames(hero.styles), "disjunction"),
        })),
        ...(items ?? [])
          .filter(({ item }) => has(item))
          .map(({ item }) => ({
            href: `#items-${item.id}`,
            view: item,
            about: t("Item, {price}", { price: item.price }),
          })),
      ]
        // "me" is Metal Skin before Torment Pulse.
        .toSorted((one, two) => Number(starts(two.view.name)) - Number(starts(one.view.name)))
        .slice(0, FOUND)
    : [];
  const players = usePlayers(wanted.slice(0, SEARCH_LENGTH.max));
  const found = [
    ...things,
    ...(players ?? []).map((player) => ({
      href: player.accountId === me ? "#profile" : `#player-${player.accountId}`,
      player,
    })),
  ];
  const note = !wanted
    ? null
    : players === undefined
      ? t("Looking for players")
      : players === null
        ? t("The player search did not answer. Try again in a minute.")
        : found.length > 0
          ? null
          : wanted.length < SEARCH_LENGTH.min
            ? t("Write one more letter to find players")
            : t("Nothing with this name");
  useEffect(() => document.getElementById(`found-${active}`)?.scrollIntoView({ block: "nearest" }), [active]);
  const close = (): void => {
    setText("");
    box.current?.blur();
  };
  return (
    <search
      className="finder seek"
      onBlur={({ currentTarget, relatedTarget }) => currentTarget.contains(relatedTarget) || setText("")}
    >
      <Icon name="search" size={18} />
      <input
        id="finder"
        ref={box}
        value={text}
        placeholder={t("Find a hero, item or player")}
        aria-label={t("Find a hero, item or player")}
        maxLength={SEARCH_LENGTH.max}
        spellCheck={false}
        autoComplete="off"
        onFocus={() => setUsed(true)}
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls={wanted ? "found" : undefined}
        aria-activedescendant={found[active] && `found-${active}`}
        onChange={({ target }) => {
          setText(target.value);
          setActive(0);
          setUsed(true);
        }}
        onKeyDown={(event) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          const chosen = found[active];
          if (step && found.length > 0) setActive((active + step + found.length) % found.length);
          else if (event.key === "Enter" && chosen) location.hash = chosen.href;
          if (step) event.preventDefault();
          if (event.key === "Escape" || (event.key === "Enter" && chosen)) close();
        }}
      />
      <kbd>Ctrl+K</kbd>
      {wanted && (
        <div className="found">
          <div id="found" role="listbox" aria-label={t("Heroes, items and players")}>
            {found.map((entry, index) => (
              <a
                key={entry.href}
                id={`found-${index}`}
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                href={entry.href}
                className={`${index === active ? "active" : ""} ${index === things.length && index > 0 ? "apart" : ""}`}
                onClick={close}
              >
                {"player" in entry ? (
                  <FoundPerson player={entry.player} />
                ) : (
                  <>
                    <Face hero={entry.view} size={36} />
                    <span className="dim">{entry.about}</span>
                  </>
                )}
              </a>
            ))}
          </div>
          {note && <p aria-hidden>{note}</p>}
        </div>
      )}
      {/* Always there: a screen reader only reads the changes of a region that it already knows. */}
      <p role="status" className="hidden">
        {note ??
          (players?.length
            ? plural(players.length, "1 player, the best rank first", "{n} players, the best rank first")
            : "")}
      </p>
    </search>
  );
}

function FoundPerson({ player: { name, image, rank, matches } }: { player: PlayerView }) {
  return (
    <>
      <span className="face">
        <span className="avatar" style={{ width: 36, height: 36 }}>
          {image ? <Picture src={image} lazy /> : <Icon name="person" size={20} />}
        </span>
        <span className="face-name">{name}</span>
      </span>
      <span
        className="found-rank"
        title={plural(matches, "1 match in the last 30 days", "{n} matches in the last 30 days")}
      >
        {rank ? (
          <>
            {rank.name}
            <Picture src={rank.image} lazy />
          </>
        ) : (
          <span className="dim">{t("Unranked")}</span>
        )}
        <span className="hidden">
          {plural(matches, "1 match in the last 30 days", "{n} matches in the last 30 days")}
        </span>
      </span>
    </>
  );
}

/** Only with sample data: every state of the app, without a game. */
export function Scenarios() {
  const names = {
    match: "In a match",
    reading: "Reading the teams",
    paste: "Paste by hand",
    waiting: "Game open",
    closed: "Game closed",
    setup: "First launch",
    problems: "Problems",
    update: "New version",
    fresh: "No data yet",
    ways: "Three builds",
    news: "After the update",
    support: "Donation",
    usage: "Usage data",
  };
  return (
    <label className="scenarios">
      Sample data
      <select id="scenario" defaultValue="match" onChange={({ target }) => void bridge.scenario?.(target.value)}>
        {Object.entries(names).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
