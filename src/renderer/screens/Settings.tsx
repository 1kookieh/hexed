import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import type { Action, ModRow, Settings as Values, UpdateView } from "../../core/contract.ts";
import { bridge, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon, type IconName } from "../design/icons.tsx";
import { Answer, Button, Choice, Picture, Switch } from "../design/ui.tsx";
import { when } from "../format.ts";
import { setPreference, usePreference } from "../preferences.ts";
import "./settings.css";

const PARTS = {
  match: { name: "Matches", icon: "match", Part: InMatch },
  builds: { name: "Builds", icon: "cards", Part: Builds },
  game: { name: "Game and mods", icon: "folder", Part: Game },
  look: { name: "Look", icon: "heroes", Part: Look },
  app: { name: "App", icon: "settings", Part: App },
  data: { name: "Backups", icon: "history", Part: Data },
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
  useEffect(() => {
    if (wanted) document.getElementById(`part-${wanted}`)?.scrollIntoView({ behavior: "smooth" });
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
        <h3>Whose matches count</h3>
        <p>The builds and every number in the app come from matches at this rank and above.</p>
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
      <ul aria-label="Whose matches count">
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
      <Line name="Remove the Hexed builds" text="Takes them out of My Builds. Your own builds stay.">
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
        name="Tell me when the build is ready"
        text="A Windows notification at the start of each match."
        on={settings.notify}
        set={(notify) => change({ notify })}
      />
      {mod === "missing" && (
        <Toggle
          name="Copy the match build by itself"
          text="As soon as the build is ready, you can paste it in the shop: edit a build, paste and save."
          on={settings.autoCopy}
          set={(autoCopy) => change({ autoCopy })}
        />
      )}
      <Toggle
        name="Always start from the base"
        text="Each time the builds are updated, the game opens with a base of the hero selected."
        on={settings.keepSelected}
        set={(keepSelected) => change({ keepSelected })}
      />
      <Toggle
        name="Pause Hexed"
        text="It stops reading matches and touches nothing in the game until you turn this off."
        on={paused}
        set={(on) => ({ type: "pause", paused: on })}
      />
    </>
  );
}

const MOD = {
  active: "It works in this match: the build goes in when you open the shop.",
  installed: "Installed. The build of each match goes in when you open the shop.",
  missing: "Without it, the app copies the build of each match, and you paste it in the shop.",
};
const MOD_STATE: Record<ModRow["state"], string> = {
  ours: "Hexed",
  on: "On",
  off: "Turned off",
  rival: "Changes the same page of the shop",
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
          <p>Hexed reads these names first, and takes one that no other mod has. It never changes your other mods.</p>
          {mods && mods.length > 0 ? (
            <ul>
              {mods.map(({ file, changes: kinds, state }) => (
                <li key={file} className={state}>
                  <strong>{file}</strong>
                  <span>{kinds.join(", ") || "It could not be read"}</span>
                  <em>{MOD_STATE[state]}</em>
                </li>
              ))}
            </ul>
          ) : (
            mods !== undefined && <p>There are no mods.</p>
          )}
        </div>
      </div>
      {setup.accounts.length > 1 && (
        <Line name="Steam account" text="The account that gets the builds.">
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

const SIZES = { s100: "Normal", s112: "Large", s125: "Larger" };

function Look() {
  const size = usePreference("size");
  const contrast = usePreference("contrast");
  const calm = usePreference("calm");
  return (
    <>
      <Row name="Text size" text="Makes everything on the screen larger.">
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
      <Row name="Less motion" text="Nothing slides or grows. The setting of Windows also counts.">
        <Switch label="Less motion" on={calm === "yes"} onChange={(on) => setPreference("calm", on ? "yes" : "no")} />
      </Row>
      <Row
        name="Keyboard"
        text="Ctrl+K finds a hero. Ctrl+1 to Ctrl+5 open the screens, and Ctrl+comma opens Settings. Tab reaches every button."
      >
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
  const { settings, update, hasApiKey } = useAppState();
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
                : "Look for updates"}
          </Button>
        )}
      </Line>
      <Toggle
        name="Update by itself"
        text="New versions download in the background, never during a match, and go in when the app restarts."
        on={settings.autoUpdate}
        set={(autoUpdate) => change({ autoUpdate })}
      />
      <Toggle
        name="Start with Windows"
        text="The app waits next to the clock."
        on={settings.startWithWindows}
        set={(startWithWindows) => change({ startWithWindows })}
      />
      <Toggle
        name="Keep running when the window closes"
        text="Without it, closing the window quits, and the builds of your matches stop."
        on={settings.closeToTray}
        set={(closeToTray) => change({ closeToTray })}
      />
      <Line
        name="API key"
        text="Optional, from deadlock-api.com. Without one, this computer uses the public limits, and that is enough."
      >
        {(run, busy) => <ApiKey hasKey={hasApiKey} busy={busy} onSave={(key) => run({ type: "api-key", key })} />}
      </Line>
      <Line name="Setup" text="The steps of the first launch. Run them again when something is missing.">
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
      <Line name="Every copy" text="A copy of each game file, from before Hexed changed it.">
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

const Row = ({ name, text, children }: { name: string; text: string; children: ReactNode }) => (
  <div className="line">
    <div>
      <h3>{name}</h3>
      <p>{text}</p>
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
