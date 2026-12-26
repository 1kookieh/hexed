/** The menu next to the clock. It is a small window of its own, made when it opens. */
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import type { Action } from "../core/contract.ts";
import { t } from "../core/text.ts";
import { useAction, useAppState, useChoice } from "./bridge.ts";
import { Icon, type IconName, Wordmark } from "./design/icons.tsx";
import { tint } from "./design/ui.tsx";
import "./design/tray.css";

export function Tray() {
  const { status, paused, gameOpen, match, heroes, update } = useAppState();
  const { run, busy, result } = useAction();
  // The menu stays open after a pause, so that the switch is seen to move.
  const pause = useChoice<boolean>(paused, (on) => ({ type: "pause", paused: on }));
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => menu.current?.querySelector("button")?.focus({ focusVisible: false }), []);
  // The menu stays open only to say what went wrong.
  useEffect(() => {
    if (result?.ok) window.close();
  }, [result]);

  function move(event: KeyboardEvent): void {
    if (event.key === "Escape") window.close();
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll("button")];
    const at = items.findIndex((item) => item === document.activeElement);
    items.at((at + step) % items.length)?.focus();
  }
  const item = (icon: IconName, action: Action, label: ReactNode) => (
    <button type="button" role="menuitem" disabled={busy} onClick={() => void run(action)}>
      <Icon name={icon} size={20} />
      {label}
    </button>
  );
  const error = result && !result.ok ? result.text : null;
  return (
    <div className="tray" style={tint(heroes.find(({ id }) => id === match?.hero?.id)?.art.color)}>
      <header>
        <Icon name="logo" size={28} />
        <div>
          <Wordmark height={18} />
          <p role="status" className={error ? "bad" : ""} title={error ?? status}>
            {error ?? status}
          </p>
        </div>
      </header>
      <div role="menu" aria-label="Hexed" ref={menu} onKeyDown={move}>
        {item("window", { type: "open" }, t("Open Hexed"))}
        {!gameOpen && item("play", { type: "play" }, t("Play Deadlock"))}
        {match?.build && item("copy", { type: "copy" }, t("Copy the match build"))}
        {update.status === "ready" && !match && item("down", { type: "update", step: "apply" }, t("Restart to update"))}
        {item("settings", { type: "open", place: "settings" }, t("Settings"))}
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={pause.value}
          onClick={() => pause.choose(!pause.value)}
        >
          <Icon name="pause" size={20} />
          {t("Pause")}
          <span className="switch" aria-checked={pause.value} aria-hidden>
            <span />
          </span>
        </button>
        <hr />
        {item("quit", { type: "quit" }, t("Quit"))}
      </div>
    </div>
  );
}
