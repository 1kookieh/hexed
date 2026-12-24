import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import type { Action, ModRow, Settings as Values, UpdateView } from "../../core/contract.ts";
import { bridge, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon, type IconName } from "../design/icons.tsx";
import { Answer, Button, Choice, Picture, Switch } from "../design/ui.tsx";
import { when } from "../format.ts";
import { setPreference, usePreference, useTheme } from "../preferences.ts";
import "./settings.css";

const PARTS = {
  match: { name: "Matches", icon: "match", Part: InMatch },
  builds: { name: "Builds", icon: "builds", Part: Builds },
  game: { name: "Game and mods", icon: "folder", Part: Game },
  look: { name: "Look", icon: "look", Part: Look },
  app: { name: "App", icon: "settings", Part: App },
  data: { name: "Backups", icon: "shield", Part: Data },
} as const satisfies Record<string, { name: string; icon: IconName; Part: ComponentType }>;
type Part = keyof typeof PARTS;
const KEYS = Object.keys(PARTS) as Part[];
const change = (next: Partial<Values>): Action => ({ type: "settings", settings: next });

/** Every option is on one page. The list on the left goes to a part, and follows the scroll. */
export function Settings() {
  // The address says which part to show, so that other screens can link to it.
  const wanted = location.hash.split("-")[1];
  const [seen, setSeen] = useState<string>(KEYS[0] ?? "");
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const parts = [...(page.current?.querySelectorAll("section") ?? [])];
    const main = page.current?.closest("main");
    if (!main) return;
    const follow = (): void => {
      const line = main.getBoundingClientRect().top + main.clientHeight * 0.3;
      // The last part is too short to ever reach the line.
      const isEnd = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 4;
      const top = isEnd ? parts.at(-1) : parts.findLast((part) => part.getBoundingClientRect().top <= line);
      if (top) setSeen(top.id.replace("part-", ""));
    };
    main.addEventListener("scroll", follow, { passive: true });
    return () => main.removeEventListener("scroll", follow);
  }, []);
  const isOpen = useRef(false);
  useEffect(() => {
    // On arrival it jumps: the list of mods loads during a slow scroll, and moves the place it goes to.
    const behavior = isOpen.current ? "smooth" : "instant";
    isOpen.current = true;
    if (wanted) document.getElementById(`part-${wanted}`)?.scrollIntoView({ behavior });
  }, [wanted]);
  return (
    <div className="page settings" ref={page}>
      <nav aria-label="Parts of the settings">
        <h1>Settings</h1>
        {KEYS.map((key) => (
          <a
            key={key}
            href={`#settings-${key}`}
            aria-current={key === seen ? "true" : undefined}
            onClick={() => document.getElementById(`part-${key}`)?.scrollIntoView({ behavior: "smooth" })}
          >
            <Icon name={PARTS[key].icon} size={20} />
            {PARTS[key].name}
          </a>
        ))}
      </nav>
      <div>
        {KEYS.map((key) => {
          const { name, Part } = PARTS[key];
          return (
            <section key={key} id={`part-${key}`} aria-labelledby={`title-${key}`}>
              <h2 id={`title-${key}`}>{name}</h2>
              <div className="lines">
                <Part />
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A new rank means new builds for every hero, so it takes a second click. */
function Ranks() {
  const { settings, ranks } = useAppState();
  const { run, busy, result } = useAction();
  const [picked, setPicked] = useState(settings.minBadge);
  const wanted = ranks.find(({ badge }) => badge === picked);
  return (
    <div className="line ranks">
      <div>
        <h3>Minimum rank</h3>
        <p>Builds and win rates only use matches from this rank up.</p>
      </div>
      {wanted && picked !== settings.minBadge ? (
        <div>
          <Button kind="main" busy={busy} onClick={() => void run(change({ minBadge: picked }))}>
            {`Use ${wanted.name}`}
          </Button>
          <Answer result={result} />
        </div>
      ) : (
        <Answer result={result} />
      )}
      <ul aria-label="Minimum rank">
        {ranks.map(({ badge, name, image }) => (
          <li key={badge}>
            <button aria-pressed={badge === picked} onClick={() => setPicked(badge)}>
              <Picture src={image} />
              {name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Builds() {
  const { data, updating } = useAppState();
  return (
    <>
      <Ranks />
      <Line
        name="Daily update"
        text={`Every day at 04:00, or when the app opens after that. ${data.at ? `Last one ${when(data.at)}.` : "It did not run yet."}`}
      >
        {(run, busy) => (
          <Button busy={busy || updating !== null} onClick={() => run({ type: "update-bases" })}>
            {updating ? `${updating.done} of ${updating.total} heroes` : "Update now"}
          </Button>
        )}
      </Line>
      <Line name="Remove the Hexed builds" text="Your own builds stay.">
        {(run, busy) => (
          <Sure busy={busy} label="Remove" sure="Yes, remove them" onSure={() => run({ type: "remove-builds" })} />
        )}
      </Line>
    </>
  );
}

function InMatch() {
  const { settings, mod, paused } = useAppState();
  return (
    <>
      <Toggle
        name="Notify me when a build is ready"
        text="Windows notification at the start of a match."
        on={settings.notify}
        set={(notify) => change({ notify })}
      />
      {mod === "missing" && (
        <Toggle
          name="Copy match builds automatically"
          text="Then paste in the shop: edit a build, paste, save."
          on={settings.autoCopy}
          set={(autoCopy) => change({ autoCopy })}
        />
      )}
      <Toggle
        name="Select the Hexed build"
        text="After each daily update, every hero starts with the Hexed build selected."
        on={settings.keepSelected}
        set={(keepSelected) => change({ keepSelected })}
      />
      <Toggle
        name="Pause Hexed"
        text="No match builds and no installs while this is on."
        on={paused}
        set={(on) => ({ type: "pause", paused: on })}
      />
    </>
  );
}

const MOD = {
  active: "Working. The build installs when you open the shop.",
  installed: "Installed. Match builds go in when you open the shop.",
  missing: "Without it, you paste match builds in the shop yourself.",
};
const MOD_STATE: Record<ModRow["state"], string> = {
  ours: "Hexed",
  on: "On",
  off: "Turned off",
  rival: "Conflicts with Hexed",
};

function Game() {
  const { settings, mod, folders, gameOpen, setup } = useAppState();
  const [changes, setChanges] = useState(0);
  const changed = (): void => setChanges((times) => times + 1);
  const mods = useLoaded(() => bridge.mods(), `${folders.game} ${mod} ${changes}`);
  const closed = gameOpen ? "Close Deadlock first" : undefined;
  return (
    <>
      <Line name="Game folder" text={folders.game ?? "Deadlock was not found. Choose its folder."} onDone={changed}>
        {(run, busy) => (
          <div className="sure">
            {folders.chosen && (
              <Button
                kind="quiet"
                busy={busy}
                disabled={gameOpen}
                title={closed}
                onClick={() => run({ type: "game-folder", choose: false })}
              >
                Find it for me
              </Button>
            )}
            {folders.game && <Button onClick={() => run({ type: "open-folder", folder: "game" })}>Open</Button>}
            <Button
              busy={busy}
              disabled={gameOpen}
              title={closed}
              onClick={() => run({ type: "game-folder", choose: true })}
            >
              {folders.game ? "Change" : "Choose"}
            </Button>
          </div>
        )}
      </Line>
      <Line name="Mod" text={MOD[mod]} onDone={changed}>
        {(run, busy) => (
          <Button
            busy={busy}
            disabled={gameOpen}
            title={closed}
            onClick={() => run({ type: "mod", install: mod === "missing" })}
          >
            {mod === "missing" ? "Install the mod" : "Remove the mod"}
          </Button>
        )}
      </Line>
      <div className="line mods">
        <div>
          <h3>Mods in the game folder</h3>
          <p>Hexed picks a free file name and leaves these alone.</p>
          {mods && mods.length > 0 ? (
            <ul>
              {mods.map(({ file, changes: kinds, state }) => (
                <li key={file} className={state}>
                  <strong>{file}</strong>
                  <span>{kinds.join(", ") || "Unreadable"}</span>
                  <em>{MOD_STATE[state]}</em>
                </li>
              ))}
            </ul>
          ) : (
            mods !== undefined && <p>No mods.</p>
          )}
        </div>
      </div>
      {setup.accounts.length > 1 && (
        <Line name="Steam account" text="Builds go to this account.">
          {(run) => (
            <select
              id="account"
              aria-label="Steam account"
              value={settings.accountId ?? ""}
              onChange={({ target }) => run({ type: "account", accountId: Number(target.value) })}
            >
              {setup.accounts.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Line>
      )}
    </>
  );
}

const THEMES = { christmas: "Christmas", classic: "Classic" };
const SIZES = { s100: "Normal", s112: "Large", s125: "Larger" };

function Look() {
  const size = usePreference("size");
  const contrast = usePreference("contrast");
  const calm = usePreference("calm");
  const theme = useTheme();
  return (
    <>
      <Row name="Theme" text="Christmas ends on January 6.">
        <Choice
          options={THEMES}
          value={theme as keyof typeof THEMES}
          onChange={(key) => setPreference("theme", key)}
          label="Theme"
        />
      </Row>
      <Row name="Text size">
        <Choice
          options={SIZES}
          value={`s${size}` as keyof typeof SIZES}
          onChange={(key) => setPreference("size", key.slice(1))}
          label="Text size"
        />
      </Row>
      <Row name="Stronger contrast" text="Brighter text and clearer edges.">
        <Switch
          label="Stronger contrast"
          on={contrast === "strong"}
          onChange={(on) => setPreference("contrast", on ? "strong" : "normal")}
        />
      </Row>
      <Row name="Less motion" text="Also follows the Windows setting.">
        <Switch label="Less motion" on={calm === "yes"} onChange={(on) => setPreference("calm", on ? "yes" : "no")} />
      </Row>
      <Row name="Keyboard" text="Ctrl+K searches. Ctrl+1 to Ctrl+6 switch screens. Ctrl+comma opens Settings.">
        {null}
      </Row>
    </>
  );
}

const UPDATE: Record<UpdateView["status"], (next: string) => string> = {
  none: () => "",
  downloading: (next) => ` Version ${next} is downloading.`,
  ready: (next) => ` Version ${next} is ready.`,
  available: (next) => ` Version ${next} is out.`,
};

function App() {
  const { settings, update, hasApiKey, needsRestart } = useAppState();
  const canApply = update.status === "ready" || update.status === "available";
  return (
    <>
      <Line name="Version" text={`You have ${update.version}.${UPDATE[update.status](update.next ?? "")}`}>
        {(run, busy) => (
          <Button
            kind={canApply ? "main" : "plain"}
            busy={busy || update.status === "downloading"}
            onClick={() => run({ type: "update", step: canApply ? "apply" : "check" })}
          >
            {update.status === "ready"
              ? "Restart and update"
              : update.status === "available"
                ? "Get the new version"
                : "Check for updates"}
          </Button>
        )}
      </Line>
      <Toggle
        name="Automatic updates"
        text="Downloads outside matches and installs on restart."
        on={settings.autoUpdate}
        set={(autoUpdate) => change({ autoUpdate })}
      />
      <Toggle
        name="Start with Windows"
        text="Starts in the tray."
        on={settings.startWithWindows}
        set={(startWithWindows) => change({ startWithWindows })}
      />
      <Toggle
        name="Close to tray"
        text="Hexed has to be running to make match builds."
        on={settings.closeToTray}
        set={(closeToTray) => change({ closeToTray })}
      />
      <Line name="Hardware acceleration" text="Turn off if the window flickers or stays black. Needs a restart.">
        {(run, busy) => (
          <>
            {needsRestart && (
              <Button kind="main" busy={busy} onClick={() => run({ type: "restart" })}>
                Restart now
              </Button>
            )}
            <Switch
              label="Hardware acceleration"
              on={settings.hardwareAcceleration}
              onChange={(hardwareAcceleration) => run(change({ hardwareAcceleration }))}
            />
          </>
        )}
      </Line>
      <Line name="API key" text="Optional, from deadlock-api.com. The public limits are enough for normal use.">
        {(run, busy) => <ApiKey hasKey={hasApiKey} busy={busy} onSave={(key) => run({ type: "api-key", key })} />}
      </Line>
      <Line name="Setup" text="Run the first setup again.">
        {(run) => <Button onClick={() => run({ type: "setup-close", done: false })}>Open the setup</Button>}
      </Line>
    </>
  );
}

function Data() {
  const { data, gameOpen } = useAppState();
  const [changes, setChanges] = useState(0);
  const backups = useLoaded(() => bridge.backups(), `${data.at} ${changes}`);
  return (
    <>
      <Line name="Every copy" text="Game files from before Hexed changed them.">
        {(run) => <Button onClick={() => run({ type: "open-folder", folder: "backups" })}>Open the folder</Button>}
      </Line>
      {backups?.slice(0, 8).map(({ id, at, label }) => (
        <Line key={id} name={label} text={when(at)} onDone={() => setChanges(changes + 1)}>
          {(run, busy) => (
            <Sure
              busy={busy}
              label="Restore"
              sure="Yes, put it back"
              disabled={gameOpen}
              onSure={() => run({ type: "restore", id })}
            />
          )}
        </Line>
      ))}
    </>
  );
}

const Row = ({ name, text, children }: { name: string; text?: string; children: ReactNode }) => (
  <div className="line">
    <div>
      <h3>{name}</h3>
      {text && <p>{text}</p>}
    </div>
    {children}
  </div>
);

const Toggle = ({ name, text, on, set }: { name: string; text: string; on: boolean; set(on: boolean): Action }) => (
  <Line name={name} text={text}>
    {(run) => <Switch label={name} on={on} onChange={(next) => run(set(next))} />}
  </Line>
);

/** One setting, with its own answer below it. */
function Line({
  name,
  text,
  onDone,
  children,
}: {
  name: string;
  text: string;
  onDone?(): void;
  children(run: (action: Action) => void, busy: boolean): ReactNode;
}) {
  const { run, busy, result } = useAction();
  return (
    <div className="line">
      <div>
        <h3>{name}</h3>
        <p>{text}</p>
        <Answer result={result} />
      </div>
      {children((action) => void run(action).then(onDone), busy)}
    </div>
  );
}

function ApiKey({ hasKey, busy, onSave }: { hasKey: boolean; busy: boolean; onSave(key: string): void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="api-key"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text.trim());
        setText("");
      }}
    >
      <input
        id="api-key"
        type="password"
        className="field"
        autoComplete="off"
        aria-label="API key"
        placeholder={hasKey ? "A key is saved" : "Paste the key"}
        value={text}
        onChange={({ target }) => setText(target.value)}
      />
      <Button submit busy={busy} disabled={!text.trim() && !hasKey}>
        {hasKey && !text.trim() ? "Remove" : "Save"}
      </Button>
    </form>
  );
}

/** Asks once more, in the same place. */
function Sure({
  label,
  sure,
  busy,
  disabled = false,
  onSure,
}: {
  label: string;
  sure: string;
  busy: boolean;
  disabled?: boolean;
  onSure(): void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <div
      className="sure"
      onBlur={({ currentTarget, relatedTarget }) => currentTarget.contains(relatedTarget) || setAsking(false)}
    >
      <Button
        busy={busy}
        disabled={disabled}
        title={disabled ? "Close Deadlock first" : undefined}
        onClick={() => setAsking(!asking)}
      >
        {asking ? "Cancel" : label}
      </Button>
      {asking && (
        <Button
          kind="main"
          onClick={() => {
            setAsking(false);
            onSure();
          }}
        >
          {sure}
        </Button>
      )}
    </div>
  );
}
