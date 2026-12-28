/** A message to the author, without an account anywhere. The app sends it only when the player presses "Send". */
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { FEEDBACK_KINDS, FEEDBACK_LENGTH, type FeedbackKind } from "../core/contract.ts";
import { t } from "../core/text.ts";
import { bridge, remembered, useAction } from "./bridge.ts";
import { Icon, type IconName } from "./design/icons.tsx";
import { Answer, Button, Switch } from "./design/ui.tsx";
import "./feedback.css";

const KINDS: Record<FeedbackKind, { name: string; icon: IconName; tone: string; question: string }> = {
  bug: { name: t("Bug"), icon: "bug", tone: "#ff4b2e", question: t("What happened, and what did you expect?") },
  idea: { name: t("Idea"), icon: "planner", tone: "#2fd6ff", question: t("What would help you?") },
  opinion: { name: t("Opinion"), icon: "talk", tone: "#ffc21f", question: t("What do you think of Hexed?") },
};
/** What was written stays when the window closes before it is sent. */
const draft = remembered("feedback", { text: "", contact: "" });

/** On every screen, at the bottom right. */
export function Feedback() {
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const { run } = useAction();
  return (
    <>
      <div className="feedback">
        <button type="button" className="to-discord" onClick={() => void run({ type: "open-link", to: "discord" })}>
          <Icon name="discord" size={18} />
          Discord
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setKind("bug")}>
          <Icon name="bug" size={16} />
          {t("Report a bug")}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setKind("idea")}>
          <Icon name="planner" size={16} />
          {t("Suggest an idea")}
        </button>
      </div>
      {kind && <Form kind={kind} onKind={setKind} onClose={() => setKind(null)} />}
    </>
  );
}

function Form({ kind, onKind, onClose }: { kind: FeedbackKind; onKind(kind: FeedbackKind): void; onClose(): void }) {
  const { run, busy, result } = useAction();
  const [text, setText] = useState(draft.text);
  const [contact, setContact] = useState(draft.contact);
  const [report, setReport] = useState<string | null>(null);
  const [isReading, setReading] = useState(false);
  const [isSent, setSent] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => void Object.assign(draft, { text, contact }), [text, contact]);
  const { tone, question } = KINDS[kind];

  const send = async (): Promise<void> => {
    if (busy || !text.trim()) return;
    if (!(await run({ type: "feedback", kind, text, contact, withReport: report !== null }))) return;
    setText("");
    setReport(null);
    setReading(false);
    setSent(true);
  };
  const close = (
    <button type="button" className="letter-close" aria-label={t("Close")} title={t("Close")} onClick={onClose}>
      <Icon name="shut" size={18} />
    </button>
  );
  return (
    <dialog
      ref={dialog}
      className="letter"
      style={{ "--hero": tone } as CSSProperties}
      aria-labelledby="letter-title"
      onClose={onClose}
      // The form fills the dialog, so a press on the dialog itself is a press beside it.
      onPointerDown={({ target }) => target === dialog.current && onClose()}
    >
      {isSent ? (
        <div className="letter-sent" role="status">
          {close}
          <Icon name="logo" size={128} />
          <h2 id="letter-title">{t("Sent. Thank you!")}</h2>
          <Button onClick={() => setSent(false)}>{t("Write another one")}</Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <header>
            <h2 id="letter-title">{t("Send a message")}</h2>
            <p>{t("It goes straight to the person who makes Hexed. You need no account.")}</p>
            {close}
          </header>
          <ul className="strips letter-kinds" role="group" aria-label={t("Kind of message")}>
            {FEEDBACK_KINDS.map((key) => (
              <li key={key} style={{ "--tone": KINDS[key].tone } as CSSProperties}>
                <button type="button" aria-pressed={key === kind} onClick={() => onKind(key)}>
                  <Icon name={KINDS[key].icon} size={40} />
                  {KINDS[key].name}
                </button>
              </li>
            ))}
          </ul>
          <div className="letter-body">
            <label>
              {question}
              <textarea
                autoFocus
                required
                rows={5}
                maxLength={FEEDBACK_LENGTH.text}
                value={text}
                onChange={({ target }) => setText(target.value)}
              />
            </label>
            <label>
              {t("Contact, if you want an answer")}
              <input
                type="text"
                maxLength={FEEDBACK_LENGTH.contact}
                placeholder={t("Discord or email")}
                value={contact}
                onChange={({ target }) => setContact(target.value)}
              />
            </label>
            <div className="letter-report">
              <Switch
                label={t("Send the support report")}
                on={report !== null}
                onChange={(on) => (on ? void bridge.diagnosis().then(setReport) : setReport(null))}
              />
              <p>
                <b>{t("Send the support report")}</b>
                {t("App version, current state and recent log entries, without names or account numbers.")}
              </p>
              {report !== null && (
                <Button kind="quiet" onClick={() => setReading(!isReading)}>
                  {isReading ? t("Close") : t("Show")}
                </Button>
              )}
              {report !== null && isReading && (
                <pre className="report" tabIndex={0}>
                  {report}
                </pre>
              )}
            </div>
            <footer>
              {result && !result.ok ? (
                <Answer result={result} />
              ) : (
                <p>{t("It arrives in a private Discord channel, with the versions of Hexed and Windows.")}</p>
              )}
              <Button kind="main" submit busy={busy} disabled={!text.trim()}>
                {busy ? t("Sending") : t("Send")}
              </Button>
            </footer>
          </div>
        </form>
      )}
    </dialog>
  );
}
