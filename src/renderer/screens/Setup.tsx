import { Fragment, useState } from "react";
import type { Action, Settings, SetupStep, SetupStepId } from "../../core/contract.ts";
import { LANGUAGE_CODES, LANGUAGES, t } from "../../core/text.ts";
import { bridge, useAction, useAppState } from "../bridge.ts";
import { Icon, Wordmark } from "../design/icons.tsx";
import { Answer, Button } from "../design/ui.tsx";
import { Scenarios } from "../App.tsx";
import "./setup.css";

const STEPS: Record<SetupStepId, { name: string; text: string; needs?: string }> = {
  account: { name: t("Find the game"), text: t("Your Steam account and the folder of Deadlock.") },
  log: {
    name: t("Read your matches"),
    text: t(
      "Adds -condebug to the launch options of Deadlock. The game then writes a log, and Hexed sees who you play against. Steam closes and opens again.",
    ),
  },
  mod: {
    name: t("Install the mod"),
    text: t(
      "Puts one file in the addons folder, and a line in gameinfo.gi so that the game reads that folder. The shop then takes the build of each match by itself.",
    ),
    needs: t("Requires Deadlock Mod Manager."),
  },
  builds: {
    name: t("Install the builds"),
    text: t("Adds a build for every hero to My Builds and updates it each day. Your own builds stay."),
  },
  startup: { name: t("Start with Windows"), text: t("Hexed starts in the system tray, without opening a window.") },
};
const STATE: Record<Exclude<SetupStep["state"], "pending">, string> = {
  running: t("Working"),
  done: t("Done"),
  waiting: t("Waiting"),
  failed: t("Failed"),
};

