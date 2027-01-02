/** One match, over the screen and never longer than the window. The X, Esc and a click outside close it. */
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { Board as Ended, BoardItem, BoardPlayer, BoardTeam } from "../../core/board.ts";
import { matchSummary } from "../../core/matchSummary.ts";
import { t } from "../../core/text.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { AbilityOrder, Choice, Empty, Picture, tint, useItemTip } from "../design/ui.tsx";
import { compact, count, when } from "../format.ts";
import { copyMatchCard } from "./matchCard.ts";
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

const PARTS = { board: t("Scoreboard"), summary: t("Summary"), builds: t("Builds"), souls: t("Souls") };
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
  const [shareState, setShareState] = useState<"idle" | "busy" | "copied" | "saved">("idle");
  const dialog = useRef<HTMLDialogElement>(null);
  const artOf = useArt();
  useEffect(() => dialog.current?.showModal(), []);
  const everybody = board?.teams.flatMap(({ players }) => players) ?? [];
  const who = everybody.find(({ hero }) => hero.id === picked) ?? everybody.find(({ isShown }) => isShown);
  const player = who ?? everybody[0];
  const best = Object.fromEntries(ROWS.map(([key]) => [key, Math.max(...everybody.map((one) => one[key]))])) as Record<
    Key,
    number
  >;
  const won = board?.teams[0]?.won;
  const share = async (): Promise<void> => {
    if (!board || !player || shareState === "busy") return;
    setShareState("busy");
    try {
      const copied = await copyMatchCard(board, player, matchSummary(board, player), artOf(player.hero.id));
      setShareState(copied ? "copied" : "saved");
      setTimeout(() => setShareState("idle"), 2400);
    } catch {
      setShareState("idle");
    }
  };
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
          <div className="scoreboard-actions">
            {board && player && (
              <button
                type="button"
                className={`share-card${shareState === "copied" || shareState === "saved" ? " done" : ""}`}
                disabled={shareState === "busy"}
                title={t("Copy match card image")}
                onClick={() => void share()}
              >
                <Icon name={shareState === "copied" || shareState === "saved" ? "check" : "cards"} size={17} />
                <span>
                  {shareState === "copied" ? t("Copied") : shareState === "saved" ? t("Downloaded") : t("Share card")}
                </span>
              </button>
            )}
            <button type="button" aria-label={t("Close")} title={t("Close")} onClick={() => dialog.current?.close()}>
              <Icon name="shut" size={18} />
            </button>
          </div>
        </header>
        {part === "hexed" ? (
          build
        ) : board === undefined ? (
          [0, 1].map((side) => (
            <section key={side} className="scoreboard-team">
              {/* The room of the name, so that nothing moves when the match arrives. */}
              <h3>&nbsp;</h3>
              <ol className="team strips">
                {Array.from({ length: TEAM }, (_, index) => (
                  <li key={index} className="free empty" style={{ animationDelay: `${index * 70}ms` }} />
                ))}
              </ol>
            </section>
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
                // The strip that had the focus is gone, so the face of the same player takes it.
                requestAnimationFrame(() =>
                  dialog.current?.querySelector<HTMLElement>('.bought-who [aria-pressed="true"]')?.focus(),
                );
              }}
            />
          ))
        ) : part === "summary" ? (
          <Summary board={board} player={player} onPick={setPicked} />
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
                <span className={`plate-hero${player.isMvp ? " has-mvp" : ""}`}>{hero.name}</span>
                {player.isMvp && <span className="plate-mvp">MVP</span>}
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

function Summary(props: { board: Ended; player: BoardPlayer; onPick(heroId: number): void }) {
  const { board, player, onPick } = props;
  const artOf = useArt();
  const art = artOf(player.hero.id);
  const s = matchSummary(board, player);
  const bar = (value: number, avg: number): number =>
    Math.max(8, Math.min(100, Math.round((value / Math.max(1, avg * 1.6)) * 100)));
  const metrics = [
    {
      label: t("Souls / min"),
      value: String(s.spm),
      sub: `${s.spmDiffPct >= 0 ? "+" : ""}${s.spmDiffPct}% ${t("vs avg")}`,
      rank: `#${s.spmRank} / ${s.of}`,
      fill: bar(s.spm, s.spmAvg),
      good: s.spmDiffPct >= 5,
      bad: s.spmDiffPct <= -10,
    },
    {
      label: t("Damage / min"),
      value: String(s.dpm),
      sub: t("{share}% of team", { share: s.damageSharePct }),
      rank: `#${s.damageRank} / ${s.of}`,
      fill: bar(s.dpm, s.dpmAvg),
      good: s.damageRank <= 3,
      bad: s.damageSharePct < 11,
    },
    {
      label: t("Kill participation"),
      value: `${s.killParticipationPct}%`,
      sub: `${player.kills + player.assists} ${t("kills + assists")}`,
      rank: "",
      fill: Math.max(8, Math.min(100, s.killParticipationPct)),
      good: s.killParticipationPct >= 55,
      bad: s.killParticipationPct < 35,
    },
    {
      label: t("Objectives"),
      value: compact(s.objectives),
      sub: `${t("Avg")} ${compact(s.objectivesAvg)}`,
      rank: `#${s.objectivesRank} / ${s.of}`,
      fill: bar(s.objectives, s.objectivesAvg),
      good: s.objectivesRank <= 3 && s.objectives > 0,
      bad: s.objectives < s.objectivesAvg * 0.45,
    },
    {
      label: t("KDA"),
      value: s.kda.toFixed(1),
      sub: score(player),
      rank: `${t("Avg deaths")} ${s.deathsAvg.toFixed(1)}`,
      fill: Math.max(8, Math.min(100, Math.round((s.kda / 5) * 100))),
      good: s.kda >= 3,
      bad: player.deaths >= 7 && player.deaths > s.deathsAvg * 1.25,
    },
  ];
  return (
    <div className="summary" style={tint(art?.color)}>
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
      <div className="summary-hero">
        <div className="summary-face">
          <Picture src={art?.card ?? player.hero.image} />
        </div>
        <div className="summary-who">
          <h3>
            {player.hero.name}
            {player.isMvp && <span className="summary-mvp">MVP</span>}
          </h3>
          <p className="dim">
            {nameOf(player)} · <b>{score(player)}</b>
          </p>
        </div>
        {player.rank && (
          <div className="summary-rank" title={player.rank.name}>
            <Picture src={player.rank.image} />
          </div>
        )}
        <div className={`summary-grade grade-${s.grade.replace("+", "p").toLowerCase()}`}>
          <b>{s.grade}</b>
          <span>
            {t("Impact")} {s.score}
          </span>
        </div>
      </div>
      <ul className="summary-metrics">
        {metrics.map((metric) => (
          <li key={metric.label} className={metric.good ? "good" : metric.bad ? "bad" : ""}>
            <div className="metric-head">
              <span>{metric.label}</span>
              {metric.rank && <small>{metric.rank}</small>}
            </div>
            <strong>{metric.value}</strong>
            <div className="metric-bar" aria-hidden>
              <i style={{ width: `${metric.fill}%` }} />
            </div>
            <p>{metric.sub}</p>
          </li>
        ))}
      </ul>
      <div className="summary-points">
        <section className="points-good">
          <h4>{t("What went well")}</h4>
          {s.good.length > 0 ? (
            <ul>
              {s.good.map((point) => (
                <li key={point.text}>{point.text}</li>
              ))}
            </ul>
          ) : (
            <p className="dim">{t("Steady match without standout spikes.")}</p>
          )}
        </section>
        <section className="points-missed">
          <h4>{t("Room to improve")}</h4>
          {s.missed.length > 0 ? (
            <ul>
              {s.missed.map((point) => (
                <li key={point.text}>{point.text}</li>
              ))}
            </ul>
          ) : (
            <p className="dim">{t("No major gaps compared to the match average.")}</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** More items than two rows of the first number hold get smaller. */
const COLUMNS = { few: 14, many: 18 };
/** What one player bought and learned, in the order of the match. */
function Bought(props: { board: Ended; player: BoardPlayer; onPick(heroId: number): void }) {
  const { board, player, onPick } = props;
  const { accountId, hero, items, abilities } = player;
  const artOf = useArt();
  const columns = items.length > 2 * COLUMNS.few ? COLUMNS.many : COLUMNS.few;
  const rows = Math.max(2, Math.ceil(items.length / columns));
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
      <ol className="bought-items" style={{ "--columns": columns, "--rows": rows } as CSSProperties}>
        {items.map((item) => (
          <BoughtItem key={`${item.id} ${item.at}`} item={item} />
        ))}
      </ol>
      {abilities.length > 0 && <AbilityOrder abilities={abilities} />}
    </div>
  );
}

function BoughtItem({ item }: { item: BoardItem }) {
  const note = fate(item);
  const { on, tip } = useItemTip({ ...item, note });
  return (
    <li className={`${item.slot} ${item.isPart || item.soldAt ? "gone" : ""}`}>
      <button type="button" aria-label={`${item.name}. ${note}`} {...on}>
        <Picture src={item.image} />
        {tip}
      </button>
      <time aria-hidden>{length(item.at)}</time>
    </li>
  );
}

function fate({ at, soldAt, isPart }: BoardItem): string {
  if (soldAt) return t("Bought at {at}, sold at {sold}.", { at: length(at), sold: length(soldAt) });
  if (isPart) return t("Bought at {at}, part of a larger item later.", { at: length(at) });
  return t("Bought at {at}.", { at: length(at) });
}

/** Seconds between the times under the chart. */
const TICK = 600;
/** The largest lead takes up to three steps of a round size. */
function scaleOf(most: number): { step: number; steps: number } {
  const unit = 10 ** Math.floor(Math.log10(most / 3));
  const step = unit * ([1, 2, 2.5, 5].find((size) => size * unit * 3 >= most) ?? 10);
  return { step, steps: Math.ceil(most / step) };
}

/** How many souls the first team is ahead. Under the line, the other one leads. */
function Souls({ board: { teams, worth, duration } }: { board: Ended }) {
  const [at, setAt] = useState<number | null>(null);
  const leads = worth.map(({ at: time, souls: [own = 0, other = 0] }) => ({ time, own, other, lead: own - other }));
  type Lead = (typeof leads)[number];
  const start: Lead = { time: 0, own: 0, other: 0, lead: 0 };
  const largest = leads.reduce((most, one) => (Math.abs(one.lead) > Math.abs(most.lead) ? one : most), start);
  const last = leads.at(-1) ?? start;
  const { step, steps } = scaleOf(Math.max(1000, Math.abs(largest.lead)));
  const end = Math.max(duration, last.time, 1);
  const x = (time: number): number => (time / end) * 100;
  const y = (lead: number): number => 50 - (lead / (step * steps)) * 50;
  const line = leads.map(({ time, lead }, index) => `${index ? "L" : "M"}${x(time)} ${y(lead)}`).join("");
  const grid = Array.from({ length: 2 * steps + 1 }, (_, index) => (steps - index) * step);
  // The end of the match has its own label, so the last time before it keeps away.
  const times = Array.from({ length: Math.ceil(end / TICK) }, (_, index) => index * TICK).filter(
    (time) => x(time) < 92,
  );
  const sideOf = ({ lead }: Lead): string => (lead < 0 ? "behind" : "ahead");
  const spot = (one: Lead): CSSProperties => ({ left: `${x(one.time)}%`, top: `${y(one.lead)}%` });
  const shown = at === null ? undefined : leads[at];
  return (
    <div className="lead">
      <header>
        <h3>{t("Soul lead")}</h3>
        {largest.lead !== 0 && (
          <p className="dim">
            {t("Largest: {team}, {souls} at {time}", {
              team: teams[largest.lead < 0 ? 1 : 0]?.name ?? "",
              souls: count(Math.abs(largest.lead)),
              time: length(largest.time),
            })}
          </p>
        )}
      </header>
      <figure>
        <div
          className="lead-chart"
          onPointerMove={({ clientX, currentTarget }) => {
            const { left, width } = currentTarget.getBoundingClientRect();
            const time = ((clientX - left) / width) * end;
            const near = leads.map((one) => Math.abs(one.time - time));
            setAt(near.indexOf(Math.min(...near)));
          }}
          onPointerLeave={() => setAt(null)}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            {/* Wider than the chart, so that nothing cuts the line at its ends. */}
            <clipPath id="ahead">
              <rect x="-5" y="-5" width="110" height="55" />
            </clipPath>
            <clipPath id="behind">
              <rect x="-5" y="50" width="110" height="55" />
            </clipPath>
            {grid.map((souls) => (
              <path key={souls} className={souls ? "grid" : "grid even"} d={`M0 ${y(souls)}H100`} />
            ))}
            {(["ahead", "behind"] as const).map((side) => (
              <g key={side} className={side} clipPath={`url(#${side})`}>
                <path className="area" d={`${line}V50H0Z`} />
                <path className="edge" d={line} />
              </g>
            ))}
            {shown && <path className="now" d={`M${x(shown.time)} 0V100`} />}
          </svg>
          {grid.map((souls) => (
            <span key={souls} className="lead-souls" style={{ top: `${y(souls)}%` }}>
              {compact(Math.abs(souls))}
            </span>
          ))}
          {(["ahead", "behind"] as const).map((side, index) => (
            <b key={side} className={`lead-team ${side}`}>
              {teams[index]?.name}
            </b>
          ))}
          {[...times, end].map((time) => (
            <span key={time} className="lead-time" style={{ left: `${x(time)}%` }}>
              {length(time)}
            </span>
          ))}
          {[...new Set([largest, last, shown ?? last])].map((one) => (
            <i key={one.time} className={`lead-dot ${sideOf(one)}`} style={spot(one)} />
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
        </div>
        <b className={`lead-end ${sideOf(last)}`} style={{ top: `${y(last.lead)}%` }}>
          {compact(Math.abs(last.lead))}
        </b>
      </figure>
      <ol className="hidden">
        {leads.map(({ time, own, other }) => (
          <li key={time}>{`${length(time)}: ${teams[0]?.name} ${count(own)}, ${teams[1]?.name} ${count(other)}`}</li>
        ))}
      </ol>
    </div>
  );
}
