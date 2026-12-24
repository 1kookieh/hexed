import { useState } from "react";
import { PROFILE_PAGE } from "../../core/config.ts";
import type { HistoryRow } from "../../core/contract.ts";
import type { PlayedView } from "../../core/profile.ts";
import type { HeroView } from "../../core/view.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Choice, Face, Picture, tint } from "../design/ui.tsx";
import { decimal, plural, t } from "../../core/text.ts";
import { when } from "../format.ts";
import { Board } from "./Board.tsx";
import { Build, useStyles } from "./Match.tsx";
import { result } from "./Person.tsx";
import "./matches.css";

const DELIVERY: Record<HistoryRow["delivery"], string> = {
  none: t("Not used in the game."),
  imported: t("Installed by the mod."),
  copied: t("Copied by hand."),
  failed: t("Did not install."),
};
const SHOWN = { all: t("All"), builds: t("With a Hexed build") };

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

export function Matches(props: {
  list: readonly PlayedView[];
  builds: readonly HistoryRow[];
  /** Whose matches these are. Without one, the player of this computer. */
  accountId?: number | undefined;
}) {
  const { list, builds, accountId } = props;
  const [shown, setShown] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const all = join(list, builds);
  const rows = all.filter(({ build }) => shown === "all" || build);
  // A shorter list can end before the page that was open.
  const last = Math.max(0, Math.ceil(rows.length / PROFILE_PAGE) - 1);
  const start = Math.min(page, last) * PROFILE_PAGE;
  const shownMatch = all.find(({ id }) => id === open);
  const isMixed = builds.length > 0 && builds.length < all.length;
  return (
    <section>
      <header className="played-head">
        <h2>{t("Matches")}</h2>
        {isMixed && <Choice options={SHOWN} value={shown} onChange={setShown} label={t("Matches to show")} />}
      </header>
      <ol className="played">
        {rows.slice(start, start + PROFILE_PAGE).map((entry) => (
          <Row key={entry.id} entry={entry} onOpen={() => setOpen(entry.id)} />
        ))}
      </ol>
      {shownMatch && (
        <Board matchId={shownMatch.id} accountId={accountId} onClose={() => setOpen(null)}>
          {shownMatch.build && <Past row={shownMatch.build} />}
        </Board>
      )}
      {rows.length > 0 && <Pages current={Math.min(page, last)} last={last} total={rows.length} onChange={setPage} />}
    </section>
  );
}

/** The first and the last page, and the ones around the current one. Null is a gap. */
function around(current: number, last: number): (number | null)[] {
  const start = Math.max(1, Math.min(current - 1, last - 3));
  const near = [start, start + 1, start + 2].filter((page) => page > 0 && page < last);
  const pages = [...new Set([0, ...near, last])];
  return pages.flatMap((page, index) => (index > 0 && page - (pages[index - 1] ?? 0) > 1 ? [null, page] : [page]));
}

function Pages(props: { current: number; last: number; total: number; onChange(page: number): void }) {
  const { current, last, total, onChange } = props;
  const start = current * PROFILE_PAGE;
  return (
    <nav className="pages" aria-label={t("Pages of matches")}>
      <span role="status">
        {t("{from} to {to} of {total}", { from: start + 1, to: Math.min(start + PROFILE_PAGE, total), total })}
      </span>
      <div>
        <button type="button" disabled={current === 0} aria-label={t("Newer")} onClick={() => onChange(current - 1)}>
          <Icon name="down" size={18} />
        </button>
        {around(current, last).map((page, index) =>
          page === null ? (
            <span key={`gap ${index}`}>…</span>
          ) : (
            <button
              key={page}
              type="button"
              aria-label={t("Page {page}", { page: page + 1 })}
              aria-current={page === current ? "page" : undefined}
              onClick={() => onChange(page)}
            >
              {page + 1}
            </button>
          ),
        )}
        <button type="button" disabled={current === last} aria-label={t("Older")} onClick={() => onChange(current + 1)}>
          <Icon name="up" size={18} />
        </button>
      </div>
    </nav>
  );
}

export const length = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const changes = (swaps: number): string =>
  swaps === 0 ? t("Same as the base") : plural(swaps, "1 item changed", "{n} items changed");

function Row({ entry, onOpen }: { entry: Entry; onOpen(): void }) {
  const { hero, at, played, build } = entry;
  const won = played?.won ?? null;
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  const cells = (
    <>
      <Picture src={hero.image} />
      <span>
        <strong>{hero.name}</strong>
        <time dateTime={new Date(at).toISOString()}>{when(at)}</time>
      </span>
      {played ? (
        <Numbers match={played} />
      ) : (
        <span className="played-late">{t("Result available in a few minutes")}</span>
      )}
      {build ? <span className="played-build">{changes(build.swaps)}</span> : <span />}
    </>
  );
  return (
    <li className={won === null ? "" : won ? "won" : "lost"} style={tint(art?.color)}>
      <button type="button" className="played-row" aria-haspopup="dialog" onClick={onOpen}>
        {cells}
      </button>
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
        <small>{t("KDA {kda}", { kda: decimal((kills + assists) / Math.max(1, deaths)) })}</small>
      </span>
      <span>
        {t("{souls} souls", { souls })}
        <small>{t("{souls} per minute", { souls: Math.round(souls / Math.max(1, duration / 60)) })}</small>
      </span>
      <span>
        {length(duration)}
        <small>
          {ranked
            ? change
              ? t("Ranked, {change}", { change: `${change > 0 ? "+" : ""}${change}` })
              : t("Ranked")
            : t("Unranked")}
        </small>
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
        <span>{t("Against")}</span>
        {enemies.map((enemy) => (
          <Face key={enemy.id} hero={enemy} bare size={46} />
        ))}
        <span className="dim">{partial ? t("Some enemies were missing.") : DELIVERY[delivery]}</span>
      </div>
      {shown ? <Build build={shown} styles={styles} /> : <p>{t("The build of this match is gone.")}</p>}
    </div>
  );
}
