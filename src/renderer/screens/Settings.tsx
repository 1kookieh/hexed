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

/** It opens at once: the list only scrolls to its last part when that part has all of its height. */
function showPart(part: string): void {
  const there = document.getElementById(`part-${part}`);
  if (!there) return;
  there.dataset.now = "";
  if (there instanceof HTMLDetailsElement) there.open = true;
  there.scrollIntoView();
  delete there.dataset.now;
}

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
    if (part) showPart(part);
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
            <Part id="look" name={t("Appearance")}>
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
              <div className="group">
                <Care />
              </div>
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
      <div className="group">{children}</div>
    </section>
  );
}

/** Another rank asks the API for every hero again, so it counts from the next update on. */
function Ranks() {
  const { settings, ranks, rankChange } = useAppState();
  const { value, choose } = useChoice(settings.minBadge, (minBadge) => change({ minBadge }));
  return (
    <div className="line ranks">
      <h3>{t("Minimum rank")}</h3>
      {!rankChange && <p>{t("Builds are based on matches from this rank and above.")}</p>}
      <p className="answer" role="status">
        {rankChange}
      </p>
      <ul className="marked" aria-label={t("Minimum rank")}>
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
      <Line
        name={t("Daily update")}
        text={
          data.at
            ? t("Builds are updated every day after 04:00. Last update: {when}.", { when: when(data.at) })
            : t("Builds are updated every day after 04:00. No update has run yet.")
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
      <Toggle
        name={t("Select Hexed builds by default")}
        text={t("Applies only to heroes with no build selected in the game.")}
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
      <Toggle name={t("Notify when the build is ready")} on={settings.notify} set={(notify) => change({ notify })} />
      {settings.notify && (
        <Toggle
          name={t("Notification sound")}
          on={settings.notifySound}
          set={(notifySound) => change({ notifySound })}
        />
      )}
      <Toggle
        name={t("Show Hexed when the build is ready")}
        text={t("Useful with a second monitor. Deadlock keeps keyboard focus.")}
        on={settings.showOnMatch}
        set={(showOnMatch) => change({ showOnMatch })}
      />
      <Toggle
        name={t("Discord Rich Presence")}
        text={t("Displays your hero, party size and elapsed time on your Discord profile.")}
        on={settings.discord}
        set={(discord) => change({ discord })}
      />
      {mod === "missing" && (
        <Toggle
          name={t("Copy match builds automatically")}
          text={t("Without the shop mod, each build is copied to the clipboard for you to paste in the shop.")}
          on={settings.autoCopy}
          set={(autoCopy) => change({ autoCopy })}
        />
      )}
      <Toggle
        name={t("Pause Hexed")}
        text={t("Stops match builds and automatic changes to the game.")}
        on={paused}
        set={(on) => ({ type: "pause", paused: on })}
      />
    </>
  );
}

const MOD = {
  active: t("Active. The match build is added when you open the shop."),
  installed: t("Installed. The match build is added when you open the shop."),
  missing: `${t("Adds each match build to the shop automatically. Without it, you paste the build yourself.")} ${t(
    "Requires Deadlock Mod Manager.",
  )}`,
};
const MOD_STATE: Record<ModRow["state"], string> = {
  ours: "Hexed",
  on: t("On"),
  off: t("Off"),
  rival: t("Conflicts with Hexed"),
};

function Game() {
  const { settings, mod, folders, gameOpen, hasBroker } = useAppState();
  const [changes, setChanges] = useState(0);
  const changed = (): void => setChanges((times) => times + 1);
  const mods = useLoaded(() => bridge.mods(), `${folders.game} ${mod} ${changes}`);
  const folder = folders.game ?? t("Deadlock was not found. Choose its folder.");
  return (
    <>
      <Line
        name={t("Game folder")}
        text={
          gameOpen ? t("{mod} Close Deadlock to change this.", { mod: folders.game ? `${folder}.` : folder }) : folder
        }
        onDone={changed}
      >
        {(run, busy) => (
          <div className="sure">
            {folders.chosen && (
              <Button
                kind="quiet"
                busy={busy}
                disabled={gameOpen}
                onClick={() => run({ type: "game-folder", choose: false })}
              >
                {t("Detect automatically")}
              </Button>
            )}
            {folders.game && <Button onClick={() => run({ type: "open-folder", folder: "game" })}>{t("Open")}</Button>}
            <Button busy={busy} disabled={gameOpen} onClick={() => run({ type: "game-folder", choose: true })}>
              {folders.game ? t("Change") : t("Choose")}
            </Button>
          </div>
        )}
      </Line>
      <Line
        name={t("Shop mod")}
        text={
          !folders.game
            ? `${MOD[mod]} ${t("Deadlock was not found yet.")}`
            : gameOpen
              ? t("{mod} Close Deadlock to change this.", { mod: MOD[mod] })
              : MOD[mod]
        }
        onDone={changed}
      >
        {(run, busy) => (
          <div className="sure">
            {mod === "missing" && (
              <Button kind="quiet" onClick={() => run({ type: "open-link", to: "mod-manager" })}>
                {t("Get the manager")}
              </Button>
            )}
            <Button
              busy={busy}
              disabled={gameOpen || !folders.game}
              onClick={() => run({ type: "mod", install: mod === "missing" })}
            >
              {mod === "missing" ? t("Install the mod") : t("Remove the mod")}
            </Button>
          </div>
        )}
      </Line>
      {hasBroker && mod !== "missing" && (
        <Toggle
          name={t("Broker ratings in the game")}
          text={t("Displays the grade and pick rate under each Broker item. Changes apply once Deadlock is closed.")}
          on={settings.brokerLabels}
          set={(brokerLabels) => change({ brokerLabels })}
        />
      )}
      {mods?.some(({ state }) => state === "rival") && <Mods mods={mods} />}
    </>
  );
}

function Mods({ mods }: { mods: ModRow[] }) {
  const rivals = mods.filter(({ state }) => state === "rival").length;
  return (
    <More
      name={t("Mods in the game folder")}
      text={`${plural(mods.length, "1 file", "{n} files")}. ${plural(
        rivals,
        "{n} of them also changes the shop.",
        "{n} of them also change the shop.",
      )}`}
      open
    >
      <ul className="mods">
        {mods.map(({ file, changes: kinds, state }) => (
          <li key={file} className={state}>
            <strong title={file}>{file}</strong>
            <span>{kinds.join(", ") || t("Unreadable")}</span>
            <em>{MOD_STATE[state]}</em>
          </li>
        ))}
      </ul>
    </More>
  );
}

const THEMES = { season: t("Seasonal"), christmas: t("Christmas"), classic: t("Classic") };
const SIZES = { s100: t("Normal"), s112: t("Large"), s125: t("Extra large") };

function Look() {
  const { settings, language: spoken } = useAppState();
  const theme = useChoice(settings.theme, (next) => change({ theme: next }));
  const language = useChoice(settings.language, (next) => change({ language: next }));
  const size = useChoice(settings.textSize, (textSize) => change({ textSize }));
  return (
    <>
      <Row
        name={t("Theme")}
        text={t(
          "Seasonal uses the Christmas theme from December 1 to January 6, and Classic for the rest of the year.",
        )}
      >
        <Choice options={THEMES} value={theme.value} onChange={theme.choose} label={t("Theme")} />
      </Row>
      {themeOf(settings.theme, new Date()) === "christmas" && (
        <Toggle name={t("Snow and lights")} on={settings.snow} set={(snow) => change({ snow })} />
      )}
      <Row name={t("Language")} text={t("Also applies to hero and item names, and to the builds in the game.")}>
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
        name={t("High contrast")}
        on={settings.strongContrast}
        set={(strongContrast) => change({ strongContrast })}
      />
    </>
  );
}

const UPDATE: Record<UpdateView["status"], (next: string) => string> = {
  none: () => "",
  downloading: (next) => t("Downloading version {version}.", { version: next }),
  ready: (next) => t("Version {version} is ready to install.", { version: next }),
  available: (next) => t("Version {version} is available.", { version: next }),
  refused: (next) => t("Version {version} was rejected because it has no valid signature.", { version: next }),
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
              ? t("Download update")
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

/** The uninstaller asks about the changes in the game and about the data. */
function Uninstall() {
  const { edition } = useAppState();
  return (
    <Line
      name={t("Uninstall Hexed")}
      text={
        {
          setup: t("Closes Hexed and opens the uninstaller. It can also undo the game changes and delete your data."),
          portable: t(
            "This is the portable version. Undo the game changes in Backups and data, then delete the file of Hexed.",
          ),
          store: t(
            "Undo the game changes in Backups and data first, then uninstall Hexed in Windows. Windows also deletes the backups.",
          ),
        }[edition]
      }
    >
      {(run, busy) =>
        edition === "setup" ? (
          <Sure
            busy={busy}
            label={t("Uninstall")}
            sure={t("Yes, uninstall")}
            onSure={() => run({ type: "uninstall" })}
          />
        ) : (
          <Button onClick={() => (location.hash = "settings-care")}>{t("Backups and data")}</Button>
        )
      }
    </Line>
  );
}

function App() {
  const { settings, update, edition } = useAppState();
  const first = useChoice(settings.startScreen, (startScreen) => change({ startScreen }));
  return (
    <>
      <Row name={t("Start screen")}>
        <select
          value={first.value}
          onChange={({ target }) => first.choose(target.value as Values["startScreen"])}
          aria-label={t("Start screen")}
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
              ? t("New versions are installed while Deadlock is closed. Hexed restarts to finish.")
              : t("Hexed notifies you of new versions, and you download them.")
          }
          on={settings.autoUpdate}
          set={(autoUpdate) => change({ autoUpdate })}
        />
      )}
      {edition === "store" ? (
        <Line
          name={t("Start with Windows")}
          text={t(
            "Turn on Hexed in the startup apps of Windows. It starts in the system tray, without opening a window.",
          )}
        >
          {(run) => <Button onClick={() => run({ type: "startup-apps" })}>{t("Open Windows settings")}</Button>}
        </Line>
      ) : (
        <Toggle
          name={t("Start with Windows")}
          text={t("Hexed starts in the system tray, without opening a window.")}
          on={settings.startWithWindows}
          set={(startWithWindows) => change({ startWithWindows })}
        />
      )}
      <Toggle
        name={t("Close to the system tray")}
        text={t("Hexed keeps running after you close the window.")}
        on={settings.closeToTray}
        set={(closeToTray) => change({ closeToTray })}
      />
      <Graphics />
      <Uninstall />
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
      text={t("Uses the graphics card to render the app. Turning it off also disables snow and animations.")}
    >
      {needsRestart && <RestartButton />}
      <Switch label={t("Hardware acceleration")} on={value} onChange={choose} />
    </Row>
  );
}

