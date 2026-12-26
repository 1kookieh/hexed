import { useEffect, useMemo, useRef, useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { Insights } from "../../core/insights.ts";
import { rankHeroes, rankItems } from "../../core/rank.ts";
import { bridge, remembered, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Answer, Button, Empty, Face, Picture, tint, useItemTip } from "../design/ui.tsx";
import { plural, t, times } from "../../core/text.ts";
import type { ItemView } from "../../core/view.ts";
import { count, points } from "../format.ts";
import { Build, useStyles } from "./Match.tsx";
import "./planner.css";

const TEAM = 6;
const SHOWN = 8;
/** The change that fills a bar: hardly any hero gains more than this against a whole team, so a weak result looks weak. */
const FULL_BAR = 0.03;
interface Board {
  me: number | null;
  enemies: number[];
}
// Kept while another screen is open.
const kept = remembered<Board>("planner", { me: null, enemies: [] });

/** Any team, before the match: who does well against it, what everybody buys against it, and the build. */
export function Planner() {
  const { heroes, match, data } = useAppState();
  const [board, setBoard] = useState<Board>({ ...kept });
  const [isMeFirst, setMeFirst] = useState(false);
  const insights = useLoaded(() => bridge.insights(), data.key, { name: "insights", isFixed: true, about: "insights" });
  const { me, enemies } = board;
  const isFull = enemies.length === TEAM;
  /** What the picker asks for. The enemies come first, until the player asks for the own place. */
  const target = !me && (isFull || isMeFirst) ? "me" : isFull ? null : "enemies";
  const change = (next: Partial<Board>): void => {
    setBoard({ ...Object.assign(kept, next) });
    setMeFirst(false);
  };
  const rowOf = (id: number | null): HeroRow | undefined => heroes.find((hero) => hero.id === id);

  const toggle = (id: number): void => {
    if (target === "me") change({ me: id });
    else change({ enemies: enemies.includes(id) ? enemies.filter((enemy) => enemy !== id) : [...enemies, id] });
  };
  const mine = rowOf(me);
  const isComplete = !target;
  const teams = useRef<HTMLDivElement>(null);
  // The picker leaves with the keyboard focus inside it.
  useEffect(() => {
    if (isComplete && document.activeElement === document.body) teams.current?.querySelector("button")?.focus();
  }, [isComplete]);
  const plan = mine && enemies.length > 0 && (
    <Plan key={`${me} ${enemies.toSorted((a, b) => a - b).join()}`} hero={mine} enemies={enemies} />
  );
  return (
    <div className="page planner" style={tint(mine?.art.color)}>
      <header className="planner-head">
        <h1>{t("Planner")}</h1>
        {match?.hero && match.enemies.length > 0 && (
          <Button onClick={() => change({ me: match.hero?.id ?? null, enemies: match.enemies.map(({ id }) => id) })}>
            {t("Use the current match")}
          </Button>
        )}
        <Button kind="quiet" disabled={!me && enemies.length === 0} onClick={() => change({ me: null, enemies: [] })}>
          {t("Clear")}
        </Button>
      </header>

      <div className={`board ${isComplete ? "complete" : ""}`} ref={teams}>
        <Slot
          hero={mine}
          label={t("Your hero")}
          active={target === "me"}
          onClick={() => {
            change({ me: null });
            setMeFirst(true);
          }}
        />
        <span className="board-vs">{t("vs")}</span>
        <ol className="strips">
          {Array.from({ length: TEAM }, (_, index) => {
            const enemy = rowOf(enemies[index] ?? null);
            return (
              <li key={index}>
                <Slot
                  hero={enemy}
                  label={t("Enemy {number}", { number: index + 1 })}
                  active={target === "enemies" && index === enemies.length}
                  onClick={() => change({ enemies: enemies.filter((_, place) => place !== index) })}
                />
              </li>
            );
          })}
        </ol>
      </div>

      {/* With both sides complete, the build takes its place. A click on a hero above brings it back. */}
      {target ? (
        <Picker
          heroes={heroes}
          label={
            target === "me"
              ? t("Choose your hero")
              : t("Choose the enemies: {picked} of {total}", { picked: enemies.length, total: TEAM })
          }
          chosen={enemies}
          blocked={target === "me" ? enemies : me ? [me] : []}
          onPick={toggle}
        />
      ) : (
        plan
      )}
      {enemies.length > 0 && insights && (
        <Rankings
          insights={insights}
          enemies={enemies}
          me={me}
          onPick={(id) => {
            change({ me: id });
            // The build of the new hero is above.
            if (isFull) teams.current?.closest("main")?.scrollTo(0, 0);
          }}
        />
      )}
      {target && plan}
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
      aria-label={
        hero ? t("{label}: {name}. Remove", { label, name: hero.name }) : t("{label}: empty. Choose", { label })
      }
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
  blocked,
  onPick,
}: {
  heroes: HeroRow[];
  label: string;
  /** These have a mark, also while the player picks the own hero. */
  chosen: number[];
  blocked: number[];
  onPick(id: number): void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const found = heroes.filter(({ name }) => name.toLowerCase().includes(wanted));
  return (
    <section className="picker">
      <header>
        <h2>{label}</h2>
        <label className="heroes-find seek">
          <Icon name="search" size={18} />
          <input
            id="planner-search"
            type="search"
            placeholder={t("Find a hero")}
            aria-label={t("Find a hero to pick")}
            value={search}
            onChange={({ target }) => setSearch(target.value)}
            onKeyDown={({ key }) => {
              const pick = found.find(({ id }) => !blocked.includes(id) && !chosen.includes(id));
              if (key !== "Enter" || !pick) return;
              onPick(pick.id);
              setSearch("");
            }}
          />
        </label>
      </header>
      {found.length === 0 && (
        <p className="dim" role="status">
          {heroes.length > 0 ? t('No hero called "{search}"', { search }) : t("Loading the heroes")}
        </p>
      )}
      <ul>
        {found.map((hero) => (
          <li key={hero.id}>
            <button
              type="button"
              title={hero.name}
              aria-label={hero.name}
              aria-pressed={chosen.includes(hero.id)}
              // Not "disabled": that would drop the keyboard focus from the hero just chosen.
              aria-disabled={blocked.includes(hero.id)}
              style={tint(hero.art.color)}
              onClick={() => !blocked.includes(hero.id) && onPick(hero.id)}
            >
              <Picture src={hero.image} />
            </button>
          </li>
        ))}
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
  const ranked = useMemo(() => rankHeroes(insights, enemies), [insights, enemies]);
  // Less than half of the last digit shows as 0.0, which is no gain.
  const best = ranked.filter(({ change }) => change >= 0.0005).slice(0, SHOWN);
  const items = useMemo(() => rankItems(insights, enemies).slice(0, SHOWN), [insights, enemies]);
  const scope = insights.scope ?? "";
  return (
    <div className="rankings">
      <section>
        <h2>{t("Best heroes against them")}</h2>
        <p className="dim">{t("Change of the usual win rate, in points. {scope}", { scope })}</p>
        {best.length === 0 ? (
          <p>{ranked.length === 0 ? t("No data for this team yet.") : t("Nothing special against this team.")}</p>
        ) : (
          <ol className="ranking">
            {best.map(({ heroId, change, matches }) => {
              const hero = heroes.find(({ id }) => id === heroId);
              return (
                hero && (
                  <li key={heroId}>
                    <button type="button" aria-pressed={heroId === me} onClick={() => onPick(heroId)}>
                      <Face hero={hero} size={40} />
                      <span className="meter">
                        <i style={{ width: `${Math.min(1, change / FULL_BAR) * 100}%` }} />
                      </span>
                      <b className="good">{points(change)}</b>
                      <span className="ranking-of">{plural(matches, "1 match", "{n} matches")}</span>
                    </button>
                  </li>
                )
              );
            })}
          </ol>
        )}
      </section>
      <section>
        <h2>{t("What everybody buys against them")}</h2>
        <p className="dim">
          {t("Compared with usual, across all heroes.")} {scope}
        </p>
        {items.length === 0 ? (
          <p>{t("Nothing special against this team.")}</p>
        ) : (
          <ol className="ranking wanted">
            {items.map(({ row, score, matches }) => (
              <li key={row.item.id}>
                <Wanted item={row.item} ratio={Math.exp(score)} matches={matches} />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

/** A button only for the keyboard: it shows what the item does. */
function Wanted({ item, ratio, matches }: { item: ItemView; ratio: number; matches: number }) {
  const { on, tip } = useItemTip(item);
  return (
    <button type="button" className={item.slot} {...on}>
      <span className="face">
        <span className="face-frame">
          <Picture src={item.image} />
        </span>
        <span className="face-name">
          {item.name}
          <small>{count(item.price)}</small>
        </span>
      </span>
      <b>{times(ratio)}</b>
      <span className="dim">{t("as often")}</span>
      <span className="ranking-of">{plural(matches, "1 match", "{n} matches")}</span>
      {tip}
    </button>
  );
}

function Plan({ hero, enemies }: { hero: HeroRow; enemies: number[] }) {
  const result = useLoaded(() => bridge.plan({ heroId: hero.id, enemies }), useAppState().data.key);
  const { run, busy, result: answer } = useAction();
  const [build, styles] = useStyles(result && "build" in result ? result.build : null);
  return (
    <section className="plan">
      <header className="plan-head">
        <h2>{t("{hero} against this team", { hero: hero.name })}</h2>
        <Answer result={answer} />
        <Button
          kind="main"
          icon="copy"
          busy={busy}
          disabled={!build}
          onClick={() => void run({ type: "copy-plan", ...(build && { style: build.style.key }) })}
        >
          {t("Copy to game")}
        </Button>
      </header>
      {build ? (
        <Build build={build} styles={styles} />
      ) : result === undefined ? (
        <p className="dim plan-wait" role="status">
          {t("Making the build.")}
        </p>
      ) : (
        <Empty title={t("No build for this plan")}>
          <p className="dim">{result && "error" in result ? result.error : t("Try again in a minute.")}</p>
        </Empty>
      )}
    </section>
  );
}
