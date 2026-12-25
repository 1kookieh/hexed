import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Action, ModRow, Settings as Values, UpdateView } from "../../core/contract.ts";
import { LANGUAGE_CODES, LANGUAGES, plural, t } from "../../core/text.ts";
import { bridge, useAction, useAppState, useChoice, useLoaded } from "../bridge.ts";
import { Guard } from "../design/Guard.tsx";
import { Icon } from "../design/icons.tsx";
import { Button, Choice, Picture, Switch } from "../design/ui.tsx";
import { when } from "../format.ts";
import { themeOf } from "../look.ts";
import "./settings.css";

const change = (next: Partial<Values>): Action => ({ type: "settings", settings: next });

/** How long the answer of a button takes the place of its description. */
const ANSWER_MS = 5000;
/** The panel is still there while it slides out. */
const LEAVE_MS = 200;

/** A panel over the screen that is open, with every option in one list. "part" is where it opens; null closes it. */
export function Settings({ part, onClose }: { part: string | null; onClose(): void }) {
  const isOpen = part !== null;
  const [isThere, setThere] = useState(isOpen);
  if (isOpen && !isThere) setThere(true);
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => void (close.current = onClose));
  useEffect(() => {
    if (!isOpen) {
      const timer = setTimeout(() => setThere(false), LEAVE_MS);
      return () => clearTimeout(timer);
    }
    const before = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    const leave = (event: KeyboardEvent): void => {
      // The first Esc closes the open list or the search of the bar, and never throws a typed key away.
      if (event.key !== "Escape" || document.querySelector("select:open")) return;
      if (!(event.target instanceof HTMLInputElement && event.target.value)) close.current();
    };
    window.addEventListener("keydown", leave);
    return () => {
      window.removeEventListener("keydown", leave);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, [isOpen]);
  useEffect(() => {
    if (part) document.getElementById(`part-${part}`)?.scrollIntoView();
  }, [part]);
  if (!isThere) return null;
  return (
    <>
      <div className="settings-behind" data-leaving={!isOpen || undefined} onClick={onClose} />
      <aside
        ref={panel}
        className="settings"
        role="dialog"
        aria-label={t("Settings")}
        tabIndex={-1}
        inert={!isOpen}
        data-leaving={!isOpen || undefined}
      >
        <header>
          <h1>{t("Settings")}</h1>
          <button type="button" aria-label={t("Close Settings")} title={t("Close Settings")} onClick={onClose}>
            <Icon name="shut" size={18} />
          </button>
        </header>
        <div className="settings-list">
          <Guard>
            <Part id="builds" name={t("Builds")}>
              <Builds />
            </Part>
            <Part id="match" name={t("Matches")}>
              <InMatch />
            </Part>
            <Part id="game" name={t("Game")}>
              <Game />
            </Part>
            <Part id="look" name={t("Look")}>
              <Look />
            </Part>
            <Part id="app" name={t("App")}>
              <App />
            </Part>
            <details className="care" id="part-care">
              <summary>
                <h2>{t("Backups and data")}</h2>
                <Icon name="down" size={20} />
              </summary>
              <Care />
            </details>
          </Guard>
        </div>
        <Version />
      </aside>
    </>
  );
}

function Part({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <section id={`part-${id}`} aria-labelledby={`title-${id}`}>
      <h2 id={`title-${id}`}>{name}</h2>
      {children}
    </section>
  );
}

/** Another rank asks the API for every hero again, so it counts from the next update on. */
function Ranks() {
  const { settings, ranks, rankChange } = useAppState();
  const { value, choose } = useChoice(settings.minBadge, (minBadge) => change({ minBadge }));
  return (
    <div className="line ranks">
      <h3>{t("Rank of the builds")}</h3>
      {!rankChange && <p>{t("The builds come from matches of this rank and higher.")}</p>}
      <p className="answer" role="status">
        {rankChange}
      </p>
      <ul className="marked" aria-label={t("Rank of the builds")}>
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
  const { settings } = useAppState();
  return (
    <>
      <Ranks />
      <Toggle
        name={t("Start on the Hexed build when none is selected")}
        text={t(
          "Only for heroes without a selected build. A build that you chose always stays. If it is a Hexed base, the match uses its version for the enemy team.",
        )}
        on={settings.keepSelected}
        set={(keepSelected) => change({ keepSelected })}
      />
    </>
  );
}

function InMatch() {
  const { settings, mod, paused } = useAppState();
  return (
    <>
      <Toggle name={t("Tell me when the build is ready")} on={settings.notify} set={(notify) => change({ notify })} />
      {settings.notify && (
        <Toggle
          name={t("Sound of the notification")}
          on={settings.notifySound}
          set={(notifySound) => change({ notifySound })}
        />
      )}
      <Toggle
        name={t("Show the window when the build is ready")}
        text={t("For a second screen. The game keeps the keyboard.")}
        on={settings.showOnMatch}
        set={(showOnMatch) => change({ showOnMatch })}
      />
      <Toggle
        name={t("Show my game on Discord")}
        text={t("Your hero, your party and the time, with the icon of Hexed.")}
        on={settings.discord}
        set={(discord) => change({ discord })}
      />
      {mod === "missing" && (
        <Toggle
          name={t("Copy the match build for me")}
          text={t("You do not have the shop mod. The build goes to the clipboard, and you paste it in the shop.")}
          on={settings.autoCopy}
          set={(autoCopy) => change({ autoCopy })}
        />
      )}
      <Toggle
        name={t("Pause Hexed")}
        text={t("No match builds and no automatic changes to the game, until you turn this off.")}
        on={paused}
        set={(on) => ({ type: "pause", paused: on })}
      />
    </>
  );
}

const MOD = {
  active: t("Working in this game. The build of the match goes in when you open the shop."),
  installed: t("Installed. In a match, the build goes in when you open the shop."),
  missing: `${t("Puts the build of each match in the shop for you. Without it, you paste the build there yourself.")} ${t(
    "Valve has no published rules about mods, so this is at the risk of your account.",
  )}`,
};
const MOD_STATE: Record<ModRow["state"], string> = {
  ours: "Hexed",
  on: t("On"),
  off: t("Turned off"),
  rival: t("Conflicts with Hexed"),
};

function Game() {
  const { settings, mod, folders, gameOpen, setup, hasBroker } = useAppState();
  const [changes, setChanges] = useState(0);
  const changed = (): void => setChanges((times) => times + 1);
  const mods = useLoaded(() => bridge.mods(), `${folders.game} ${mod} ${changes}`);
  const closed = gameOpen ? t("Close Deadlock first") : undefined;
  return (
    <>
      <Line
        name={t("Game folder")}
        text={folders.game ?? t("Deadlock was not found. Choose its folder.")}
        onDone={changed}
      >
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
                {t("Find it for me")}
              </Button>
            )}
            {folders.game && <Button onClick={() => run({ type: "open-folder", folder: "game" })}>{t("Open")}</Button>}
            <Button
              busy={busy}
              disabled={gameOpen}
              title={closed}
              onClick={() => run({ type: "game-folder", choose: true })}
            >
              {folders.game ? t("Change") : t("Choose")}
            </Button>
          </div>
        )}
      </Line>
      <Line
        name={t("Shop mod")}
        text={gameOpen ? t("{mod} Close Deadlock to change this.", { mod: MOD[mod] }) : MOD[mod]}
        onDone={changed}
      >
        {(run, busy) => (
          <Button
            busy={busy}
            disabled={gameOpen || !folders.game}
            title={closed}
            onClick={() => run({ type: "mod", install: mod === "missing" })}
          >
            {mod === "missing" ? t("Install the mod") : t("Remove the mod")}
          </Button>
        )}
      </Line>
      {hasBroker && mod !== "missing" && (
        <Toggle
          name={t("Broker in the game")}
          text={t(
            "The grade and the pick rate under each item that he offers, from red to green. A change goes in when Deadlock is closed.",
          )}
          on={settings.brokerLabels}
          set={(brokerLabels) => change({ brokerLabels })}
        />
      )}
      {mods?.some(({ state }) => state === "rival") && <Mods mods={mods} />}
      {setup.accounts.length > 1 && <Account id={settings.accountId} accounts={setup.accounts} />}
    </>
  );
}

