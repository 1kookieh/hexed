import { useState } from "react";
import type { HistoryRow } from "../../core/contract.ts";
import type { PlayedView } from "../../core/profile.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Empty, Face, Picture, tint } from "../design/ui.tsx";
import { when } from "../format.ts";
import { Build, useStyles } from "./Match.tsx";
import { Result, useProfile } from "./Profile.tsx";
import "./history.css";

const DELIVERY: Record<HistoryRow["delivery"], string> = {
  none: "Not used in the game",
  imported: "Put in the game",
  copied: "Copied by hand",
  failed: "The game did not take it",
};

export function History() {
  const { match } = useAppState();
  const rows = useLoaded(() => bridge.history(), match?.matchId ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const played = useProfile()?.list;
  if (rows === undefined) return <div className="page" />;
  return (
    <div className="page">
      <h1>History</h1>
      {!rows?.length ? (
        <Empty title="No matches yet">
          <p className="dim">Each match keeps the exact build that you had against that team.</p>
        </Empty>
      ) : (
        <ol className="matches">
          {rows.map((row) => (
            <Row
              key={row.matchId}
              row={row}
              played={played?.find(({ matchId }) => String(matchId) === row.matchId)}
              isOpen={open === row.matchId}
              onToggle={() => setOpen(open === row.matchId ? null : row.matchId)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function Row({
  row,
  played,
  isOpen,
  onToggle,
}: {
  row: HistoryRow;
  /** How it ended. The API knows it some minutes after the match. */
  played: PlayedView | undefined;
  isOpen: boolean;
  onToggle(): void;
}) {
  const { heroes } = useAppState();
  const { hero, enemies, swaps, at, delivery, partial } = row;
  const art = heroes.find(({ id }) => id === hero.id)?.art;
  return (
    <li style={tint(art?.color)}>
      <button type="button" className="matches-row" aria-expanded={isOpen} onClick={onToggle}>
        <Picture src={art?.card ?? hero.image} className="matches-hero" />
        <span>
          <strong>{hero.name}</strong>
          <span>
            {played && <Result match={played} />}
            {when(at)}
          </span>
        </span>
        <span className="matches-enemies">
          {enemies.map((enemy) => (
            <Face key={enemy.id} hero={enemy} bare size={46} />
          ))}
        </span>
        <span>
          <b>{swaps === 0 ? "Same as the base" : swaps === 1 ? "1 item changed" : `${swaps} items changed`}</b>
          <span>{partial ? "Not all enemies were read" : DELIVERY[delivery]}</span>
        </span>
        <Icon name={isOpen ? "up" : "down"} />
      </button>
      {isOpen && <Past matchId={row.matchId} />}
    </li>
  );
}

function Past({ matchId }: { matchId: string }) {
  const build = useLoaded(() => bridge.past(matchId), matchId);
  const [shown, styles] = useStyles(build ?? null);
  if (build === undefined) return null;
  return (
    <div className="matches-build">
      {shown ? <Build build={shown} styles={styles} /> : <p>The build of this match is gone.</p>}
    </div>
  );
}
