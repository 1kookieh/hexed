/** One match, over the screen and never longer than the window. The X, Esc and a click outside close it. */
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { Board as Ended, BoardItem, BoardPlayer, BoardTeam } from "../../core/board.ts";
import { t } from "../../core/text.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { AbilityOrder, Choice, Empty, Picture, tint } from "../design/ui.tsx";
import { compact, count, when } from "../format.ts";
import "./lobby.css";
import "./board.css";

const ROWS = [
  ["souls", t("Souls")],
  ["damage", t("Damage")],
  ["objectives", t("Objectives")],
  ["healing", t("Healing")],
] as const;
type Key = (typeof ROWS)[number][0];
/** The strip has no room for the last one. "Builds" shows all of them. */
const ON_STRIP = 3;
const TEAM = 6;

const PARTS = { board: t("Scoreboard"), builds: t("Builds"), souls: t("Souls") };
type Part = keyof typeof PARTS | "hexed";

const length = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const nameOf = ({ accountId, name }: BoardPlayer): string => name ?? (accountId ? t("Private profile") : t("Bot"));
const score = ({ kills, deaths, assists }: BoardPlayer): string => `${kills} / ${deaths} / ${assists}`;

interface Props {
  matchId: string;
  accountId: number | undefined;
  onClose(): void;
  /** The build of Hexed in this match, if it made one. */
  build: ReactNode;
}

export function Board({ matchId, accountId, onClose, build }: Props) {
  const board = useLoaded(
    () => bridge.board({ matchId: Number(matchId), accountId }),
    `${matchId} ${accountId ?? "me"}`,
    { name: "board", isFixed: true },
  );
  const [part, setPart] = useState<Part>("board");
  const [picked, setPicked] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const everybody = board?.teams.flatMap(({ players }) => players) ?? [];
  const who = everybody.find(({ hero }) => hero.id === picked) ?? everybody.find(({ isShown }) => isShown);
  const player = who ?? everybody[0];
  const best = Object.fromEntries(ROWS.map(([key]) => [key, Math.max(...everybody.map((one) => one[key]))])) as Record<
    Key,
    number
  >;
  const won = board?.teams[0]?.won;
  return (
    <dialog
      ref={dialog}
      className="scoreboard"
      aria-label={t("Match")}
      onClose={onClose}
      // The padding is inside, so only the backdrop has the dialog itself as the target.
      onClick={({ target, currentTarget }) => target === currentTarget && currentTarget.close()}
    >
      <div className="scoreboard-in" aria-busy={board === undefined}>
        <header>
          <div className="scoreboard-result">
            <h2 className={won === undefined ? "" : won ? "won" : "lost"}>
              {won === undefined ? t("Match") : won ? t("Won") : t("Lost")}
            </h2>
            {board && (
              <p className="dim">
                <b>{length(board.duration)}</b> {when(board.at)}
              </p>
            )}
          </div>
          <Choice<Part>
            options={(build ? { ...PARTS, hexed: t("Hexed build") } : PARTS) as Record<Part, string>}
            value={part}
            onChange={setPart}
            label={t("Parts of the match")}
          />
          <button type="button" aria-label={t("Close")} title={t("Close")} onClick={() => dialog.current?.close()}>
            <Icon name="shut" size={18} />
          </button>
        </header>
        {part === "hexed" ? (
          build
        ) : board === undefined ? (
          [0, 1].map((side) => (
            <ol key={side} className="team strips">
              {Array.from({ length: TEAM }, (_, index) => (
                <li key={index} className="free empty" style={{ animationDelay: `${index * 70}ms` }} />
              ))}
            </ol>
          ))
        ) : board === null || !player ? (
          <Empty title={t("These matches did not load")}>
            <p className="dim">{t("Try again in a minute.")}</p>
          </Empty>
        ) : part === "board" ? (
          board.teams.map((team) => (
            <Team
              key={team.name}
              team={team}
              best={best}
              onPick={(heroId) => {
                setPicked(heroId);
                setPart("builds");
              }}
            />
          ))
        ) : part === "builds" ? (
          <Bought board={board} player={player} onPick={setPicked} />
        ) : (
          <Souls board={board} />
        )}
      </div>
    </dialog>
  );
}