function Mods({ mods }: { mods: ModRow[] }) {
  const rivals = mods.filter(({ state }) => state === "rival").length;
  return (
    <More
      name={t("Mods in the game folder")}
      text={`${plural(mods.length, "1 file", "{n} files")}. ${
        rivals > 0
          ? plural(rivals, "{n} of them also changes the shop.", "{n} of them also change the shop.")
          : t("None of them gets in the way of Hexed.")
      }`}
      open={rivals > 0}
    >
      <ul className="mods">
        {mods.map(({ file, changes: kinds, state }) => (
          <li key={file} className={state}>
            <strong>{file}</strong>
            <span>{kinds.join(", ") || t("Unreadable")}</span>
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
    <Row name={t("Steam account")} text={t("The builds go to this account.")}>
      <select
        id="account"
        aria-label={t("Steam account")}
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

const THEMES = { season: t("By season"), christmas: t("Christmas"), classic: t("Classic") };
const SIZES = { s100: t("Normal"), s112: t("Large"), s125: t("Larger") };

function Look() {
  const { settings, language: spoken } = useAppState();
  const theme = useChoice(settings.theme, (next) => change({ theme: next }));
  const language = useChoice(settings.language, (next) => change({ language: next }));
  const size = useChoice(settings.textSize, (textSize) => change({ textSize }));
  return (
    <>
      <Row
        name={t("Theme")}
        text={t("By season shows Christmas from December 1 to January 6, and Classic on the other days.")}
      >
        <Choice options={THEMES} value={theme.value} onChange={theme.choose} label={t("Theme")} />
      </Row>
      {themeOf(settings.theme, new Date()) === "christmas" && (
        <Toggle name={t("Snow and lights")} on={settings.snow} set={(snow) => change({ snow })} />
      )}
      <Row name={t("Language")} text={t("Also for the names of heroes and items, and for the builds in the game.")}>
        {settings.language !== spoken && <RestartButton />}
        <select
          value={language.value}
          onChange={({ target }) => language.choose(target.value as Values["language"])}
          aria-label={t("Language")}
        >
          {LANGUAGE_CODES.map((code) => (
            <option key={code} value={code} lang={code}>
              {LANGUAGES[code].name}
            </option>
          ))}
        </select>
      </Row>
      <Row name={t("Text size")}>
        <Choice
          options={SIZES}
          value={`s${size.value}`}
          onChange={(key) => size.choose(Number(key.slice(1)) as Values["textSize"])}
          label={t("Text size")}
        />
      </Row>
      <Toggle
        name={t("Stronger contrast")}
        on={settings.strongContrast}
        set={(strongContrast) => change({ strongContrast })}
      />
    </>
  );
}

const UPDATE: Record<UpdateView["status"], (next: string) => string> = {
  none: () => "",
  downloading: (next) => t("Version {version} is downloading.", { version: next }),
  ready: (next) => t("Version {version} is ready.", { version: next }),
  available: (next) => t("Version {version} is out.", { version: next }),
  refused: (next) => t("Version {version} has no valid signature, so Hexed did not take it.", { version: next }),
};

/** At the foot of the panel, always in sight. */
function Version() {
  const { update } = useAppState();
  const { run, busy, result } = useAction();
  const canApply = update.status === "ready" || update.status === "available";
  return (
    <footer>
      <p role="status">
        <b>Hexed {update.version}</b> {UPDATE[update.status](update.next ?? "") || result?.text}
      </p>
      {update.reachable && (
        <Button
          kind={canApply ? "main" : "plain"}
          busy={busy || update.status === "downloading"}
          onClick={() => void run({ type: "update", step: canApply ? "apply" : "check" })}
        >
          {update.status === "ready"
            ? t("Restart and update")
            : update.status === "available"
              ? t("Get the new version")
              : t("Check for updates")}
        </Button>
      )}
    </footer>
  );
}

const SCREENS: Record<Values["startScreen"], string> = {
  match: t("Match"),
  lobby: t("Lobby"),
  planner: t("Planner"),
  heroes: t("Heroes"),
  items: t("Items"),
  profile: t("Profile"),
};

function App() {
  const { settings, update } = useAppState();
  const first = useChoice(settings.startScreen, (startScreen) => change({ startScreen }));
  return (
    <>
      <Row name={t("First screen")}>
        <select
          value={first.value}
          onChange={({ target }) => first.choose(target.value as Values["startScreen"])}
          aria-label={t("First screen")}
        >
          {Object.entries(SCREENS).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </Row>
      {update.reachable && (
        <Toggle
          name={t("Automatic updates")}
          text={
            update.automatic
              ? t("New versions install by themselves while Deadlock is closed. Hexed closes and opens again.")
              : t("Hexed looks for new versions and tells you. You download them.")
          }
          on={settings.autoUpdate}
          set={(autoUpdate) => change({ autoUpdate })}
        />
      )}
      <Toggle
        name={t("Start with Windows")}
        text={t("Hexed opens next to the clock, without a window. Then it is ready before your first match.")}
        on={settings.startWithWindows}
        set={(startWithWindows) => change({ startWithWindows })}
      />
      <Toggle
        name={t("Keep running when I close the window")}
        on={settings.closeToTray}
        set={(closeToTray) => change({ closeToTray })}
      />
      <Graphics />
    </>
  );
}

/** For what the app only reads when it starts. */
function RestartButton() {
  const { match } = useAppState();
  const { run, busy } = useAction();
  return (
    <Button kind="main" busy={busy} disabled={match !== null} onClick={() => void run({ type: "restart" })}>
      {match ? t("Restart after the match") : t("Restart to apply")}
    </Button>
  );
}

function Graphics() {
  const { settings, needsRestart } = useAppState();
  const { value, choose } = useChoice(settings.hardwareAcceleration, (hardwareAcceleration) =>
    change({ hardwareAcceleration }),
  );
  return (
    <Row
      name={t("Hardware acceleration")}
      text={t(
        "The graphics card draws the window. Turn it off to leave the card to the game: the snow and the animations stop too.",
      )}
    >
      {needsRestart && <RestartButton />}
      <Switch label={t("Hardware acceleration")} on={value} onChange={choose} />
    </Row>
  );
}

function Leave() {
  const { gameOpen, folders, hasChanges } = useAppState();
  return (
    <>
      <Line
        name={t("Privacy policy")}
        text={t("Hexed has no accounts, no ads and no tracking. Its author receives nothing.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-link", to: "privacy" })}>{t("Read it")}</Button>}
      </Line>
      <Line
        name={t("Your matches on deadlock-api.com")}
        text={t("That site shows the matches of every account. On its page you can ask to take yours out.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-link", to: "api-privacy" })}>{t("Open the page")}</Button>}
      </Line>
      <Line
        name={t("Data on this computer")}
        text={t("Your settings, match builds, statistics, copies of game files and a log without names.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-folder", folder: "data" })}>{t("Open the folder")}</Button>}
      </Line>
      <Report />
      <Line
        name={t("Undo everything in the game")}
        text={
          hasChanges
            ? t(
                "Takes out the Hexed builds, the mod and the launch option. What you or other mods changed stays. Steam closes and opens again if it is open.",
              )
            : t("Nothing of Hexed is in the game.")
        }
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={gameOpen || !folders.game || !hasChanges}
            label={t("Undo")}
            sure={t("Yes, undo it")}
            onSure={() => run({ type: "undo" })}
          />
        )}
      </Line>
      <Line
        name={t("Delete my data")}
        text={
          hasChanges
            ? t("Hexed is still in the game. Undo everything first.")
            : t("Deletes what Hexed keeps on this computer, the copies of game files too, and closes it.")
        }
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={hasChanges}
            label={t("Delete")}
            sure={t("Yes, delete it")}
            onSure={() => run({ type: "delete-data" })}
          />
        )}
      </Line>
    </>
  );
}