export function Setup() {
  const { setup, gameOpen, settings, folders, edition, hasUsage } = useAppState();
  const { run, busy, result } = useAction();
  const { steps, running } = setup;
  const [chosen, setChosen] = useState<SetupStepId[]>(["log", "mod", "builds", "startup"]);
  const [selects, setSelects] = useState(settings.keepSelected);
  const [shares, setShares] = useState(settings.usage ?? true);
  const [asked, setAsked] = useState<Action["type"]>();
  const [tried, setTried] = useState(folders.game);
  const act = (action: Action): void => {
    setAsked(action.type);
    void run(action);
  };
  const isBusy = busy || running;
  /** The texts are made when the app starts, so it starts again, and this page comes back. */
  const speakIn = async (language: Settings["language"]): Promise<void> => {
    setAsked("settings");
    if (await run({ type: "settings", settings: { language } })) await run({ type: "restart" });
  };
  /** The choice about the builds goes first, because they are written with it. */
  const setUp = async (): Promise<void> => {
    setTried(folders.game);
    if (left.some(({ id }) => id === "builds") && selects !== settings.keepSelected) {
      setAsked("settings");
      if (!(await run({ type: "settings", settings: { keepSelected: selects } }))) return;
    }
    // "Find the game" always runs, and is alone when nothing else is left.
    act({ type: "setup", steps: left.length > 0 ? left.map(({ id }) => id) : ["account"] });
  };
  const ran = steps.some(({ state }) => state !== "pending");
  const left = steps.filter(({ id, state }) => chosen.includes(id) && (state === "pending" || state === "failed"));
  const account = steps.find(({ id }) => id === "account");
  // What the last run said ends with another folder, without its reason (it is not saved), or without the folder.
  const isOld = folders.game
    ? account?.state === "failed" && (folders.game !== tried || !account.text)
    : account?.state === "done";
  const found = account && !isOld ? account.state : "pending";
  // A failed step that the player no longer wants does not count.
  const failed = found === "failed" || left.some(({ state }) => state === "failed");
  const isDone = !isBusy && !failed && left.length === 0;
  // The marks and the list already show what went well.
  const answer = asked === "game-folder" || (result?.ok === false && (failed || asked !== "setup")) ? result : null;
  const reason = !isDone && gameOpen ? t("Close Deadlock to go on.") : null;
  const leave = async (): Promise<void> => {
    // The only way out of this page, so nothing goes before the player had the box in front of them.
    if (hasUsage && !(await run({ type: "settings", settings: { usage: shares } }))) return setAsked("settings");
    location.hash = "heroes";
    act({ type: "setup-close", done: true });
  };
  return (
    <div className="setup">
      <div className="setup-drag" />
      <main>
        <header>
          <div className="setup-brand">
            <Icon name="logo" size={44} />
            <Wordmark height={32} />
          </div>
          <h1>{t("Choose what Hexed may change")}</h1>
        </header>
        <div className="setup-list">
          <ol>
            <li>
              <Icon name="globe" size={22} />
              <h2>
                <label htmlFor="setup-language">{t("Language")}</label>
              </h2>
              <select
                id="setup-language"
                value={settings.language}
                disabled={isBusy}
                onChange={({ target }) => void speakIn(target.value as Settings["language"])}
              >
                {LANGUAGE_CODES.map((code) => (
                  <option key={code} value={code} lang={code}>
                    {LANGUAGES[code].name}
                  </option>
                ))}
              </select>
            </li>
            {account && (
              <li data-state={found}>
                {found === "pending" ? <Icon name="folder" size={22} /> : <Mark state={found} />}
                <div>
                  <h2>{STEPS.account.name}</h2>
                  {found === "failed" && account.text ? (
                    <p title={folders.game ?? undefined}>{account.text}</p>
                  ) : folders.game ? (
                    <p className="setup-path" title={folders.game}>
                      <bdi>{folders.game}</bdi>
                    </p>
                  ) : (
                    <p>{t("Deadlock was not found. Choose its folder.")}</p>
                  )}
                </div>
                <Button disabled={gameOpen || isBusy} onClick={() => act({ type: "game-folder", choose: true })}>
                  {folders.game ? t("Change") : t("Choose")}
                </Button>
              </li>
            )}
          </ol>
          <ol>
            {steps.map(({ id, state, text }) => {
              if (id === "account") return null;
              const isOpen = state === "pending" || state === "failed";
              const { name, needs } = STEPS[id];
              return (
                <Fragment key={id}>
                  <li data-state={state}>
                    {isOpen ? (
                      <input
                        type="checkbox"
                        id={`setup-${id}`}
                        checked={chosen.includes(id)}
                        disabled={isBusy}
                        onChange={({ target }) =>
                          setChosen(target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))
                        }
                      />
                    ) : (
                      <Mark state={state} />
                    )}
                    <div>
                      <h2>{isOpen ? <label htmlFor={`setup-${id}`}>{name}</label> : name}</h2>
                      <p>{((state === "failed" || state === "waiting") && text) || STEPS[id].text}</p>
                      {needs && state !== "done" && (
                        <p className="setup-needs">
                          {needs}{" "}
                          <button className="link" onClick={() => act({ type: "open-link", to: "mod-manager" })}>
                            {t("Get the manager")}
                          </button>
                        </p>
                      )}
                    </div>
                  </li>
                  {id === "builds" && isOpen && chosen.includes("builds") && (
                    <li className="setup-more">
                      <input
                        type="checkbox"
                        id="setup-selects"
                        checked={selects}
                        disabled={isBusy}
                        onChange={({ target }) => setSelects(target.checked)}
                      />
                      <div>
                        <h2>
                          <label htmlFor="setup-selects">{t("Select Hexed builds by default")}</label>
                        </h2>
                        <p>{t("Applies only to heroes with no build selected in the game.")}</p>
                      </div>
                    </li>
                  )}
                </Fragment>
              );
            })}
          </ol>
          {hasUsage && (
            <ol>
              <li>
                <input
                  type="checkbox"
                  id="setup-usage"
                  checked={shares}
                  disabled={isBusy}
                  onChange={({ target }) => setShares(target.checked)}
                />
                <div>
                  <h2>
                    <label htmlFor="setup-usage">{t("Share anonymous usage data")}</label>
                  </h2>
                  <p>
                    {t(
                      "Once a day: version, Windows, language, options in use, and basic app performance. Never your name, Steam account or matches.",
                    )}
                  </p>
                </div>
              </li>
            </ol>
          )}
          <p className="setup-note">
            {t("Hexed backs up each file before changing it, and Settings can undo everything.")}{" "}
            {edition === "store"
              ? t(
                  "It asks deadlock-api.com for statistics, with your Steam account number, and GitHub for the builds of the day.",
                )
              : t(
                  "It asks deadlock-api.com for statistics, with your Steam account number, and GitHub for new versions.",
                )}{" "}
            {!hasUsage && `${t("Its author only receives the messages that you send.")} `}
            <button className="link" onClick={() => act({ type: "open-link", to: "privacy" })}>
              {t("Privacy policy")}
            </button>
          </p>
        </div>
        <div className="setup-go">
          {reason ? <p>{reason}</p> : <Answer result={answer} />}
          {isDone ? (
            <Button kind="main" onClick={() => void leave()}>
              {t("Go to the app")}
            </Button>
          ) : (
            <>
              <Button kind="main" busy={isBusy} disabled={reason !== null} onClick={() => void setUp()}>
                {running ? t("Setting up") : failed ? t("Try again") : t("Make these changes")}
              </Button>
              <Button kind="quiet" disabled={isBusy} onClick={() => void leave()}>
                {ran ? t("Go on without it") : t("Later")}
              </Button>
            </>
          )}
        </div>
      </main>
      {bridge.scenario && (
        <footer>
          <Scenarios />
        </footer>
      )}
    </div>
  );
}

const SIGN = { running: null, done: "check", waiting: "refresh", failed: "shut" } as const;

/** Where the check box was, so that nothing moves. */
function Mark({ state }: { state: keyof typeof STATE }) {
  const icon = SIGN[state];
  return (
    <span className="setup-mark" role="img" aria-label={STATE[state]}>
      {icon && <Icon name={icon} size={16} />}
    </span>
  );
}
