/** Reusable rows, toggles, disclosures, and confirmation controls shared by Settings and Overlay. */
import { type ReactNode, useEffect, useState } from "react";
import type { Action, Settings as Values } from "../../core/contract.ts";
import { t } from "../../core/text.ts";
import { useAction, useChoice } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Button, Switch } from "../design/ui.tsx";

export const change = (next: Partial<Values>): Action => ({ type: "settings", settings: next });

/** How long the answer of a button takes the place of its description. */
const ANSWER_MS = 5000;

export function Part({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <section id={`part-${id}`} aria-labelledby={`title-${id}`}>
      <h2 id={`title-${id}`}>{name}</h2>
      <div className="group">{children}</div>
    </section>
  );
}

export function Row({ name, text, children }: { name: string; text?: string; children: ReactNode }) {
  return (
    <div className="line">
      <h3>{name}</h3>
      <div className="control">{children}</div>
      {text && <p>{text}</p>}
    </div>
  );
}

export function Toggle({
  name,
  text,
  on,
  set,
}: {
  name: string;
  text?: string;
  on: boolean;
  set(on: boolean): Action;
}) {
  const { value, choose } = useChoice(on, set);
  return (
    <Row name={name} text={text}>
      <Switch label={name} on={value} onChange={choose} />
    </Row>
  );
}

/** Something to do. Its answer takes the place of the description, so that nothing on the page moves. */
export function Line({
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
export function More({
  name,
  text,
  open,
  children,
}: {
  name: string;
  text: string;
  open?: boolean;
  children: ReactNode;
}) {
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

export function ApiKey({
  hasKey,
  busy,
  onSave,
}: {
  hasKey: boolean;
  busy: boolean;
  onSave(key: string): Promise<boolean>;
}) {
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
export function Sure({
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
