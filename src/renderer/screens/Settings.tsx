import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import type { Action, ModRow, Settings as Values, UpdateView } from "../../core/contract.ts";
import { bridge, useAction, useAppState, useChoice, useLoaded } from "../bridge.ts";
import { Icon, type IconName } from "../design/icons.tsx";
import { Button, Choice, Picture, Switch } from "../design/ui.tsx";
import { when } from "../format.ts";
import "./settings.css";

const PARTS = {
  builds: { name: "Builds", icon: "builds", Part: Builds },
  match: { name: "Matches", icon: "match", Part: InMatch },
  game: { name: "Game and mods", icon: "folder", Part: Game },
  look: { name: "Look", icon: "look", Part: Look },
  app: { name: "App", icon: "settings", Part: App },
  advanced: { name: "Advanced", icon: "shield", Part: Advanced },
} as const satisfies Record<string, { name: string; icon: IconName; Part: ComponentType }>;
type Part = keyof typeof PARTS;
const KEYS = Object.keys(PARTS) as Part[];
const change = (next: Partial<Values>): Action => ({ type: "settings", settings: next });

/** How long the answer of a button takes the place of its description. */
const ANSWER_MS = 5000;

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
      <nav className="marked" aria-label="Parts of the settings">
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

/** A new rank means new builds for every hero. The engine waits a few seconds, so trying some of them costs nothing. */
function Ranks() {
  const { settings, ranks, rankChange } = useAppState();
  const { value, choose } = useChoice(settings.minBadge, (minBadge) => change({ minBadge }));
  return (
    <div className="line ranks">
      <div>
        <h3>Rank of the builds</h3>
        {!rankChange && <p>The builds come from matches of this rank and higher.</p>}
        <p className="answer" role="status">
          {rankChange}
        </p>
      </div>
      <ul className="marked" aria-label="Rank of the builds">
        {ranks.map(({ badge, name, image }) => (
          <li key={badge}>
            <button aria-pressed={badge === value} onClick={() => badge !== value && choose(badge)}>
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
  const { settings, data, updating } = useAppState();
  return (
    <>
      <Ranks />
      <Toggle
        name="Start matches on the Hexed build"
        text="Each update selects it for every hero. With this off, the game keeps the build you used last."
        on={settings.keepSelected}
        set={(keepSelected) => change({ keepSelected })}
      />
      <Line
        name="Daily update"
        text={`New builds for every hero, each day after 04:00. ${data.at ? `Last one ${when(data.at)}.` : "It did not run yet."}`}
      >
        {(run, busy) => (
          <Button busy={busy || updating !== null} onClick={() => run({ type: "update-bases" })}>
            {updating ? `${updating.done} of ${updating.total} heroes` : "Update now"}
          </Button>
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
        text="A Windows notification when the build against the enemy team is done."
        on={settings.notify}
        set={(notify) => change({ notify })}
      />
      {mod === "missing" && (
        <Toggle
          name="Copy the match build for me"
          text="You do not have the shop mod. The build goes to the clipboard, and you paste it in the shop."
          on={settings.autoCopy}
          set={(autoCopy) => change({ autoCopy })}
        />
      )}
      <Toggle
        name="Pause Hexed"
        text="No match builds and no automatic changes to the game, until you turn this off."
        on={paused}
        set={(on) => ({ type: "pause", paused: on })}
      />
    </>
  );
}

const MOD = {
  active: "Working in this game. The build of the match goes in when you open the shop.",
  installed: "Installed. In a match, the build goes in when you open the shop.",
  missing: "Puts the build of each match in the shop for you. Without it, you paste the build there yourself.",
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
      <Line name="Shop mod" text={gameOpen ? `${MOD[mod]} Close Deadlock to change this.` : MOD[mod]} onDone={changed}>
        {(run, busy) => (
          <Button
            busy={busy}
            disabled={gameOpen || !folders.game}
            title={closed}
            onClick={() => run({ type: "mod", install: mod === "missing" })}
          >
            {mod === "missing" ? "Install the mod" : "Remove the mod"}
          </Button>
        )}
      </Line>
      {mods && mods.length > 0 && <Mods mods={mods} />}
      {setup.accounts.length > 1 && <Account id={settings.accountId} accounts={setup.accounts} />}
    </>
  );
}

function Mods({ mods }: { mods: ModRow[] }) {
  const rivals = mods.filter(({ state }) => state === "rival").length;
  return (
    <More
      name="Mods in the game folder"
      text={`${mods.length === 1 ? "1 file" : `${mods.length} files`}. ${
        rivals > 0 ? `${rivals} of them also change the shop.` : "None of them gets in the way of Hexed."
      }`}
      open={rivals > 0}
    >
      <ul className="mods">
        {mods.map(({ file, changes: kinds, state }) => (
          <li key={file} className={state}>
            <strong>{file}</strong>
            <span>{kinds.join(", ") || "Unreadable"}</span>
            <em>{MOD_STATE[state]}</em>
          </li>
        ))}
      </ul>
    </More>
  );
}

function Account({ id, accounts }: { id: number | null; accounts: { id: number; name: string }[] }) {
  const { value, choose } = useChoice(id ?? 0, (accountId) => ({ type: "account", accountId }));
  return (
    <Row name="Steam account" text="The builds go to this account.">
      <select
        id="account"
        aria-label="Steam account"
        value={value || ""}
        onChange={({ target }) => choose(Number(target.value))}
      >
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
      </select>
    </Row>
  );
}

const THEMES = { season: "By season", christmas: "Christmas", classic: "Classic" };
const SIZES = { s100: "Normal", s112: "Large", s125: "Larger" };

function Look() {
  const { settings } = useAppState();
  const theme = useChoice(settings.theme, (next) => change({ theme: next }));
  const size = useChoice(settings.textSize, (textSize) => change({ textSize }));
  return (
    <>
      <Row name="Theme" text="By season shows Christmas from December 1 to January 6, and Classic on the other days.">
        <Choice options={THEMES} value={theme.value} onChange={theme.choose} label="Theme" />
      </Row>
      <Row name="Text size" text="Makes everything in the window larger.">
        <Choice
          options={SIZES}
          value={`s${size.value}`}
          onChange={(key) => size.choose(Number(key.slice(1)) as Values["textSize"])}
          label="Text size"
        />
      </Row>
      <Toggle
        name="Stronger contrast"
        text="Brighter text and clearer edges."
        on={settings.strongContrast}
        set={(strongContrast) => change({ strongContrast })}
      />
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
  const { settings, update } = useAppState();
  const canApply = update.status === "ready" || update.status === "available";
  return (
    <>
      <Line name="Version" text={`You have ${update.version}.${UPDATE[update.status](update.next ?? "")}`}>
        {(run, busy) =>
          update.reachable && (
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
          )
        }
      </Line>
      {update.reachable && (
        <Toggle
          name="Automatic updates"
          text="New versions download by themselves, and go in when Hexed restarts."
          on={settings.autoUpdate}
          set={(autoUpdate) => change({ autoUpdate })}
        />
      )}
      <Toggle
        name="Start with Windows"
        text="Hexed opens next to the clock, without a window. Then it is ready before your first match."
        on={settings.startWithWindows}
        set={(startWithWindows) => change({ startWithWindows })}
      />
      <Toggle
        name="Keep running when I close the window"
        text="Hexed stays next to the clock, because it makes your match builds while you play."
        on={settings.closeToTray}
        set={(closeToTray) => change({ closeToTray })}
      />
      <Graphics />
    </>
  );
}

function Graphics() {
  const { settings, needsRestart, match } = useAppState();
  const { value, choose } = useChoice(settings.hardwareAcceleration, (hardwareAcceleration) =>
    change({ hardwareAcceleration }),
  );
  const { run, busy } = useAction();
  return (
    <Row
      name="Hardware acceleration"
      text="The graphics card draws the window. Turn it off to leave the card to the game: the snow and the animations stop too."
    >
      {needsRestart && (
        <Button kind="main" busy={busy} disabled={match !== null} onClick={() => void run({ type: "restart" })}>
          {match ? "Restart after the match" : "Restart to apply"}
        </Button>
      )}
      <Switch label="Hardware acceleration" on={value} onChange={choose} />
    </Row>
  );
}

function Advanced() {
  const { hasApiKey, data, gameOpen, folders } = useAppState();
  const [changes, setChanges] = useState(0);
  const backups = useLoaded(() => bridge.backups(), `${data.at} ${changes}`);
  return (
    <>
      <Line name="API key" text="Optional, from deadlock-api.com.">
        {(run, busy) => <ApiKey hasKey={hasApiKey} busy={busy} onSave={(key) => run({ type: "api-key", key })} />}
      </Line>
      <Line
        name="First setup"
        text="The steps that find the game and put in the mod and the builds. You can run any of them again."
      >
        {(run) => <Button onClick={() => run({ type: "setup-close", done: false })}>Open the setup</Button>}
      </Line>
      <Line
        name="Remove the Hexed builds"
        text={`Takes them out of My Builds. The builds you made stay.${gameOpen ? " Close Deadlock first." : ""}`}
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={gameOpen || !folders.game}
            label="Remove"
            sure="Yes, remove them"
            onSure={() => run({ type: "remove-builds" })}
          />
        )}
      </Line>
      <More
        name="Backups"
        text={`Hexed copies each game file before it changes it. ${backups?.[0] ? `Last copy ${when(backups[0].at)}.` : "No copies yet."}`}
      >
        <Line
          name="All the copies"
          text={`The oldest ones are only in the folder.${gameOpen ? " Close Deadlock to put one back." : ""}`}
        >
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
      </More>
    </>
  );
}

function Row({ name, text, children }: { name: string; text: string; children: ReactNode }) {
  return (
    <div className="line">
      <div>
        <h3>{name}</h3>
        <p>{text}</p>
      </div>
      <div className="control">{children}</div>
    </div>
  );
}

function Toggle({ name, text, on, set }: { name: string; text: string; on: boolean; set(on: boolean): Action }) {
  const { value, choose } = useChoice(on, set);
  return (
    <Row name={name} text={text}>
      <Switch label={name} on={value} onChange={choose} />
    </Row>
  );
}

/** Something to do. Its answer takes the place of the description, so that nothing on the page moves. */
function Line({
  name,
  text,
  onDone,
  children,
}: {
  name: string;
  text: string;
  onDone?(): void;
  children(run: (action: Action) => Promise<boolean>, busy: boolean): ReactNode;
}) {
  const { run, busy, result } = useAction();
  const [old, setOld] = useState(result);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setOld(result), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const answer = result?.text && result !== old ? result : null;
  return (
    <div className="line">
      <div>
        <h3>{name}</h3>
        {!answer && <p>{text}</p>}
        <p className="answer" role="status">
          {answer?.text}
        </p>
      </div>
      <div className="control">
        {children(async (action) => {
          const ok = await run(action);
          onDone?.();
          return ok;
        }, busy)}
      </div>
    </div>
  );
}

/** A long list that few people need stays closed. */
function More({ name, text, open, children }: { name: string; text: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary className="line">
        <div>
          <h3>{name}</h3>
          <p>{text}</p>
        </div>
        <Icon name="down" size={20} />
      </summary>
      {children}
    </details>
  );
}

function ApiKey({ hasKey, busy, onSave }: { hasKey: boolean; busy: boolean; onSave(key: string): Promise<boolean> }) {
  const [text, setText] = useState("");
  return (
    <form
      className="api-key"
      onSubmit={(event) => {
        event.preventDefault();
        // A key has no spaces and no other alphabets: what came along with the copy goes away.
        void onSave(text.replace(/[^\x21-\x7e]/g, "").slice(0, 200)).then((ok) => ok && setText(""));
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