/** The player reads the whole report before it becomes a file. */
function Report() {
  const [text, setText] = useState<string | null>(null);
  return (
    <>
      <Line
        name={t("Report for support")}
        text={t("The version, the state of the app and the last lines of the log, without names or account numbers.")}
      >
        {(run) => (
          <div className="sure">
            <Button kind="quiet" onClick={() => void (text ? setText(null) : bridge.diagnosis().then(setText))}>
              {text ? t("Close") : t("Show it")}
            </Button>
            {text && <Button onClick={() => run({ type: "save-diagnosis" })}>{t("Save as a file")}</Button>}
          </div>
        )}
      </Line>
      {text && (
        <pre className="report" tabIndex={0}>
          {text}
        </pre>
      )}
    </>
  );
}

/** What a player needs now and then: things to do, and not options. */
function Care() {
  const { hasApiKey, data, updating, gameOpen, folders } = useAppState();
  const [changes, setChanges] = useState(0);
  const backups = useLoaded(() => bridge.backups(), `${data.at} ${changes}`);
  return (
    <>
      <Line
        name={t("Daily update")}
        text={
          data.at
            ? t("New builds for every hero, each day after 04:00. Last one {when}.", { when: when(data.at) })
            : t("New builds for every hero, each day after 04:00. It did not run yet.")
        }
      >
        {(run, busy) => (
          <Button busy={busy || updating !== null} onClick={() => run({ type: "update-bases" })}>
            {updating
              ? plural(updating.total, "{done} of {total} hero", "{done} of {total} heroes", {
                  done: updating.done,
                  total: updating.total,
                })
              : t("Update now")}
          </Button>
        )}
      </Line>
      <Line name={t("API key")} text={t("Optional, from deadlock-api.com.")}>
        {(run, busy) => <ApiKey hasKey={hasApiKey} busy={busy} onSave={(key) => run({ type: "api-key", key })} />}
      </Line>
      <Line
        name={t("First setup")}
        text={t("The steps that find the game and put in the mod and the builds. You can run any of them again.")}
      >
        {(run) => <Button onClick={() => run({ type: "setup-close", done: false })}>{t("Open the setup")}</Button>}
      </Line>
      <Line
        name={t("Remove the Hexed builds")}
        text={
          gameOpen
            ? t("Takes them out of My Builds. The builds you made stay. Close Deadlock first.")
            : t("Takes them out of My Builds. The builds you made stay.")
        }
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={gameOpen || !folders.game}
            label={t("Remove")}
            sure={t("Yes, remove them")}
            onSure={() => run({ type: "remove-builds" })}
          />
        )}
      </Line>
      <More
        name={t("Backups")}
        text={`${t("Hexed copies each game file before it changes it.")} ${
          backups?.[0] ? t("Last copy {when}.", { when: when(backups[0].at) }) : t("No copies yet.")
        }`}
      >
        <Line
          name={t("All the copies")}
          text={
            gameOpen
              ? t("The oldest ones are only in the folder. Close Deadlock to put one back.")
              : t("The oldest ones are only in the folder.")
          }
        >
          {(run) => (
            <Button onClick={() => run({ type: "open-folder", folder: "backups" })}>{t("Open the folder")}</Button>
          )}
        </Line>
        {backups?.slice(0, 8).map(({ id, at, label }) => (
          <Line key={id} name={label} text={when(at)} onDone={() => setChanges(changes + 1)}>
            {(run, busy) => (
              <Sure
                busy={busy}
                label={t("Restore")}
                sure={t("Yes, put it back")}
                disabled={gameOpen}
                onSure={() => run({ type: "restore", id })}
              />
            )}
          </Line>
        ))}
      </More>
      <Leave />
    </>
  );
}

