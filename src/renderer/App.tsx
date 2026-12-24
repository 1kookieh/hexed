import { Component, type ComponentType, type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { bridge, morph, useAction, useAppState, useLoaded } from "./bridge.ts";
import { SEARCH_LENGTH } from "../core/config.ts";
import type { HeroRow, Notice } from "../core/contract.ts";
import type { PlayerView } from "../core/players.ts";
import { Snow } from "./design/Snow.tsx";
import { Icon, type IconName, Wordmark } from "./design/icons.tsx";
import { Answer, Button, Empty, Face, Picture, tint } from "./design/ui.tsx";
import { count, when } from "./format.ts";
import { themeOf } from "./look.ts";
import { Hero } from "./screens/Hero.tsx";
import { Heroes } from "./screens/Heroes.tsx";
import { Items } from "./screens/Items.tsx";
import { Lobby } from "./screens/Lobby.tsx";
import { Match } from "./screens/Match.tsx";
import { Planner } from "./screens/Planner.tsx";
import { Avatar, useProfile } from "./screens/Person.tsx";
import { Player, Profile } from "./screens/Profile.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Setup } from "./screens/Setup.tsx";

const SCREENS: Record<string, { name: string; icon: IconName; tone: string; Screen: ComponentType }> = {
  match: { name: "Match", icon: "match", tone: "#ff4b2e", Screen: Match },
  lobby: { name: "Lobby", icon: "lobby", tone: "#ff8a3d", Screen: Lobby },
  planner: { name: "Planner", icon: "planner", tone: "#2fd6ff", Screen: Planner },
  heroes: { name: "Heroes", icon: "heroes", tone: "#ffc21f", Screen: Heroes },
  items: { name: "Items", icon: "items", tone: "#b66dff", Screen: Items },
  profile: { name: "Profile", icon: "person", tone: "#6be82f", Screen: Profile },
  settings: { name: "Settings", icon: "settings", tone: "#ff7ac2", Screen: Settings },
};
/** In the order of use: to play, to look something up, and the player. */
const MAIN = [["match", "lobby", "planner"], ["heroes", "items"], ["profile"]];
const here = (): string => location.hash.slice(1);
/** The address is the state of the navigation, so that "back" works. */
function useScreen(): string {
  const [screen, setScreen] = useState(here);
  useEffect(() => {
    const follow = (): void => morph(() => setScreen(here()), "screen");
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return screen;
}

/** An error in one screen leaves the rest of the app working. It goes away with the next screen. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <Empty title="This screen did not open">
          <p className="dim">The other screens still work.</p>
          <Button onClick={() => location.reload()}>Reload</Button>
        </Empty>
      </div>
    );
  }
}

export function App() {
  const state = useAppState();
  const screen = useScreen();
  const isSnowing = themeOf(state.settings.theme, new Date()) === "christmas";
  const heroId = Number(/^hero-(\d+)$/.exec(screen)?.[1]);
  const name = screen.replace(/-.*/, ""); // "settings-game" is a part of Settings.
  const playerId = Number(/^player-(\d+)$/.exec(screen)?.[1]);
  const current = playerId ? "player" : heroId ? "heroes" : Object.hasOwn(SCREENS, name) ? name : "match";
  const place = playerId ? screen : heroId || current;
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const shown = heroId ? state.heroes.find(({ id }) => id === heroId)?.name : SCREENS[current]?.name;
    document.title = `${shown ?? (playerId ? "Player" : "Hero")} - Hexed`;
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
  const shown = heroes.find(({ id }) => id === (heroId || match?.hero?.id));
  return (
    <div className="shell" style={tint(shown?.art.color)}>
      <header className="bar">
        <a href="#heroes" className="brand">
          <Icon name="logo" size={34} />
          <Wordmark height={27} />
        </a>
        <Finder heroes={heroes} me={state.settings.accountId} />
        <p className={`status ${match ? "live" : ""}`} role="status">
          {state.status}
        </p>
        {state.update.status === "ready" && !match && <Restart next={state.update.next} />}
        {!state.gameOpen && <Play />}
        <Gear isOpen={current === "settings"} />
      </header>
      <Rail current={heroId ? `hero-${heroId}` : current} heroes={heroes} live={match !== null} />
      {updating && (
        <div className="progress" role="progressbar" aria-valuemax={updating.total} aria-valuenow={updating.done}>
          <span style={{ scale: `${updating.done / Math.max(1, updating.total)} 1` }} />
        </div>
      )}
      <main key={place} ref={main} tabIndex={-1}>
        {isSnowing && <div className="lights" aria-hidden />}
        {state.notices.map((notice) => (
          <Notified key={notice.id} notice={notice} />
        ))}
        <Guard>{playerId ? <Player accountId={playerId} /> : heroId ? <Hero heroId={heroId} /> : <Screen />}</Guard>
      </main>
      {isSnowing && <Snow />}
      <footer>
        <p>
          {updating
            ? `Calculating today's builds: ${updating.done} of ${updating.total} heroes`
            : data.at
              ? `Builds updated ${when(data.at)}`
              : "No builds yet"}
          {data.offline && ". Some heroes still wait for new data"}
        </p>
        {bridge.scenario && <Scenarios />}
      </footer>
    </div>
  );
}

function Play() {
  const { run, busy, result } = useAction();
  return (
    <>
      <Button
        icon="play"
        busy={busy}
        title="Puts the builds in the game first"
        onClick={() => void run({ type: "play" })}
      >
        {busy ? "Opening" : "Play"}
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
        {`Update to ${next}`}
      </Button>
      {result && !result.ok && <Answer result={result} />}
    </>
  );
}

function Notified({ notice: { id, tone, text, action, sticky } }: { notice: Notice }) {
  const { run, busy, result } = useAction();
  return (
    <div className={`notice ${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <div>
        <p>{text}</p>
        <Answer result={result} />
      </div>
      {action && (
        <Button busy={busy} onClick={() => void run(action.action)}>
          {action.label}
        </Button>
      )}
      {!sticky && (
        <Button kind="quiet" onClick={() => void run({ type: "dismiss", id })}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

const RECENT = 4;
/** The screens, and the heroes that the player used last. */
function Rail({ current, heroes, live }: { current: string; heroes: HeroRow[]; live: boolean }) {
  const recent = heroes
    .filter(({ lastMatchAt }) => lastMatchAt !== null)
    .toSorted((a, b) => (b.lastMatchAt ?? 0) - (a.lastMatchAt ?? 0))
    .slice(0, RECENT);
  const profile = useProfile();
  return (
    <nav className="rail" aria-label="Screens">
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
                <span>{screen.name}</span>
                {key === "match" && live && <i title="A match is running" />}
              </a>
            )
          );
        },
      )}
      {recent.length > 0 && (
        <div role="group" aria-label="Played last">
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

/** Settings sits next to the state of the app, on every screen. The same button goes back to where the player was. */
function Gear({ isOpen }: { isOpen: boolean }) {
  const before = useRef("match");
  useEffect(() => {
    const remember = ({ oldURL }: HashChangeEvent): void => {
      const old = new URL(oldURL).hash.slice(1);
      if (old && !old.startsWith("settings")) before.current = old;
    };
    window.addEventListener("hashchange", remember);
    return () => window.removeEventListener("hashchange", remember);
  }, []);
  return (
    <button
      type="button"
      className="gear"
      title={isOpen ? "Close Settings" : "Settings (Ctrl+,)"}
      aria-label={isOpen ? "Close Settings" : "Settings"}
      aria-pressed={isOpen}
      onClick={() => (location.hash = isOpen ? before.current : "settings")}
    >
      <Icon name={isOpen ? "close" : "settings"} size={22} />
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

/** Goes to any hero, item or player from any screen. Ctrl+K puts the cursor here, and Ctrl+1 to Ctrl+6 open the screens. */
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
          about: hero.styles.map(({ name }) => name).join(" or "),
        })),
        ...(items ?? [])
          .filter(({ item }) => has(item))
          .map(({ item }) => ({ href: `#items-${item.id}`, view: item, about: `Item, ${count(item.price)}` })),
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
      ? "Looking for players"
      : players === null
        ? "The player search did not answer. Try again in a minute."
        : found.length > 0
          ? null
          : wanted.length < SEARCH_LENGTH.min
            ? "Write one more letter to find players"
            : "Nothing with this name";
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
        placeholder="Find a hero, item or player"
        aria-label="Find a hero, item or player"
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
      <kbd>Ctrl K</kbd>
      {wanted && (
        <div className="found">
          <div id="found" role="listbox" aria-label="Heroes, items and players">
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
        {note ?? (players?.length ? `${players.length} players, the best rank first` : "")}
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
      <span className="found-rank" title={`${matches} matches in the last 30 days`}>
        {rank ? (
          <>
            {rank.name}
            <Picture src={rank.image} lazy />
          </>
        ) : (
          <span className="dim">No rank</span>
        )}
        <span className="hidden">, {matches} matches in the last 30 days</span>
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
