import type { SetupStep, SetupStepId } from "../../core/contract.ts";
import { bridge, useAction, useAppState } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Answer, Button, Picture, tint } from "../design/ui.tsx";
import { Scenarios } from "../App.tsx";
import "./setup.css";

const STEPS: Record<SetupStepId, { name: string; text: string }> = {
  account: { name: "Find the game", text: "Your Steam account and the folder of Deadlock." },
  log: {
    name: "Read your matches",
    text: "Adds -condebug to the launch options, so that the game writes a log. Your other options stay.",
  },
  mod: {
    name: "Install the mod",
    text: "A small shop mod, which puts the build of each match in the game. It takes a file name that no other mod uses.",
  },
  builds: { name: "Install the builds", text: "The best builds of every hero go to My Builds, next to yours." },
  startup: { name: "Start with Windows", text: "The app waits in the tray." },
};
const STATE: Record<SetupStep["state"], string> = {
  pending: "",
  running: "Working",
  done: "Done",
  waiting: "Waiting",
  failed: "Failed",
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
  const poster = heroes.toSorted((a, b) => (b.numbers?.pick ?? 0) - (a.numbers?.pick ?? 0)).slice(0, 5);
  return (
    <div className="setup" style={tint(poster[0]?.art.color)}>
      <div className="setup-drag" />
      <div className="setup-cast" aria-hidden>
        {poster.map((hero) => (
          <div key={hero.id} style={tint(hero.art.color)}>
            <Picture src={hero.art.card} />
          </div>
        ))}
      </div>
      <main>
        <p className="setup-brand">
          <Icon name="logo" size={36} /> Hexed
        </p>
        <h1>The right build, already in the game</h1>
        <p>
          Hexed puts the best builds of every hero in your account. In each match, it adds the same builds changed for
          the enemy team.
        </p>
        <ol>
          {steps.map(({ id, state, text }) => (
            <li key={id} className={state}>
              <span className="setup-mark">{state === "done" ? <Icon name="check" size={18} /> : null}</span>
              <div>
                <h2>{STEPS[id].name}</h2>
                <p>{text || STEPS[id].text}</p>
              </div>
              {state === "failed" ? (
                <Button busy={isBusy} onClick={() => void run({ type: "setup", step: id })}>
                  Try again
                </Button>
              ) : (
                <span>{STATE[state]}</span>
              )}
            </li>
          ))}
        </ol>
        <div className="setup-folder">
          <Icon name="folder" size={22} />
          <p>
            <span>Game folder</span>
            {folders.game ?? "Deadlock was not found. Choose its folder."}
          </p>
          <Button disabled={isBusy || gameOpen} onClick={() => void run({ type: "game-folder", choose: true })}>
            {folders.game ? "Change" : "Choose"}
          </Button>
        </div>
        {accounts.length > 1 && (
          <label className="setup-account">
            Steam account
            <select
              id="setup-account"
              value={settings.accountId ?? ""}
              disabled={isBusy}
              onChange={({ target }) => void run({ type: "account", accountId: Number(target.value) })}
            >
              {settings.accountId === null && <option value="">Choose one</option>}
              {accounts.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="setup-risk">
          Steam closes and opens again during the setup. Valve has no published rules about mods. This one does not
          touch the memory of the game, but a mod is always at your own risk. Every file is copied before it changes,
          and Settings can undo everything.
        </p>
        <div className="setup-go">
          {ran && !isBusy && !failed ? (
            <Button kind="main" onClick={leave}>
              Go to the app
            </Button>
          ) : (
            <>
              <Button kind="main" busy={isBusy} disabled={gameOpen} onClick={() => void run({ type: "setup" })}>
                {isBusy ? "Setting up" : ran ? "Try everything again" : "Set up everything"}
              </Button>
              <Button kind="quiet" disabled={isBusy} onClick={leave}>
                {ran ? "Go on without it" : "Look around first"}
              </Button>
            </>
          )}
          {gameOpen && (failed || !ran) && <span>Close Deadlock to go on.</span>}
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
