import { Fragment, useMemo, useState } from "react";
import { PROFILE_PAGE } from "../../core/config.ts";
import type { HistoryRow } from "../../core/contract.ts";
import type { PlayedView } from "../../core/profile.ts";
import { statsOf } from "../../core/record.ts";
import type { HeroView } from "../../core/view.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Choice, Face, ItemCard, Picture, tint } from "../design/ui.tsx";
import { decimal, plural, t } from "../../core/text.ts";
import { clock, dayName, percent, startOfDay } from "../format.ts";
import { Board } from "./Board.tsx";
import { useStyles } from "./Match.tsx";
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
  const all = useMemo(() => join(list, builds), [list, builds]);
  const rows = all.filter(({ build }) => shown === "all" || build);
  // A shorter list can end before the page that was open.
  const last = Math.max(0, Math.ceil(rows.length / PROFILE_PAGE) - 1);
  const start = Math.min(page, last) * PROFILE_PAGE;
  const shownMatch = all.find(({ id }) => id === open);
  // A day counts all of its matches, also the ones on another page.
  const days = Map.groupBy(rows, ({ at }) => startOfDay(at));
  const isMixed = builds.length > 0 && builds.length < all.length;
  return (
    <section>
      <header className="played-head">
        <h2>{t("Matches")}</h2>
        {isMixed && <Choice options={SHOWN} value={shown} onChange={setShown} label={t("Matches to show")} />}
      </header>
      <ol className="played">
        {rows.slice(start, start + PROFILE_PAGE).map((entry, index, page) => {
          const day = startOfDay(entry.at);
          const before = page[index - 1];
          return (
            <Fragment key={entry.id}>
              {(!before || startOfDay(before.at) !== day) && <Day at={day} matches={days.get(day) ?? []} />}
              <Row entry={entry} onOpen={() => setOpen(entry.id)} />
            </Fragment>
          );
        })}
      </ol>
      {shownMatch && (
        <Board
          matchId={shownMatch.id}
          accountId={accountId}
          onClose={() => setOpen(null)}
          build={shownMatch.build && <Past row={shownMatch.build} />}
        />
      )}
      {last > 0 && <Pages current={Math.min(page, last)} last={last} total={rows.length} onChange={setPage} />}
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

/** The API needs some minutes. After this long the result is missing for another reason. */
const LATE_MS = 2 * 60 * 60_000;
const isLate = (at: number): boolean => Date.now() - at < LATE_MS;

const wins = (n: number): string => plural(n, "1 win", "{n} wins");
const losses = (n: number): string => plural(n, "1 loss", "{n} losses");
/** The heroes that fit beside the numbers in the smallest window. */
const DAY_HEROES = 5;

/** What a day of matches says: how many were won, the KDA, and how each hero did. */
function Day({ at, matches }: { at: number; matches: readonly Entry[] }) {
  const { heroes } = useAppState();
  const stats = statsOf(matches.flatMap(({ played }) => played ?? []));
  return (
    <li className="played-day">
      <h3>
        <time dateTime={new Date(at).toISOString()}>{dayName(at)}</time>
      </h3>
      {stats && (
        <>
          <p>
            <b className="won">{wins(stats.all.wins)}</b>
            <b className="lost">{losses(stats.all.matches - stats.all.wins)}</b>
            <span>{percent(stats.all.wins / stats.all.matches, 0)}</span>
            <span>{t("KDA {kda}", { kda: decimal(stats.all.kda) })}</span>
          </p>
          <ul>
            {stats.heroes.slice(0, DAY_HEROES).map((own) => {
              const lost = own.matches - own.wins;
              const text = `${own.hero.name}: ${wins(own.wins)}, ${losses(lost)}`;
              return (
                <li key={own.hero.id} title={text} style={tint(heroes.find(({ id }) => id === own.hero.id)?.art.color)}>
                  <Picture src={own.hero.image} />
                  <span aria-hidden>
                    <b className="won">{own.wins}</b>-<b className="lost">{lost}</b>
                  </span>
                  <span className="hidden">{text}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </li>
  );
}

function Row({ entry, onOpen }: { entry: Entry; onOpen(): void }) {
  const { hero, at, played, build } = entry;
  const won = played?.won ?? null;
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  const cells = (
    <>
      <Picture src={hero.image} />
      <span>
        <strong>{hero.name}</strong>
        <time dateTime={new Date(at).toISOString()}>{clock(at)}</time>
      </span>
      {played ? (
        <Numbers match={played} />
      ) : (
        <span className="played-late">{isLate(at) && t("Result available in a few minutes")}</span>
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
  const { won, kills, deaths, assists, souls, duration, ranked, brawl, change } = match;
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
          {brawl
            ? t("Street Brawl")
            : ranked
              ? change
                ? t("Ranked, {change}", { change: `${change > 0 ? "+" : ""}${change}` })
                : t("Ranked")
              : t("Unranked")}
        </small>
      </span>
    </>
  );
}

/** The build of a match, as it was: what changed because of the enemies, and all the items of each phase. */
function Past({ row: { matchId, enemies, delivery, partial } }: { row: HistoryRow }) {
  const build = useLoaded(() => bridge.past(matchId), matchId);
  const [shown, styles] = useStyles(build ?? null);
  if (build === undefined) return null;
  return (
    <div className="past">
      <div className="past-enemies">
        <span>{t("Against")}</span>
        {enemies.map((enemy) => (
          <Face key={enemy.id} hero={enemy} bare size={40} />
        ))}
        <span className="dim">{partial ? t("Some enemies were missing.") : DELIVERY[delivery]}</span>
        {styles}
      </div>
      {shown ? (
        <>
          <section>
            <h3>{t("Changed for this team")}</h3>
            {shown.swaps.length === 0 && <p className="dim">{changes(0)}</p>}
            <ul className="past-swaps">
              {shown.swaps.map(({ in: item, out, later, title, reason }) => (
                <li key={item.id} title={reason}>
                  <Picture src={item.image} />
                  <div>
                    <strong>{item.name}</strong>
                    <p>
                      <em className="mark-tag">{title}</em>
                      {out &&
                        (later ? t("Before {name}", { name: out.name }) : t("Instead of {name}", { name: out.name }))}
                    </p>
                    <p className="past-why">{reason}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <div className="past-steps">
            {shown.steps
              .filter(({ items }) => items.length > 0)
              .map(({ step, title, items }) => (
                <section key={step}>
                  <h3>{title}</h3>
                  <ol className="items small">
                    {items.map((item, index) => (
                      <li key={item.id}>
                        <ItemCard item={item} index={index} />
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
          </div>
        </>
      ) : (
        <p>{t("The build of this match is gone.")}</p>
      )}
    </div>
  );
}
