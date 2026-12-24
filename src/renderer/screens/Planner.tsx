import { useEffect, useMemo, useRef, useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { Insights } from "../../core/insights.ts";
import { rankHeroes, rankItems } from "../../core/rank.ts";
import { bridge, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Answer, Button, Empty, Face, ItemCard, Picture, tint } from "../design/ui.tsx";
import { count, points } from "../format.ts";
import { Build, useStyles } from "./Match.tsx";
import "./planner.css";

const TEAM = 6;
const SHOWN = 8;
interface Board {
  me: number | null;
  enemies: number[];
}
// Kept while another screen is open.
let kept: Board = { me: null, enemies: [] };

/** Any team, before the match: who does well against it, what everybody buys against it, and the build. */
export function Planner() {
  const { heroes, match, data } = useAppState();
  const [board, setBoard] = useState(kept);
  const [target, setTarget] = useState<"me" | "enemies">("enemies");
  const insights = useLoaded(() => bridge.insights(), data.key);
  const { me, enemies } = board;
  const change = (next: Partial<Board>): void => setBoard((old) => (kept = { ...old, ...next }));
  const rowOf = (id: number | null): HeroRow | undefined => heroes.find((hero) => hero.id === id);

  const toggle = (id: number): void => {
    if (target === "me") {
      change({ me: id === me ? null : id, enemies: enemies.filter((enemy) => enemy !== id) });
      setTarget("enemies");
    } else if (enemies.includes(id)) change({ enemies: enemies.filter((enemy) => enemy !== id) });
    else if (id !== me && enemies.length < TEAM) {
      change({ enemies: [...enemies, id] });
      if (!me && enemies.length === TEAM - 1) setTarget("me");
    }
  };
  const mine = rowOf(me);
  const isPicking = target === "me" || enemies.length < TEAM;
  const teams = useRef<HTMLDivElement>(null);
  // The picker leaves with the keyboard focus inside it.
  useEffect(() => {
    if (!isPicking && document.activeElement === document.body) teams.current?.querySelector("button")?.focus();
  }, [isPicking]);
  return (
    <div className="page planner" style={tint(mine?.art.color)}>
      <header className="planner-head">
        <div>
          <h1>Planner</h1>
          <p className="dim">Pick the enemy team, and see who and what does well against it.</p>
        </div>
        {match?.hero && match.enemies.length > 0 && (
          <Button onClick={() => change({ me: match.hero?.id ?? null, enemies: match.enemies.map(({ id }) => id) })}>
            Use the current match
          </Button>
        )}
        <Button kind="quiet" disabled={!me && enemies.length === 0} onClick={() => change({ me: null, enemies: [] })}>
          Clear
        </Button>
      </header>

      <div className="board" ref={teams}>
        <Slot
          hero={mine}
          label="Your hero"
          active={target === "me"}
          onClick={() => {
            change({ me: null });
            setTarget("me");
          }}
        />
        <span className="board-vs">vs</span>
        <ol>
          {Array.from({ length: TEAM }, (_, index) => {
            const enemy = rowOf(enemies[index] ?? null);
            return (
              <li key={index}>
                <Slot
                  hero={enemy}
                  label={`Enemy ${index + 1}`}
                  active={target === "enemies" && index === enemies.length}
                  onClick={() => {
                    change({ enemies: enemies.filter((_, place) => place !== index) });
                    setTarget("enemies");
                  }}
                />
              </li>
            );
          })}
        </ol>
      </div>

      {/* With both sides complete, the answers take its place. A click on a hero above brings it back. */}
      {isPicking && (
        <Picker
          heroes={heroes}
          label={target === "me" ? "Choose your hero" : `Choose the enemies: ${enemies.length} of ${TEAM}`}
          chosen={target === "me" ? (me ? [me] : []) : enemies}
          isFull={target === "enemies" && enemies.length === TEAM}
          blocked={target === "me" ? null : me}
          onPick={toggle}
        />
      )}

      {enemies.length > 0 && insights && (
        <Rankings insights={insights} enemies={enemies} me={me} onPick={(id) => change({ me: id })} />
      )}
      {mine && enemies.length > 0 && (
        <Plan key={`${me} ${enemies.toSorted((a, b) => a - b).join()}`} hero={mine} enemies={enemies} />
      )}
    </div>
  );
}

function Slot({
  hero,
  label,
  active,
  onClick,
}: {
  hero: HeroRow | undefined;
  label: string;
  active: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className={`slot ${active ? "active" : ""}`}
      style={tint(hero?.art.color)}
      aria-label={hero ? `${label}: ${hero.name}. Remove` : `${label}: empty. Choose`}
      onClick={onClick}
    >
      {hero && <Picture src={hero.art.card ?? hero.image} />}
      <span>{hero?.name ?? label}</span>
      {hero && <Icon name="close" size={16} />}
    </button>
  );
}

function Picker({
  heroes,
  label,
  chosen,
  isFull,
  blocked,
  onPick,
}: {
  heroes: HeroRow[];
  label: string;
  chosen: number[];
  isFull: boolean;
  blocked: number | null;
  onPick(id: number): void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const found = heroes.filter(({ name }) => name.toLowerCase().includes(wanted));
  return (
    <section className="picker">
      <header>
        <h2>{label}</h2>
        <label className="heroes-find">
          <Icon name="search" size={18} />
          <input
            id="planner-search"
            type="search"
            placeholder="Find a hero"
            aria-label="Find a hero to pick"
            value={search}
            onChange={({ target }) => setSearch(target.value)}
            onKeyDown={({ key }) => {
              const pick = found.find(({ id }) => id !== blocked && !chosen.includes(id));
              if (key !== "Enter" || !pick || isFull) return;
              onPick(pick.id);
              setSearch("");
            }}
          />
        </label>
      </header>
      <ul>
        {found.map((hero) => {
          const isChosen = chosen.includes(hero.id);
          return (
            <li key={hero.id}>
              <button
                type="button"
                title={hero.name}
                aria-label={hero.name}
                aria-pressed={isChosen}
                disabled={hero.id === blocked || (isFull && !isChosen)}
                style={tint(hero.art.color)}
                onClick={() => onPick(hero.id)}
              >
                <Picture src={hero.image} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Rankings({
  insights,
  enemies,
  me,
  onPick,
}: {
  insights: Insights;
  enemies: number[];
  me: number | null;
  onPick(id: number): void;
}) {
  const { heroes } = useAppState();
  const best = useMemo(() => rankHeroes(insights, enemies), [insights, enemies]);
  const items = useMemo(() => rankItems(insights, enemies).slice(0, SHOWN), [insights, enemies]);
  const widest = Math.max(0.001, ...best.map(({ change }) => Math.abs(change)));
  return (
    <div className="rankings">
      <section>
        <h2>Best heroes against them</h2>
        <p className="dim">Change of the usual win rate, in points. {insights.scope}</p>
        {best.length === 0 ? (
          <p>No data for this team yet.</p>
        ) : (
          <ol>
            {best.slice(0, SHOWN).map(({ heroId, change, matches }) => {
              const hero = heroes.find(({ id }) => id === heroId);
              return (
                hero && (
                  <li key={heroId}>
                    <button type="button" aria-pressed={heroId === me} onClick={() => onPick(heroId)}>
                      <Face hero={hero} size={40} />
                      <span className="meter">
                        <i
                          className={change < 0 ? "less" : "more"}
                          style={{ width: `${(Math.abs(change) / widest) * 100}%` }}
                        />
                      </span>
                      <strong className={change < 0 ? "bad" : "good"}>{points(change)}</strong>
                      <span className="dim">{count(matches)} matches</span>
                    </button>
                  </li>
                )
              );
            })}
          </ol>
        )}
      </section>
      <section>
        <h2>What everybody buys against them</h2>
        <p className="dim">
          How much more all heroes buy it against this whole team. Your build only takes what fits your hero.
        </p>
        {items.length === 0 ? (
          <p>Nothing stands out against this team.</p>
        ) : (
          <ul className="wanted">
            {items.map(({ row, score, matches }) => (
              <li key={row.item.id}>
                <ItemCard item={row.item} />
                <span>
                  <b>{Math.exp(score).toFixed(1)}x</b> as often, {count(matches)} matches
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Plan({ hero, enemies }: { hero: HeroRow; enemies: number[] }) {
  const result = useLoaded(() => bridge.plan({ heroId: hero.id, enemies }), "once");
  const { run, busy, result: answer } = useAction();
  const [build, styles] = useStyles(result && "build" in result ? result.build : null);
  return (
    <section className="plan">
      <header className="planner-head">
        <h2>{hero.name} against this team</h2>
        <Answer result={answer} />
        <Button
          kind="main"
          icon="copy"
          busy={busy}
          disabled={!build}
          onClick={() => void run({ type: "copy-plan", ...(build && { style: build.style.key }) })}
        >
          Copy to game
        </Button>
      </header>
      {build ? (
        <Build build={build} styles={styles} />
      ) : result === undefined ? (
        <p className="dim" role="status">
          Making the build.
        </p>
      ) : (
        <Empty title="No build for this plan">
          <p className="dim">{result && "error" in result ? result.error : "Try again in a moment."}</p>
        </Empty>
      )}
    </section>
  );
}
