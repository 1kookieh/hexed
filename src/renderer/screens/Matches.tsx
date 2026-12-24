import { useState } from "react";
import { PROFILE_PAGE } from "../../core/config.ts";
import type { HistoryRow } from "../../core/contract.ts";
import type { PlayedView } from "../../core/profile.ts";
import type { HeroView } from "../../core/view.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Button, Choice, Face, Picture, tint } from "../design/ui.tsx";
import { count, when } from "../format.ts";
import { Build, useStyles } from "./Match.tsx";
import { result } from "./Person.tsx";
import "./matches.css";

const DELIVERY: Record<HistoryRow["delivery"], string> = {
  none: "Not used in the game.",
  imported: "Installed by the mod.",
  copied: "Copied by hand.",
  failed: "Did not install.",
};
const SHOWN = { all: "All", builds: "With a Hexed build" };

/** One match. The API knows how it ended some minutes later, and only Hexed knows its build. */
interface Entry {
  id: string;
  at: number;
  hero: HeroView;
  played: PlayedView | undefined;
  build: HistoryRow | undefined;
}

function join(list: readonly PlayedView[], builds: readonly HistoryRow[]): Entry[] {
  const known = new Set(list.map(({ matchId }) => String(matchId)));
  return [
    ...list.map((played) => {
      const id = String(played.matchId);
      return { id, at: played.at * 1000, hero: played.hero, played, build: builds.find((row) => row.matchId === id) };
    }),
    ...builds
      .filter(({ matchId }) => !known.has(matchId))
      .map((build) => ({ id: build.matchId, at: build.at, hero: build.hero, played: undefined, build })),
  ].toSorted((a, b) => b.at - a.at);
}

export function Matches({ list, builds }: { list: readonly PlayedView[]; builds: readonly HistoryRow[] }) {
  const [shown, setShown] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const all = join(list, builds);
  const rows = all.filter(({ build }) => shown === "all" || build);
  // A shorter list can end before the page that was open.
  const last = Math.max(0, Math.ceil(rows.length / PROFILE_PAGE) - 1);
  const start = Math.min(page, last) * PROFILE_PAGE;
  const isMixed = builds.length > 0 && builds.length < all.length;
  return (
    <section>
      <header className="played-head">
        <h2>Matches</h2>
        {isMixed && <Choice options={SHOWN} value={shown} onChange={setShown} label="Matches to show" />}
      </header>
      <ol className="played">
        {rows.slice(start, start + PROFILE_PAGE).map((entry) => (
          <Row
            key={entry.id}
            entry={entry}
            isOpen={open === entry.id}
            onToggle={() => setOpen(open === entry.id ? null : entry.id)}
          />
        ))}
      </ol>
      {last > 0 && (
        <nav className="pages" aria-label="Pages of matches">
          <Button disabled={start === 0} onClick={() => setPage(start / PROFILE_PAGE - 1)}>
            Newer
          </Button>
          <span role="status">
            {`${start + 1} to ${Math.min(start + PROFILE_PAGE, rows.length)} of ${count(rows.length)}`}
          </span>
          <Button disabled={start / PROFILE_PAGE === last} onClick={() => setPage(start / PROFILE_PAGE + 1)}>
            Older
          </Button>
        </nav>
      )}
    </section>
  );
}

export const length = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const changes = (swaps: number): string =>
  swaps === 0 ? "Same as the base" : swaps === 1 ? "1 item changed" : `${swaps} items changed`;

function Row({ entry, isOpen, onToggle }: { entry: Entry; isOpen: boolean; onToggle(): void }) {
  const { hero, at, played, build } = entry;
  const won = played?.won ?? null;
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  const cells = (
    <>
      <Picture src={art?.card ?? hero.image} />
      <span>
        <strong>{hero.name}</strong>
        <time dateTime={new Date(at).toISOString()}>{when(at)}</time>
      </span>
      {played ? <Numbers match={played} /> : <span className="played-late">Result available in a few minutes</span>}
      {build ? (
        <span className="played-build">
          {changes(build.swaps)}
          <Icon name={isOpen ? "up" : "down"} />
        </span>
      ) : (
        <span />
      )}
    </>
  );
  return (
    <li className={won === null ? "" : won ? "won" : "lost"} style={tint(art?.color)}>
      {build ? (
        <button type="button" className="played-row" aria-expanded={isOpen} onClick={onToggle}>
          {cells}
        </button>
      ) : (
        <a className="played-row" href={`#hero-${hero.id}`}>
          {cells}
        </a>
      )}
      {build && isOpen && <Past row={build} />}
    </li>
  );
}

function Numbers({ match }: { match: PlayedView }) {
  const { won, kills, deaths, assists, souls, duration, ranked, change } = match;
  return (
    <>
      <b>{result(won)}</b>
      <span>
        {`${kills} / ${deaths} / ${assists}`}
        <small>{`KDA ${((kills + assists) / Math.max(1, deaths)).toFixed(1)}`}</small>
      </span>
      <span>
        {`${count(souls)} souls`}
        <small>{`${count(Math.round(souls / Math.max(1, duration / 60)))} per minute`}</small>
      </span>
      <span>
        {length(duration)}
        <small>{ranked ? (change ? `Ranked, ${change > 0 ? "+" : ""}${change}` : "Ranked") : "Unranked"}</small>
      </span>
    </>
  );
}

/** The build of a match, as it was. */
function Past({ row: { matchId, enemies, delivery, partial } }: { row: HistoryRow }) {
  const build = useLoaded(() => bridge.past(matchId), matchId);
  const [shown, styles] = useStyles(build ?? null);
  if (build === undefined) return null;
  return (
    <div className="played-past">
      <div className="played-enemies">
        <span>Against</span>
        {enemies.map((enemy) => (
          <Face key={enemy.id} hero={enemy} bare size={46} />
        ))}
        <span className="dim">{partial ? "Some enemies were missing." : DELIVERY[delivery]}</span>
      </div>
      {shown ? <Build build={shown} styles={styles} /> : <p>The build of this match is gone.</p>}
    </div>
  );
}