const useArt = (): ((heroId: number) => { card?: string | null; color?: string | null } | null | undefined) => {
  const { heroes } = useAppState();
  return (heroId) => heroes.find(({ id }) => id === heroId)?.art;
};

function Team(props: { team: BoardTeam; best: Record<Key, number>; onPick(heroId: number): void }) {
  const { team, best, onPick } = props;
  const artOf = useArt();
  return (
    <section className="scoreboard-team">
      <h3>
        {team.name}
        <span>{t("{kills} kills, {souls} souls", { kills: team.kills, souls: compact(team.souls) })}</span>
      </h3>
      <ol className="team strips">
        {team.players.map((player, index) => {
          const { hero, rank, isShown } = player;
          const art = artOf(hero.id);
          return (
            <li
              key={hero.id}
              className={isShown ? "me" : ""}
              style={{ ...tint(art?.color), "--deal": index } as CSSProperties}
            >
              <button
                type="button"
                title={t("What {name} bought", { name: hero.name })}
                onClick={() => onPick(hero.id)}
              >
                <Picture src={art?.card ?? hero.image} className="art" />
                <span className="plate-hero">{hero.name}</span>
                <span className="plate">
                  <span className="plate-name">
                    <strong>{nameOf(player)}</strong>
                    {rank && (
                      <span title={rank.name}>
                        <Picture src={rank.image} />
                      </span>
                    )}
                  </span>
                  <b>{score(player)}</b>
                  {ROWS.slice(0, ON_STRIP).map(([key, label]) => (
                    <span key={key} className="plate-row">
                      <span>{label}</span>
                      <b className={player[key] === best[key] ? "best" : ""}>{compact(player[key])}</b>
                    </span>
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** What one player bought and learned, in the order of the match. */
function Bought(props: { board: Ended; player: BoardPlayer; onPick(heroId: number): void }) {
  const { board, player, onPick } = props;
  const { accountId, hero, items, abilities } = player;
  const artOf = useArt();
  return (
    <div className="bought" style={tint(artOf(hero.id)?.color)}>
      <div className="bought-who">
        {board.teams.map((team) => (
          <ul key={team.name} className="strips" aria-label={team.name}>
            {team.players.map((one) => (
              <li key={one.hero.id} style={tint(artOf(one.hero.id)?.color)}>
                <button
                  type="button"
                  aria-pressed={one === player}
                  aria-label={one.hero.name}
                  title={`${one.hero.name}, ${nameOf(one)}`}
                  onClick={() => onPick(one.hero.id)}
                >
                  <Picture src={one.hero.image} />
                </button>
              </li>
            ))}
          </ul>
        ))}
      </div>
      <header>
        <h3>{hero.name}</h3>
        {accountId ? <a href={`#player-${accountId}`}>{nameOf(player)}</a> : <span>{nameOf(player)}</span>}
        <b>{score(player)}</b>
        {ROWS.map(([key, label]) => (
          <span key={key} className="dim">
            {label} <b>{compact(player[key])}</b>
          </span>
        ))}
      </header>
      <ol className={`bought-items ${items.length > 30 ? "many" : ""}`}>
        {items.map((item) => (
          <li key={`${item.id} ${item.at}`} className={`${item.slot} ${item.isPart || item.soldAt ? "gone" : ""}`}>
            <span title={fate(item)}>
              <Picture src={item.image} />
            </span>
            <span className="hidden">{fate(item)}</span>
            <time aria-hidden>{length(item.at)}</time>
          </li>
        ))}
      </ol>
      {abilities.length > 0 && <AbilityOrder abilities={abilities} />}
    </div>
  );
}

function fate({ name, at, soldAt, isPart }: BoardItem): string {
  if (soldAt) return t("{name}, bought at {at}, sold at {sold}", { name, at: length(at), sold: length(soldAt) });
  if (isPart) return t("{name}, bought at {at}, part of a larger item later", { name, at: length(at) });
  return t("{name}, bought at {at}", { name, at: length(at) });
}

const TICK = 600;
/** How many souls the first team is ahead. Under the line, the other one leads. */
function Souls({ board: { teams, worth, duration } }: { board: Ended }) {
  const [at, setAt] = useState<number | null>(null);
  const leads = worth.map(({ at: time, souls: [own = 0, other = 0] }) => ({ time, own, other, lead: own - other }));
  const top = Math.max(1000, ...leads.map(({ lead }) => Math.abs(lead)));
  const end = Math.max(duration, leads.at(-1)?.time ?? 1);
  const x = (time: number): number => (time / end) * 100;
  const y = (lead: number): number => 50 - (lead / top) * 46;
  const line = leads.map(({ time, lead }, index) => `${index ? "L" : "M"}${x(time)} ${y(lead)}`).join("");
  const largest = leads.reduce((most, one) => (Math.abs(one.lead) > Math.abs(most.lead) ? one : most), {
    ...{ time: 0, own: 0, other: 0, lead: 0 },
  });
  const nameAt = (lead: number): string => teams[lead < 0 ? 1 : 0]?.name ?? "";
  const shown = at === null ? null : leads[at];
  return (
    <div className="lead">
      <header>
        <h3>{t("Soul lead")}</h3>
        <p className="dim">
          {t("Largest: {team}, {souls} at {time}", {
            ...{ team: nameAt(largest.lead), souls: count(Math.abs(largest.lead)), time: length(largest.time) },
          })}
        </p>
      </header>
      <figure
        onPointerMove={({ clientX, currentTarget }) => {
          const { left, width } = currentTarget.getBoundingClientRect();
          const time = ((clientX - left) / width) * end;
          const near = leads.map((one) => Math.abs(one.time - time));
          setAt(near.indexOf(Math.min(...near)));
        }}
        onPointerLeave={() => setAt(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <clipPath id="ahead">
            <rect width="100" height="50" />
          </clipPath>
          <clipPath id="behind">
            <rect y="50" width="100" height="50" />
          </clipPath>
          {[1, 0.5, 0, -0.5, -1].map((share) => (
            <path key={share} className={share ? "" : "even"} d={`M0 ${y(top * share)}H100`} />
          ))}
          {(["ahead", "behind"] as const).map((side) => (
            <g key={side} className={side} clipPath={`url(#${side})`}>
              <path className="area" d={`${line}V50H0Z`} />
              <path className="edge" d={line} />
            </g>
          ))}
          {shown && <path className="now" d={`M${x(shown.time)} 0V100`} />}
        </svg>
        {[1, 0.5, -0.5, -1].map((share) => (
          <span key={share} className="lead-souls" style={{ top: `${y(top * share)}%` }}>
            {compact(top * Math.abs(share))}
          </span>
        ))}
        {[0, 1].map((side) => (
          <b key={side} className="lead-team" style={side ? { bottom: 8 } : { top: 8 }}>
            {teams[side]?.name}
          </b>
        ))}
        {Array.from({ length: Math.floor((end - 60) / TICK) }, (_, index) => (index + 1) * TICK).map((time) => (
          <span key={time} className="lead-time" style={{ left: `${x(time)}%` }}>
            {length(time)}
          </span>
        ))}
        {shown && (
          <div
            className="lead-tip"
            style={x(shown.time) > 50 ? { right: `${102 - x(shown.time)}%` } : { left: `${x(shown.time) + 2}%` }}
          >
            <time>{length(shown.time)}</time>
            {[shown.own, shown.other].map((souls, side) => (
              <span key={side}>
                {teams[side]?.name} <b>{count(souls)}</b>
              </span>
            ))}
          </div>
        )}
      </figure>
      <ol className="hidden">
        {leads.map(({ time, own, other }) => (
          <li key={time}>{`${length(time)}: ${teams[0]?.name} ${count(own)}, ${teams[1]?.name} ${count(other)}`}</li>
        ))}
      </ol>
    </div>
  );
}
