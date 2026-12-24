import type { SetupStep, SetupStepId } from "../../core/contract.ts";
import { t } from "../../core/text.ts";
import { bridge, useAction, useAppState } from "../bridge.ts";
import { Icon, Wordmark } from "../design/icons.tsx";
import { Answer, Button, tint } from "../design/ui.tsx";
import { Scenarios } from "../App.tsx";
import "./setup.css";

const STEPS: Record<SetupStepId, { name: string; text: string }> = {
  account: { name: t("Find the game"), text: t("Your Steam account and the folder of Deadlock.") },
  log: {
    name: t("Read your matches"),
    text: t("Adds -condebug to the launch options, so that the game writes a log. Your other options stay."),
  },
  mod: {
    name: t("Install the mod"),
    text: t(
      "A small shop mod, which puts the build of each match in the game. It takes a file name that no other mod uses.",
    ),
  },
  builds: { name: t("Install the builds"), text: t("A build for every hero goes to My Builds, next to yours.") },
  startup: { name: t("Start with Windows"), text: t("The app waits in the tray.") },
};
const STATE: Record<SetupStep["state"], string> = {
  pending: "",
  running: t("Working"),
  done: t("Done"),
  waiting: t("Waiting"),
  failed: t("Failed"),
};

export function Setup() {
  const { setup, heroes, gameOpen, settings, folders } = useAppState();
  const { run, busy, result } = useAction();
  const { steps, running, accounts } = setup;
  const isBusy = busy || running;
  const failed = steps.some(({ state }) => state === "failed");
  const ran = steps.some(({ state }) => state !== "pending");
  const leave = (): void => {
    location.hash = "heroes";
    void run({ type: "setup-close", done: true });
  };
  const popular = heroes.toSorted((a, b) => (b.numbers?.pick ?? 0) - (a.numbers?.pick ?? 0))[0];
  return (
    <div className="setup" style={tint(popular?.art.color)}>
      <div className="setup-drag" />
      <main>
        <div className="setup-brand">
          <Icon name="logo" size={60} />
          <Wordmark height={34} />
        </div>
        <h1>{t("Put the builds in your game")}</h1>
        <ol>
          {steps.map(({ id, state, text }) => (
            <li key={id} className={state} title={text || STEPS[id].text}>
              <span className="setup-mark">{state === "done" ? <Icon name="check" size={18} /> : null}</span>
              <div>
                <h2>{STEPS[id].name}</h2>
                {id === "account" ? (
                  <p>{folders.game ?? t("Deadlock was not found. Choose its folder.")}</p>
                ) : (
                  state !== "pending" && state !== "done" && <p>{text || STEPS[id].text}</p>
                )}
              </div>
              {state === "failed" ? (
                <Button busy={isBusy} onClick={() => void run({ type: "setup", step: id })}>
                  {t("Try again")}
                </Button>
              ) : id === "account" && !isBusy ? (
                <Button disabled={gameOpen} onClick={() => void run({ type: "game-folder", choose: true })}>
                  {folders.game ? t("Change") : t("Choose")}
                </Button>
              ) : (
                <span>{STATE[state]}</span>
              )}
            </li>
          ))}
        </ol>
        {accounts.length > 1 && (
          <label className="setup-account">
            {t("Steam account")}
            <select
              id="setup-account"
              value={settings.accountId ?? ""}
              disabled={isBusy}
              onChange={({ target }) => void run({ type: "account", accountId: Number(target.value) })}
            >
              {settings.accountId === null && <option value="">{t("Choose one")}</option>}
              {accounts.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="setup-risk">
          {t(
            "Steam closes and opens again, and Settings can undo everything. A mod is at your own risk: Valve has no published rules about them.",
          )}
        </p>
        <div className="setup-go">
          {ran && !isBusy && !failed ? (
            <Button kind="main" onClick={leave}>
              {t("Go to the app")}
            </Button>
          ) : (
            <>
              <Button kind="main" busy={isBusy} disabled={gameOpen} onClick={() => void run({ type: "setup" })}>
                {isBusy ? t("Setting up") : ran ? t("Try everything again") : t("Set up everything")}
              </Button>
              <Button kind="quiet" disabled={isBusy} onClick={leave}>
                {ran ? t("Go on without it") : t("Later")}
              </Button>
            </>
          )}
          {gameOpen && (failed || !ran) && <span>{t("Close Deadlock to go on.")}</span>}
          <Answer result={result} />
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
