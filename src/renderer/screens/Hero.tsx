import { type CSSProperties, useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { Mark } from "../../core/rising.ts";
import type { Rise } from "../../core/types.ts";
import { decimal, number, plural, t } from "../../core/text.ts";
import type { BuildView, CommunityView, HeroPage, ItemView } from "../../core/view.ts";
import { bridge, morph, useAction, useAppState, useLoaded } from "../bridge.ts";
import { AbilityOrder, Answer, BuildPath, Button, Empty, Face, ItemCard, Picture } from "../design/ui.tsx";
import { Icon } from "../design/icons.tsx";
import { Drawing, Flame } from "../design/Marks.tsx";
import { compact, count, MEASURES, percent, picture, points } from "../format.ts";
import { Broker } from "./Broker.tsx";
import "../design/marks.css";
import "./hero.css";

export function Hero({ heroId }: { heroId: number }) {
  const { heroes, data } = useAppState();
  const row = heroes.find(({ id }) => id === heroId);
  const page = useLoaded(() => bridge.hero(heroId), `${heroId} ${data.key}`, { name: "hero" });
  const [picked, setPicked] = useState<number | null>(null);
  if (!row)
    return (
      <div className="page">
        <Empty title={t("This hero is not in the game now")}>
          <a href="#heroes">{t("See all heroes")}</a>
        </Empty>
      </div>
    );
  const chosen = Math.max(
    0,
    row.styles.findIndex((style) => style.chosen),
  );
  const index = Math.min(picked ?? chosen, Math.max(0, row.styles.length - 1));
  const build = page?.bases[index];
  const top = page?.community.filter(({ rise }) => rise) ?? [];
  const common = page?.community.filter(({ rise }) => !rise) ?? [];
  const nth = (value: (hero: HeroRow) => number): number =>
    heroes.filter((hero) => value(hero) > value(row)).length + 1;
  return (
    <article className="hero">
      <Banner
        row={row}
        scope={page?.scope ?? null}
        places={{
          wins: nth(({ numbers }) => numbers?.winRate ?? 0),
          pick: nth(({ numbers }) => numbers?.pick ?? 0),
          of: heroes.filter(({ numbers }) => numbers).length,
        }}
      />
      <div className="page">
        {top.length > 0 && (
          <button
            type="button"
            className="hot-text to-top"
            onClick={() => document.getElementById("top-builds")?.scrollIntoView()}
          >
            <Flame size={24} />
            {t("Top builds right now")}
            <Icon name="down" size={16} />
          </button>
        )}
        {row.styles.length > 0 && (
          <Styles row={row} marks={page?.marks ?? []} index={index} onPick={(next) => morph(() => setPicked(next))} />
        )}
        {build ? (
          <Base build={build} />
        ) : (
          <Empty title={page === undefined ? t("Opening the build") : t("No build for this hero yet")}>
            <p className="dim">
              {page === undefined ? "" : (row.reason ?? t("Check back after the next daily update."))}
            </p>
          </Empty>
        )}
        {page && (
          <>
            <Community
              builds={top}
              title={t("Top builds right now")}
              text={t("The builds that grew most in the last days. Copy one to try it as its author made it.")}
            />
            <div className="hero-numbers">
              <Measures page={page} />
              <Matchups page={page} />
            </div>
            <Broker key={heroId} heroId={heroId} name={row.name} />
            <Community
              builds={common}
              title={t("Community builds for {name}", { name: row.name })}
              text={t("Most played, {scope}", { scope: common[0]?.result.scope ?? "" })}
            />
          </>
        )}
      </div>
    </article>
  );
}

function Banner({
  row,
  scope,
  places,
}: {
  row: HeroRow;
  scope: string | null;
  places: { wins: number; pick: number; of: number };
}) {
  const { art, numbers } = row;
  return (
    <header className="banner">
      {art.background && <Picture src={art.background} className="banner-scene" />}
      <div className="banner-card" style={{ viewTransitionName: `cast-${row.id}` }}>
        <Picture src={art.card} />
      </div>
      <div className="banner-text">
        <h1>{art.logo ? <img src={picture(art.logo)} alt={row.name} /> : row.name}</h1>
        {numbers && (
          <dl>
            <div>
              <dt>{t("Win rate")}</dt>
              <dd>{percent(numbers.winRate)}</dd>
              <dd className="place">{t("Rank {rank} of {of}", { rank: places.wins, of: places.of })}</dd>
            </div>
            <div>
              <dt>{t("Picked in")}</dt>
              <dd>{percent(numbers.pick, 0)}</dd>
              <dd className="place">{t("Rank {rank} of {of}", { rank: places.pick, of: places.of })}</dd>
            </div>
            <div>
              <dt>{t("Matches")}</dt>
              <dd>{compact(numbers.matches)}</dd>
            </div>
          </dl>
        )}
        {scope && <p>{scope}</p>}
      </div>
    </header>
  );
}

function Styles({
  row,
  marks,
  index,
  onPick,
}: {
  row: HeroRow;
  marks: HeroPage["marks"];
  index: number;
  onPick(index: number): void;
}) {
  const { run, busy, result } = useAction();
  const style = row.styles[index];
  if (!style) return null;
  const heroId = row.id;
  const lookOf = (at: number): string => (marks[at] ? `stands-out mark-${marks[at].kind}` : "");
  const words = ({ name, winRate, matches }: HeroRow["styles"][number], at = 0) => (
    <>
      {marks[at] ? <Sign mark={marks[at]} name={t(name)} /> : <strong>{t(name)}</strong>}
      <span>{plural(matches, "{rate} in 1 match", "{rate} in {n} matches", { rate: percent(winRate) })}</span>
    </>
  );
  return (
    <div className="styles">
      {row.styles.length > 1 ? (
        <div role="tablist" aria-label={t("Ways to play")}>
          {row.styles.map((entry, at) => (
            <button
              key={entry.key}
              type="button"
              role="tab"
              className={lookOf(at)}
              aria-selected={at === index}
              onClick={() => onPick(at)}
            >
              {words(entry, at)}
            </button>
          ))}
        </div>
      ) : (
        <div className={`only ${lookOf(0)}`}>{words(style)}</div>
      )}
      <div className="styles-actions">
        {row.styles.length > 1 &&
          (style.chosen ? (
            <p>{t("Used in your matches")}</p>
          ) : (
            <Button busy={busy} onClick={() => void run({ type: "style", heroId, style: style.key })}>
              {t("Use in my matches")}
            </Button>
          ))}
        <Button
          kind="main"
          icon="copy"
          busy={busy}
          onClick={() => void run({ type: "copy-base", heroId, style: style.key })}
        >
          {t("Copy to game")}
        </Button>
        <Answer result={result} />
      </div>
    </div>
  );
}

function Base({ build }: { build: BuildView }) {
  return (
    <>
      <BuildPath build={build} travel />
      <section className="hero-order">
        <div>
          <h2>{t("Ability points")}</h2>
          <div className="scroll">
            <AbilityOrder abilities={build.abilities} />
          </div>
        </div>
        <div className="hero-source">
          <h3>{t("Where it comes from")}</h3>
          <p>{build.source}</p>
          <p>{build.sample}</p>
          {build.missing.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
      </section>
    </>
  );
}

/** Each bar starts at the average of all heroes, so its side says "more" or "less". */
function Measures({ page }: { page: HeroPage }) {
  if (page.measures.length === 0) return null;
  const parts = page.measures.map((entry) => ({
    ...entry,
    change: entry.average ? entry.value / entry.average - 1 : 0,
  }));
  const widest = Math.max(0.1, ...parts.map(({ change }) => Math.abs(change)));
  return (
    <section>
      <h2>{t("In an average match")}</h2>
      <p className="dim">{t("Against the average of all heroes")}</p>
      <ul className="measures">
        {parts.map(({ key, value, change }) => (
          <li key={key}>
            <span>{MEASURES[key]}</span>
            <strong>{value < 100 ? decimal(value) : count(value)}</strong>
            <span className="scale">
              <i className={change < 0 ? "less" : "more"} style={{ width: `${(Math.abs(change) / widest) * 50}%` }} />
            </span>
            <span>{number(change, { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 0 })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Matchups({ page: { against } }: { page: HeroPage }) {
  const [all, setAll] = useState(false);
  if (against.length === 0) return null;
  const half = Math.min(6, Math.floor(against.length / 2));
  const widest = Math.max(0.01, ...against.map(({ change }) => Math.abs(change)));
  const list = (title: string, rows: HeroPage["against"]) => (
    <div>
      <h3>{title}</h3>
      <ol className="matchups">
        {rows.map(({ hero, winRate, change, matches }) => (
          <li key={hero.id} title={plural(matches, "1 match", "{n} matches")}>
            <Face hero={hero} size={34} />
            <span className="meter">
              <i className={change < 0 ? "less" : "more"} style={{ width: `${(Math.abs(change) / widest) * 100}%` }} />
            </span>
            <strong>{percent(winRate)}</strong>
            <span>{points(change)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
  return (
    <section>
      <h2>{t("Against other heroes")}</h2>
      <p className="dim">{t("Win rate, and points above or below usual")}</p>
      <div className="matchup-lists">
        {all ? (
          list(t("Best to worst"), against)
        ) : (
          <>
            {list(t("Wins more"), against.slice(0, half))}
            {list(t("Wins less"), against.slice(against.length - half).toReversed())}
          </>
        )}
      </div>
      <Button kind="quiet" onClick={() => setAll(!all)}>
        {all ? t("Show only the extremes") : t("Show all {total}", { total: against.length })}
      </Button>
    </section>
  );
}

function Community({ builds, title, text }: { builds: CommunityView[]; title: string; text: string }) {
  if (builds.length === 0) return null;
  const isHot = builds.some(({ rise }) => rise);
  return (
    <section id={isHot ? "top-builds" : undefined}>
      <h2 className={isHot ? "hot-title" : undefined}>
        {isHot && <Flame size={38} />}
        {title}
      </h2>
      <p className="dim">{text}</p>
      <ol className="community">
        {builds.map((build, index) => (
          <Shared key={build.id} build={build} index={index} />
        ))}
      </ol>
    </section>
  );
}

const PREVIEW = 6;
/** The dearest items of the path, in the order of the author: what tells one build from another at a glance. */
function preview({ groups }: CommunityView): ItemView[] {
  const path = groups.filter(({ optional }) => !optional).flatMap(({ items }) => items);
  const all = [...new Map(path.map((item) => [item.id, item])).values()];
  const top = new Set(all.toSorted((a, b) => b.tier - a.tier || a.id - b.id).slice(0, PREVIEW));
  return all.filter((item) => top.has(item));
}

/** How much more it is played than before. */
const share = ({ now, before, days }: Rise): string =>
  t("{now} of matches in {days} days, {before} before", { now: percent(now), before: percent(before), days });

/** The name of a build that stands out, with the reason next to it and the drawing behind it. */
function Sign({ mark, name }: { mark: Mark; name: string }) {
  const [reason, hint] =
    mark.kind === "meta"
      ? [t("Top meta"), t("Number {place} in win rate among the builds of all heroes", mark)]
      : [mark.kind === "new" ? t("New build") : t("On fire"), share(mark.rise)];
  return (
    <>
      <Drawing of={mark.kind} />
      {mark.kind === "meta" && <i aria-hidden>{mark.place}</i>}
      <div className="mark-name" title={hint}>
        <strong>{name}</strong>
        <em className="mark-tag" aria-label={`${reason}. ${hint}`}>
          {reason}
        </em>
      </div>
    </>
  );
}

function Shared({ build, index }: { build: CommunityView; index: number }) {
  const { run, busy, result } = useAction();
  const { id, name, author, result: played, rise, groups } = build;
  const [isOpen, setOpen] = useState(false);
  return (
    <li className={rise ? "shared top-build" : "shared"} style={{ "--deal": index } as CSSProperties}>
      <details name="community" onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
        <summary>
          {rise && (
            <span className={index === 0 ? "rise-place first" : "rise-place"}>
              {t("Top")} <strong>{index + 1}</strong>
            </span>
          )}
          <Picture src={author?.image ?? null} className="shared-author" />
          <span className="shared-name">
            <strong>{name}</strong>
            <span>{author ? t("by {name}", { name: author.name }) : t("Published in the game")}</span>
            {rise && <span className="rise-line">{share(rise)}</span>}
          </span>
          <span className="shared-items">
            {preview(build).map((item) => (
              <span key={item.id} className={item.slot} title={item.name}>
                <Picture src={item.image} />
              </span>
            ))}
          </span>
          <span className="shared-numbers">
            <span title={plural(played.matches, "1 match", "{n} matches")}>
              <strong>{compact(played.matches)}</strong> {plural(played.matches, "match", "matches")}
            </span>
            <span>
              <strong>{percent(played.winRate)}</strong> {t("won")}
            </span>
          </span>
          <Icon name="down" />
        </summary>
        <div className="shared-groups">
          {(isOpen ? groups : []).map((group, at) => (
            <section key={at}>
              <h3>{group.name}</h3>
              <ul className="items small">
                {group.items.map((item, place) => (
                  <li key={place}>
                    <ItemCard item={item} index={place} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </details>
      <Button
        icon={result?.ok ? "check" : "copy"}
        busy={busy}
        onClick={() => void run({ type: "copy-community", buildId: id })}
      >
        {result?.ok ? t("Copied") : t("Copy")}
      </Button>
      <Answer result={result} />
    </li>
  );
}