function Row({ name, text, children }: { name: string; text?: string; children: ReactNode }) {
  return (
    <div className="line">
      <h3>{name}</h3>
      <div className="control">{children}</div>
      {text && <p>{text}</p>}
    </div>
  );
}

function Toggle({ name, text, on, set }: { name: string; text?: string; on: boolean; set(on: boolean): Action }) {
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
      <h3>{name}</h3>
      <div className="control">
        {children(async (action) => {
          const ok = await run(action);
          onDone?.();
          return ok;
        }, busy)}
      </div>
      {!answer && <p>{text}</p>}
      <p className="answer" role="status">
        {answer?.text}
      </p>
    </div>
  );
}

/** A long list that few people need stays closed. */
function More({ name, text, open, children }: { name: string; text: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary className="line">
        <h3>{name}</h3>
        <Icon name="down" size={20} />
        <p>{text}</p>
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
        aria-label={t("API key")}
        placeholder={hasKey ? t("A key is saved") : t("Paste the key")}
        value={text}
        onChange={({ target }) => setText(target.value)}
      />
      <Button submit busy={busy} disabled={!text.trim() && !hasKey}>
        {hasKey && !text.trim() ? t("Remove") : t("Save")}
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
        title={disabled ? t("Close Deadlock first") : undefined}
        onClick={() => setAsking(!asking)}
      >
        {asking ? t("Cancel") : label}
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
