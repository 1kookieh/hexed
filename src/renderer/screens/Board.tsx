/** The scoreboard of one match, over the screen. The X, Esc and a click outside close it. */
import { type ReactNode, useEffect, useRef } from "react";
import type { BoardPlayer, BoardTeam } from "../../core/board.ts";
import { t } from "../../core/text.ts";
import { bridge, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Empty, Picture } from "../design/ui.tsx";
import { count, when } from "../format.ts";
import "./board.css";

const COLUMNS = [
  ["souls", t("Souls")],
  ["kills", t("Kills")],
  ["deaths", t("Deaths")],
  ["assists", t("Assists")],
  ["damage", t("Damage")],
  ["objectives", t("Objectives")],
  ["healing", t("Healing")],
] as const;
type Key = (typeof COLUMNS)[number][0];

const length = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

interface Props {
  matchId: string;
  accountId: number | undefined;
  onClose(): void;
  children?: ReactNode;
}

export function Board({ matchId, accountId, onClose, children }: Props) {
  const board = useLoaded(
    () => bridge.board({ matchId: Number(matchId), accountId }),
    `${matchId} ${accountId ?? "me"}`,
    { name: "board", isFixed: true },
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const everybody = board?.teams.flatMap(({ players }) => players) ?? [];
  const best = Object.fromEntries(
    COLUMNS.map(([key]) => {
      const values = everybody.map((player) => player[key]);
      return [key, key === "deaths" ? Math.min(...values) : Math.max(...values)];
    }),
  ) as Record<Key, number>;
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
          <h2>{t("Match")}</h2>
          {board && (
            <p className="dim">
              {when(board.at)} <b>{length(board.duration)}</b>
            </p>
          )}
          <button type="button" aria-label={t("Close")} title={t("Close")} onClick={() => dialog.current?.close()}>
            <Icon name="shut" size={18} />
          </button>
        </header>
        {board?.teams.map((team) => (
          <Team key={team.name} team={team} best={best} />
        ))}
        {board === null && (
          <Empty title={t("These matches did not load")}>
            <p className="dim">{t("Try again in a minute.")}</p>
          </Empty>
        )}
        {children}
      </div>
    </dialog>
  );
}

function Team({ team, best }: { team: BoardTeam; best: Record<Key, number> }) {
  return (
    <table className={team.won ? "won" : "lost"}>
      <thead>
        <tr>
          <th scope="col">
            <b>{team.won ? t("Won") : t("Lost")}</b> {team.name}
          </th>
          {COLUMNS.map(([key, label]) => (
            <th key={key} scope="col">
              {label}
              {(key === "souls" || key === "kills") && <small>{count(team[key])}</small>}
            </th>
          ))}
          <th scope="col">{t("Items")}</th>
        </tr>
      </thead>
      <tbody>
        {team.players.map((player) => (
          <Line key={player.hero.id} player={player} best={best} />
        ))}
      </tbody>
    </table>
  );
}

function Line({ player, best }: { player: BoardPlayer; best: Record<Key, number> }) {
  const { hero, name, rank, accountId, isShown, items } = player;
  return (
    <tr className={isShown ? "shown" : ""}>
      <th scope="row">
        <div>
          <Picture src={hero.image} />
          <span>
            {accountId ? <a href={`#player-${accountId}`}>{name ?? t("Private profile")}</a> : t("Bot")}
            <small>{hero.name}</small>
          </span>
          {rank && (
            <span title={rank.name}>
              <Picture src={rank.image} />
            </span>
          )}
        </div>
      </th>
      {COLUMNS.map(([key]) => (
        <td key={key} className={player[key] === best[key] ? "best" : ""}>
          {count(player[key])}
        </td>
      ))}
      <td>
        <ul>
          {items.map((item) => (
            <li key={item.id} className={item.slot} title={item.name}>
              <Picture src={item.image} />
              <span className="hidden">{item.name}</span>
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}
