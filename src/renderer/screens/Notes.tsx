import { useEffect, useRef, useState } from "react";
import changelog from "../../../CHANGELOG.md?raw";
import { type ChangeKind, changesOf } from "../../core/changes.ts";
import { isNewer } from "../../core/version.ts";
import { spoken, t } from "../../core/text.ts";
import mask from "../../../resources/icon.svg?no-inline";
import { bridge, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Answer, Button, Choice, Empty } from "../design/ui.tsx";
import { day } from "../format.ts";
import { NOTES, type VersionNotes } from "../notes.ts";
import "./notes.css";

const KINDS: Record<ChangeKind, string> = {
  major: t("Major changes"),
  minor: t("Minor changes"),
  fixes: t("Bug fixes"),
};
const TABS = { hexed: "Hexed", deadlock: "Deadlock" } as const;
type NotesTab = keyof typeof TABS;

/** What changed in each version, the newest first. A click on one opens the whole list. */
export function Notes() {
  const { version } = useAppState().update;
  const { run, busy, result } = useAction();
  const [tab, setTab] = useState<NotesTab>(() => (location.hash === "#notes-deadlock" ? "deadlock" : "hexed"));
  const [open, setOpen] = useState<VersionNotes | null>(null);
  const deadlockPatches = useLoaded(() => bridge.patches(), "deadlock-patches", { name: "patches" });
  return (
    <div className="page notes">
      <header>
        <h1>{t("Patch notes")}</h1>
        <Choice<NotesTab>
          options={TABS}
          value={tab}
          onChange={(next) => {
            setTab(next);
            location.hash = next === "deadlock" ? "notes-deadlock" : "notes";
          }}
          label={t("Patch notes")}
        />
        {tab === "hexed" ? (
          <Button busy={busy} onClick={() => void run({ type: "open-link", to: "changes" })}>
            {t("See every change")}
          </Button>
        ) : (
          <Button busy={busy} onClick={() => void run({ type: "open-link", to: "discord" })}>
            {t("Deadlock news on Discord")}
          </Button>
        )}
        {result && !result.ok && <Answer result={result} />}
      </header>
      {tab === "deadlock" ? (
        deadlockPatches === undefined ? (
          <Empty title={t("Loading Deadlock patches")} />
        ) : deadlockPatches && deadlockPatches.length > 0 ? (
          <ol className="deadlock-patches">
            {deadlockPatches.map((patch, index) => (
              <li key={patch.start} className="deadlock-patch">
                <div>
                  <h2>{patch.name ?? t("Balance update")}</h2>
                  {index === 0 && <span className="mark-tag">{t("Latest")}</span>}
                  <time>{day(patch.start * 1000)}</time>
                </div>
                <ul>
                  {patch.lines && patch.lines.length > 0 ? (
                    patch.lines.map((line) => <li key={line}>{line}</li>)
                  ) : (
                    <li>{t("Hero changes appear on each hero page.")}</li>
                  )}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title={t("No Deadlock patches loaded yet")}>
            <p className="dim">{t("Check back when you are online.")}</p>
          </Empty>
        )
      ) : (
        <ol>
          {NOTES.filter((notes) => !isNewer(notes.version, version)).map((notes) => (
            <li key={notes.version} aria-labelledby={`notes-${notes.version}`}>
              <div>
                <h2 id={`notes-${notes.version}`}>
                  {/* It covers the whole row. */}
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={t("See everything that changed in {version}", { version: notes.version })}
                    onClick={() => setOpen(notes)}
                  >
                    {notes.version}
                  </button>
                </h2>
                {notes.version === version && <span className="mark-tag">{t("Installed")}</span>}
                <Day of={notes} />
              </div>
              <ul>
                {notes.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <Join />
      <Support />
      {open && <Whole notes={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** At noon, so that the day is the same in every time zone. */
const Day = ({ of }: { of: VersionNotes }) =>
  of.day && <time dateTime={of.day}>{day(Date.parse(`${of.day}T12:00`))}</time>;

/** Everything that changed in one version, over the screen. The X, Esc and a click outside close it. */
function Whole({ notes, onClose }: { notes: VersionNotes; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const groups = changesOf(changelog, notes.version);
  const isForeign = spoken().code !== "en" && groups.some(({ lines }) => lines.some((line) => t(line) === line));
  return (
    <dialog
      ref={dialog}
      className="whole"
      aria-labelledby="whole"
      onClose={onClose}
      // The padding is inside, so only the backdrop has the dialog itself as the target.
      onClick={({ target, currentTarget }) => target === currentTarget && currentTarget.close()}
    >
      <div className="whole-in">
        <header>
          <h2 id="whole">{notes.version}</h2>
          <Day of={notes} />
          <button type="button" aria-label={t("Close")} title={t("Close")} onClick={() => dialog.current?.close()}>
            <Icon name="shut" size={18} />
          </button>
        </header>
        {/* It scrolls, so the arrow keys need a place to land. */}
        <div className="whole-list" tabIndex={0} role="region" aria-labelledby="whole">
          {isForeign && <p className="dim">{t("The list of this version is only in English.")}</p>}
          {groups.map(({ kind, lines }) => (
            <section key={kind} className={kind ?? ""}>
              {kind && <h3>{KINDS[kind]}</h3>}
              <ul>
                {lines.map((line) => (
                  <li key={line}>{t(line)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}

function Join() {
  const { run, busy, result } = useAction();
  return (
    <section className="join" aria-labelledby="join">
      <div className="join-mark">
        <Icon name="discord" size={104} />
      </div>
      <div>
        <h2 id="join">{t("Hexed is on Discord")}</h2>
        <p>{t("News of each version, help when something breaks and other players to show your builds to.")}</p>
        <Button busy={busy} onClick={() => void run({ type: "open-link", to: "discord" })}>
          {t("Join the Discord")}
        </Button>
        {result && !result.ok && <Answer result={result} />}
      </div>
    </section>
  );
}

/** The same words as at the end of the website. It is only here, where nobody has to pass by. */
function Support() {
  const { run, busy, result } = useAction();
  return (
    <section className="support" aria-labelledby="support">
      <div className="support-mask">
        <img src={mask} alt="" width={112} height={112} draggable={false} />
        <svg viewBox="14 14 484 484" aria-hidden>
          <path d="M368 252L290 292L284 360L349 318Z" /> <path d="M286 326L356 292" />
        </svg>
      </div>
      <div>
        <h2 id="support">{t("Made by kookie")}</h2>
        <p>
          {t(
            "Hexed is free and has no ads. If it ever saved you in a match and you feel like buying me a coffee, you’ll make my day. If not, no worries. Have a good game!",
          )}
        </p>
        <Button busy={busy} onClick={() => void run({ type: "open-link", to: "support" })}>
          {t("Buy me a coffee on Ko-fi")}
        </Button>
        {result && !result.ok && <Answer result={result} />}
      </div>
    </section>
  );
}
