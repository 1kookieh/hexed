import { isNewer } from "../../core/version.ts";
import { t } from "../../core/text.ts";
import mask from "../../../resources/icon.svg?no-inline";
import { useAction, useAppState } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Answer, Button } from "../design/ui.tsx";
import { day } from "../format.ts";
import { NOTES } from "../notes.ts";
import "./notes.css";

/** What changed in each version, the newest first. */
export function Notes() {
  const { version } = useAppState().update;
  const { run, busy, result } = useAction();
  return (
    <div className="page notes">
      <header>
        <h1>{t("Patch notes")}</h1>
        <Button busy={busy} onClick={() => void run({ type: "open-link", to: "changes" })}>
          {t("See every change")}
        </Button>
        {result && !result.ok && <Answer result={result} />}
      </header>
      <ol>
        {NOTES.filter((notes) => !isNewer(notes.version, version)).map((notes) => (
          <li key={notes.version} aria-labelledby={`notes-${notes.version}`}>
            <div>
              <h2 id={`notes-${notes.version}`}>{notes.version}</h2>
              {notes.version === version && <span className="mark-tag">{t("Installed")}</span>}
              {/* At noon, so that the day is the same in every time zone. */}
              {notes.day && <time dateTime={notes.day}>{day(Date.parse(`${notes.day}T12:00`))}</time>}
            </div>
            <ul>
              {notes.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <Join />
      <Support />
    </div>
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
