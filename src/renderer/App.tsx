import { Component, type ComponentType, type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { bridge, morph, useAction, useAppState } from "./bridge.ts";
import type { HeroRow, Notice } from "../core/contract.ts";
import { Icon, type IconName } from "./design/icons.tsx";
import { Answer, Button, Empty, Face, Picture, tint } from "./design/ui.tsx";
import { when } from "./format.ts";
import { Hero } from "./screens/Hero.tsx";
import { Heroes } from "./screens/Heroes.tsx";
import { History } from "./screens/History.tsx";
import { Items } from "./screens/Items.tsx";
import { Match } from "./screens/Match.tsx";
import { Planner } from "./screens/Planner.tsx";
import { Avatar, Profile, useProfile } from "./screens/Profile.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Setup } from "./screens/Setup.tsx";

const SCREENS: Record<string, { name: string; icon: IconName; tone: string; Screen: ComponentType }> = {
  match: { name: "Match", icon: "match", tone: "#ff4b2e", Screen: Match },
  planner: { name: "Planner", icon: "planner", tone: "#2fd6ff", Screen: Planner },
  heroes: { name: "Heroes", icon: "heroes", tone: "#ffc21f", Screen: Heroes },
  items: { name: "Items", icon: "items", tone: "#b66dff", Screen: Items },
  history: { name: "History", icon: "history", tone: "#6be82f", Screen: History },
  profile: { name: "Profile", icon: "person", tone: "#f4f1ea", Screen: Profile },
  settings: { name: "Settings", icon: "settings", tone: "#ff7ac2", Screen: Settings },
};
const MAIN = ["match", "planner", "heroes", "items", "history"];
const here = (): string => location.hash.slice(1);
/** The address is the state of the navigation, so that "back" works. */
function useScreen(): string {
  const [screen, setScreen] = useState(here);
  useEffect(() => {
    const follow = (): void => morph(() => setScreen(here()));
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
          <p className="dim">The builds and your matches are not affected.</p>
          <Button onClick={() => location.reload()}>Load the app again</Button>
        </Empty>
      </div>
    );
  }
}

export function App() {
  const state = useAppState();
  const screen = useScreen();
  const heroId = Number(/^hero-(\d+)$/.exec(screen)?.[1]);
  const name = screen.replace(/-.*/, ""); // "settings-game" is a part of Settings.
  const current = heroId ? "heroes" : Object.hasOwn(SCREENS, name) ? name : "match";
  const place = heroId || current;
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const shown = heroId ? state.heroes.find(({ id }) => id === heroId)?.name : SCREENS[current]?.name;
    document.title = `${shown ?? "Hero"} - Hexed`;
    // A new screen starts at its top, also for the keyboard and for a screen reader.
    main.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the place changes
  }, [place]);
  if (!state.setup.done) return <Setup />;
  const Screen = SCREENS[current]?.Screen ?? Heroes;
  const { updating, data, heroes, match } = state;
  const shown = heroes.find(({ id }) => id === (heroId || match?.hero?.id));
  return (
    <div className="shell" style={tint(shown?.art.color)}>
      <header className="bar">
        <a href="#heroes" className="brand">
          <Icon name="logo" size={32} />
          Hexed
        </a>
        <Finder heroes={heroes} />
        <p className={`status ${match ? "live" : ""}`} role="status">
          {state.status}
        </p>
        {state.update.status === "ready" && !match && <Restart next={state.update.next} />}
        {!state.gameOpen && <Play />}
        <Me isOpen={current === "profile"} />
        <Gear isOpen={current === "settings"} />
      </header>
      <Rail current={heroId ? `hero-${heroId}` : current} heroes={heroes} live={match !== null} />
      {updating && (
        <div className="progress" role="progressbar" aria-valuemax={updating.total} aria-valuenow={updating.done}>
          <span style={{ scale: `${updating.done / Math.max(1, updating.total)} 1` }} />
        </div>
      )}
      <main key={place} ref={main} tabIndex={-1}>
        {state.notices.map((notice) => (
          <Notified key={notice.id} notice={notice} />
        ))}
        <Guard>{heroId ? <Hero heroId={heroId} /> : <Screen />}</Guard>
      </main>
      <footer>
        <p>
          {updating
            ? `Calculating today's builds: ${updating.done} of ${updating.total} heroes`
            : data.at
              ? `Builds updated ${when(data.at)}`
              : "The builds were not calculated yet"}
          {data.offline && ". Some heroes still wait for new data"}
        </p>
        {bridge.scenario && <Scenarios />}
      </footer>
    </div>
  );
}

function Me({ isOpen }: { isOpen: boolean }) {
  const profile = useProfile();
  return (
    <a
      href="#profile"
      className="me"
      title={profile?.person?.name ?? "Your profile"}
      aria-label="Your profile"
      aria-current={isOpen ? "page" : undefined}
    >
      <Avatar profile={profile} size={34} />
    </a>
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
  return (
    <nav className="rail" aria-label="Screens">
      {MAIN.map((key, index) => {
        const screen = SCREENS[key];
        return (
          screen && (
            <a
              key={key}
              href={`#${key}`}
              style={{ "--tone": screen.tone } as CSSProperties}
              title={`Ctrl+${index + 1}`}
              aria-current={key === current ? "page" : undefined}
            >
              <Icon name={screen.icon} size={27} />
              <span>{screen.name}</span>
              {key === "match" && live && <i title="A match is running" />}
            </a>
          )
        );
      })}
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

/** Goes to any hero from any screen. Ctrl+K puts the cursor here, and Ctrl+1 to Ctrl+5 open the screens. */
function Finder({ heroes }: { heroes: HeroRow[] }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent): void => {
      if (!event.ctrlKey) return;
      const screen = MAIN[Number(event.key) - 1];
      if (screen) location.hash = screen;
      if (event.key === ",") location.hash = "settings";
      if (event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      box.current?.select();
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  const wanted = text.trim().toLowerCase();
  const found = wanted ? heroes.filter(({ name }) => name.toLowerCase().includes(wanted)).slice(0, 6) : [];
  const close = (): void => {
    setText("");
    box.current?.blur();
  };
  return (
    <search
      className="finder"
      onBlur={({ currentTarget, relatedTarget }) => currentTarget.contains(relatedTarget) || setText("")}
    >
      <Icon name="search" size={18} />
      <input
        id="finder"
        ref={box}
        value={text}
        placeholder="Find a hero"
        aria-label="Find a hero"
        autoComplete="off"
        role="combobox"
        aria-expanded={found.length > 0}
        aria-controls="found"
        aria-activedescendant={found[active] && `found-${found[active].id}`}
        onChange={({ target }) => {
          setText(target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          const hero = found[active];
          if (step && found.length > 0) setActive((active + step + found.length) % found.length);
          else if (event.key === "Enter" && hero) location.hash = `hero-${hero.id}`;
          if (step) event.preventDefault();
          if (event.key === "Escape" || (event.key === "Enter" && hero)) close();
        }}
      />
      <kbd>Ctrl K</kbd>
      {found.length > 0 && (
        <div id="found" role="listbox" aria-label="Heroes">
          {found.map((hero, index) => (
            <a
              key={hero.id}
              id={`found-${hero.id}`}
              role="option"
              aria-selected={index === active}
              tabIndex={-1}
              href={`#hero-${hero.id}`}
              className={index === active ? "active" : ""}
              onClick={close}
            >
              <Face hero={hero} size={36} />
              <span className="dim">{hero.styles.map(({ name }) => name).join(" or ")}</span>
            </a>
          ))}
        </div>
      )}
    </search>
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
