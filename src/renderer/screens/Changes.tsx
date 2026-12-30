/** What the last patches changed in one hero, with the words of the notes of the game. */
import { Fragment } from "react";
import { plural, t } from "../../core/text.ts";
import type { PatchView } from "../../core/view.ts";
import { useAction } from "../bridge.ts";
import { Answer, Button, Picture } from "../design/ui.tsx";
import { fullDay } from "../format.ts";
import "./changes.css";

type Group = PatchView["groups"][number];

/** A number with its unit, such as "-25%" or "6.5m", but not the one in "T3". */
const NUMBER = /((?<![A-Za-z\d.])[+-]?\d+(?:[.,/]\d+)*(?:%|(?:s|m)(?![A-Za-z]))?)/;

/** The numbers stand out, so that "from 12s to 11s" is read at a glance. A tier of the ability is a plate. */
function Line({ text }: { text: string }) {
  const [, tier, rest = text] = /^(T[1-3])\b[\s:-]*(.*)$/.exec(text) ?? [];
  return (
    <li>
      {tier && <em className="skill-tier">{tier}</em>}
      {rest.split(NUMBER).map((part, index) => (
        <Fragment key={index}>{index % 2 ? <b>{part}</b> : part}</Fragment>
      ))}
    </li>
  );
}

function Skill({ group, hero, english }: { group: Group; hero: string | null; english?: boolean }) {
  const { ability, lines } = group;
  return (
    <li className="skill-row">
      <span className={ability ? "skill-icon" : "skill-icon self"}>
        <Picture src={ability ? ability.image : hero} />
      </span>
      <h3>{ability?.name ?? t("Base stats")}</h3>
      <ul lang={english ? "en" : undefined}>
        {lines.map((line, index) => (
          <Line key={index} text={line} />
        ))}
      </ul>
    </li>
  );
}

const countOf = ({ groups }: PatchView): number => groups.reduce((sum, { lines }) => sum + lines.length, 0);

function When({ patch }: { patch: PatchView }) {
  return (
    <div className="skill-when">
      <time dateTime={new Date(patch.at * 1000).toISOString().slice(0, 10)}>{fullDay(patch.at * 1000)}</time>
      {patch.name && <strong lang={patch.english ? "en" : undefined}>{patch.name}</strong>}
      <span>{plural(countOf(patch), "1 change", "{n} changes")}</span>
    </div>
  );
}

/** The newest patch is open. The older ones show which skills they touched, and open at a click. */
export function Changes({ changes, hero }: { changes: PatchView[]; hero: string | null }) {
  const { run, busy, result } = useAction();
  const [newest, ...older] = changes;
  if (!newest) return null;
  const skills = (patch: PatchView) => (
    <ul className="skill-list">
      {patch.groups.map((group) => (
        <Skill key={group.ability?.id ?? "self"} group={group} hero={hero} english={patch.english} />
      ))}
    </ul>
  );
  return (
    <section id="changes" className="skill-notes">
      <header>
        <div>
          <h2>{t("Latest changes")}</h2>
          <p className="dim">{t("From the patch notes of Valve. General changes are in the full notes.")}</p>
        </div>
        <Button busy={busy} onClick={() => void run({ type: "open-link", to: "game-news" })}>
          {t("Full patch notes")}
        </Button>
        {result && !result.ok && <Answer result={result} />}
      </header>
      <div className="skill-patch newest">
        <When patch={newest} />
        {skills(newest)}
      </div>
      {older.map((patch) => (
        <details key={patch.at} className="skill-patch">
          <summary>
            <When patch={patch} />
            <span className="skill-touched">
              {patch.groups.map(({ ability }) => (
                <span key={ability?.id ?? "self"} title={ability?.name ?? t("Base stats")}>
                  <Picture src={ability ? ability.image : hero} />
                </span>
              ))}
            </span>
          </summary>
          {skills(patch)}
        </details>
      ))}
    </section>
  );
}