function Leave() {
  const { gameOpen, folders, hasChanges, edition } = useAppState();
  const why = !folders.game ? t("Deadlock was not found yet.") : gameOpen ? t("Close Deadlock first.") : null;
  return (
    <>
      <Line
        name={t("Privacy policy")}
        text={t("Hexed has no accounts, ads or tracking, and sends nothing to its author.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-link", to: "privacy" })}>{t("Read")}</Button>}
      </Line>
      <Line
        name={t("Your matches on deadlock-api.com")}
        text={t("This site shows the matches of every account. You can request the removal of yours there.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-link", to: "api-privacy" })}>{t("Open page")}</Button>}
      </Line>
      <Line
        name={t("Data on this computer")}
        text={t("Settings, match builds, statistics, backups of game files and a log without names.")}
      >
        {(run) => <Button onClick={() => run({ type: "open-folder", folder: "data" })}>{t("Open folder")}</Button>}
      </Line>
      <Report />
      <Line
        name={t("Undo all game changes")}
        text={
          hasChanges
            ? `${
                edition === "store"
                  ? t(
                      "Removes the Hexed builds, the mod and the launch option. Changes made by you or other mods are kept. Steam restarts if it is open.",
                    )
                  : t(
                      "Removes the Hexed builds, the mod and the launch option, and turns off Start with Windows. Changes made by you or other mods are kept. Steam restarts if it is open.",
                    )
              }${why ? ` ${why}` : ""}`
            : t("Hexed has no changes in the game.")
        }
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={why !== null || !hasChanges}
            label={t("Undo")}
            sure={t("Yes, undo")}
            onSure={() => run({ type: "undo" })}
          />
        )}
      </Line>
      <Line
        name={t("Delete my data")}
        text={
          hasChanges
            ? t("Hexed still has changes in the game. Undo them first.")
            : t("Deletes the settings, builds, statistics, backups and log of Hexed, and closes the app.")
        }
      >
        {(run, busy) => (
          <Sure
            busy={busy}
            disabled={hasChanges}
            label={t("Delete")}
            sure={t("Yes, delete")}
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
        name={t("Support report")}
        text={t("App version, current state and recent log entries, without names or account numbers.")}
      >
        {(run) => (
          <div className="sure">
            {text && <Button onClick={() => run({ type: "save-diagnosis" })}>{t("Save to file")}</Button>}
            <Button onClick={() => void (text ? setText(null) : bridge.diagnosis().then(setText))}>
              {text ? t("Close") : t("Show")}
            </Button>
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
  const { hasApiKey, data, gameOpen, folders } = useAppState();
  const [changes, setChanges] = useState(0);
  const backups = useLoaded(() => bridge.backups(), `${data.at} ${changes}`);
  return (
    <>
      <Line name={t("API key")} text={t("Optional, from deadlock-api.com.")}>
        {(run, busy) => <ApiKey hasKey={hasApiKey} busy={busy} onSave={(key) => run({ type: "api-key", key })} />}
      </Line>
      <Line name={t("Initial setup")} text={t("Finds the game and installs the mod and the builds.")}>
        {(run) => <Button onClick={() => run({ type: "setup-close", done: false })}>{t("Open setup")}</Button>}
      </Line>
      <Line
        name={t("Remove Hexed builds")}
        text={
          !folders.game
            ? `${t("Removes them from My Builds. Your own builds are kept.")} ${t("Deadlock was not found yet.")}`
            : gameOpen
              ? t("Removes them from My Builds. Your own builds are kept. Close Deadlock first.")
              : t("Removes them from My Builds. Your own builds are kept.")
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
        text={`${t("Hexed backs up each game file before changing it.")} ${
          backups?.[0] ? t("Last backup: {when}.", { when: when(backups[0].at) }) : t("No backups yet.")
        }`}
      >
        <Line
          name={t("All backups")}
          text={
            gameOpen
              ? t("Older backups are only in the folder. Close Deadlock to restore a backup.")
              : t("Older backups are only in the folder.")
          }
        >
          {(run) => <Button onClick={() => run({ type: "open-folder", folder: "backups" })}>{t("Open folder")}</Button>}
        </Line>
        {backups?.slice(0, 8).map(({ id, at, label }) => (
          <Line key={id} name={label} text={when(at)} onDone={() => setChanges(changes + 1)}>
            {(run, busy) => (
              <Sure
                busy={busy}
                label={t("Restore")}
                sure={t("Yes, restore")}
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
      <div className="inside">{children}</div>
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

/** Asks once more. "Cancel" takes the place of the first button, and the second half of a double click does nothing. */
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
      onClickCapture={(event) => event.detail > 1 && event.stopPropagation()}
      onBlur={({ currentTarget, relatedTarget }) => currentTarget.contains(relatedTarget) || setAsking(false)}
    >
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
      <Button busy={busy} disabled={disabled} onClick={() => setAsking(!asking)}>
        {asking ? t("Cancel") : label}
      </Button>
    </div>
  );
}
