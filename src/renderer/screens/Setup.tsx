import { useState } from "react";
import type { SetupStep, SetupStepId } from "../../core/contract.ts";
import { t } from "../../core/text.ts";
import { bridge, useAction, useAppState } from "../bridge.ts";
import { Icon, Wordmark } from "../design/icons.tsx";
import { Answer, Button, tint } from "../design/ui.tsx";
import { Scenarios } from "../App.tsx";
import "./setup.css";

const STEPS: Record<SetupStepId, { name: string; text: string; risk?: string }> = {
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
    risk: t(
      "Valve has no published rules on mods. Using one may put your account at risk. Without it, you paste the build in the shop.",
    ),
  },
  builds: {
    name: t("Install the builds"),
    text: t("Adds a build for every hero to My Builds and updates it each day. Your own builds stay."),
  },
  startup: { name: t("Start with Windows"), text: t("Hexed starts in the system tray, without opening a window.") },
};
/** The mod is the only one that asks to be chosen. */
const CHOSEN: SetupStepId[] = ["log", "builds", "startup"];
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
  const [chosen, setChosen] = useState(CHOSEN);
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
        <h1>{t("Choose what Hexed may change")}</h1>
        <ol>
          {steps.map(({ id, state, text }) => (
            <li key={id} className={state}>
              {id === "account" || state === "done" || isBusy ? (
                <span className="setup-mark">{state === "done" ? <Icon name="check" size={18} /> : null}</span>
              ) : (
                <input
                  type="checkbox"
                  id={`setup-${id}`}
                  checked={chosen.includes(id)}
                  onChange={({ target }) =>
                    setChosen(target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))
                  }
                />
              )}
              <div>
                <h2>
                  <label htmlFor={`setup-${id}`}>{STEPS[id].name}</label>
                </h2>
                {id === "account" ? (
                  <p>{folders.game ?? t("Deadlock was not found. Choose its folder.")}</p>
                ) : (
                  <p>{state === "pending" || state === "done" ? STEPS[id].text : text || STEPS[id].text}</p>
                )}
                {STEPS[id].risk && state !== "done" && <p className="setup-risk">{STEPS[id].risk}</p>}
              </div>
              {state === "failed" ? (
                <Button busy={isBusy} onClick={() => void run({ type: "setup", steps: [id] })}>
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
        <p className="setup-note">
          {t("Hexed backs up each file before changing it, and Settings can undo everything.")}{" "}
          {t(
            "It asks deadlock-api.com for statistics, with your Steam account number, and GitHub for new versions. Its author receives nothing.",
          )}{" "}
          <button className="link" onClick={() => void run({ type: "open-link", to: "privacy" })}>
            {t("Privacy policy")}
          </button>
        </p>
        <div className="setup-go">
          {ran && !isBusy && !failed ? (
            <Button kind="main" onClick={leave}>
              {t("Go to the app")}
            </Button>
          ) : (
            <>
              <Button
                kind="main"
                busy={isBusy}
                disabled={gameOpen || chosen.length === 0}
                onClick={() => void run({ type: "setup", steps: chosen })}
              >
                {isBusy ? t("Setting up") : ran ? t("Try again") : t("Make these changes")}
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
