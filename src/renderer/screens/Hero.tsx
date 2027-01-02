import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { Mark } from "../../core/rising.ts";
import { ALT_STAR, MAIN_STAR } from "../../core/style.ts";
import { decimal, number, plural, t } from "../../core/text.ts";
import type { BuildView, CommunityView, HeroPage, ItemView } from "../../core/view.ts";
import { bridge, morph, useAction, useAppState, useLoaded } from "../bridge.ts";
import { AbilityOrder, Answer, BuildPath, Button, Empty, Face, ItemCard, Picture, Source } from "../design/ui.tsx";
import { Icon } from "../design/icons.tsx";
import { Drawing, Flame, NAMES, share, why } from "../design/Marks.tsx";
import { compact, count, day, MEASURES, percent, picture, points } from "../format.ts";
import { Brawl } from "./Brawl.tsx";
import { Broker } from "./Broker.tsx";
import { Changes } from "./Changes.tsx";
import { ModeTabs, useCast, useMode } from "./Modes.tsx";
import "./hero.css";

export function Hero({ heroId }: { heroId: number }) {
  const { heroes, data } = useAppState();
  const row = heroes.find(({ id }) => id === heroId);
  const page = useLoaded(() => bridge.hero(heroId), `${heroId} ${data.key}`, {
    name: "hero",
    about: String(heroId),
  });
  const [picked, setPicked] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const { isBrawl, ...tabs } = useMode();
  const cast = useCast(isBrawl);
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
  const shown = cast.heroes.find(({ id }) => id === heroId) ?? row;
  const nth = (value: (hero: HeroRow) => number): number =>
    cast.heroes.filter((hero) => value(hero) > value(shown)).length + 1;
  return (
    <article className="hero">
      <Banner
        row={shown}
        scope={cast.scope}
        isBrawl={isBrawl}
        isLoading={isBrawl && cast.view === undefined}
        hasTop={!isBrawl && top.length > 0}
        changedAt={isBrawl ? undefined : page?.changes[0]?.at}
        places={{
          wins: nth(({ numbers }) => numbers?.winRate ?? 0),
          pick: nth(({ numbers }) => numbers?.pick ?? 0),
          of: cast.heroes.filter(({ numbers }) => numbers).length,
        }}
      />
      <ModeTabs {...tabs} label={row.name} />
      {isBrawl ? (
        <div className="page">
          <Brawl heroId={heroId} />
        </div>
      ) : (
        <div className="page">
          {row.styles.length > 0 && (
            <Styles
              row={row}
              marks={page?.marks ?? row.styles.map(({ mark }) => mark)}
              index={index}
              canCompare={row.styles.length > 1 && (page?.bases.length ?? 0) > 1}
              comparing={comparing}
              onCompare={() => morph(() => setComparing((on) => !on))}
              onPick={(next) => morph(() => setPicked(next))}
            />
          )}
          {comparing && page && page.bases.length > 1 ? (
            <CompareBuilds styles={row.styles} bases={page.bases} leftIndex={index} />
          ) : build ? (
            <Base build={build} />
          ) : page === undefined ? (
            <Shape />
          ) : (
            <Empty
              title={page || data.at === null ? t("No build for this hero yet") : t("It did not work. Try again.")}
            >
              <p className="dim">
                {row.reason ??
                  (data.at === null
                    ? t("The data of this hero has not arrived yet. The build shows up by itself.")
                    : t("Check back after the next daily update."))}
              </p>
            </Empty>
          )}
          {page && (
            <>
              <Changes changes={page.changes} hero={row.image} />
              <Community builds={top} title={t("Top builds right now")} text={top[0]?.result.scope ?? ""} />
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
      )}
    </article>
  );
}

function Banner({
  row,
  scope,
  isBrawl,
  isLoading,
  hasTop,
  changedAt,
  places,
}: {
  row: HeroRow;
  scope: string | null;
  isBrawl: boolean;
  /** The numbers keep their place until they arrive. */
  isLoading: boolean;
  hasTop: boolean;
  /** Day of the last patch that changed the hero, in seconds. */
  changedAt: number | undefined;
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
        {(numbers || isLoading) && (
          <dl className={numbers ? undefined : "waits"}>
            <div>
              <dt>{t("Win rate")}</dt>
              <dd>{percent(numbers?.winRate ?? 0)}</dd>
              <dd className="place">{t("Rank {rank} of {of}", { rank: places.wins, of: places.of })}</dd>
            </div>
            <div>
              <dt>{t("Picked in")}</dt>
              <dd>{percent(numbers?.pick ?? 0, 0)}</dd>
              <dd className="place">{t("Rank {rank} of {of}", { rank: places.pick, of: places.of })}</dd>
            </div>
            <div>
              <dt>{t("Matches")}</dt>
              <dd>{compact(numbers?.matches ?? 0)}</dd>
            </div>
          </dl>
        )}
        <div className="banner-foot">
          <Source scope={scope} hasRank={!isBrawl} />
          {hasTop && (
            <button
              type="button"
              className="to-top"
              onClick={() => {
                document.getElementById("top-builds")?.scrollIntoView();
                document.querySelector<HTMLElement>("#top-builds summary")?.focus({ preventScroll: true });
              }}
            >
              <Flame size={24} />
              {t("Top builds right now")}
              <Icon name="down" size={16} />
            </button>
          )}
          {changedAt && (
            <button
              type="button"
              className="to-top to-changes"
              onClick={() => document.getElementById("changes")?.scrollIntoView()}
            >
              <Icon name="notes" size={22} />
              {t("Changed {day}", { day: day(changedAt * 1000) })}
              <Icon name="down" size={16} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

type Style = HeroRow["styles"][number];
const lookOf = (mark: Mark | null | undefined): string => (mark ? `stands-out mark-${mark.kind}` : "");
function wordsOf({ name, focus, winRate, matches }: Style, at: number, mark: Mark | null | undefined) {
  const title = focus ? `${focus} · ${t(name)}` : t(name);
  const label = `${at === 0 ? MAIN_STAR : ALT_STAR} ${title}`;
  return (
    <>
      {mark ? <Sign mark={mark} name={label} /> : <strong>{label}</strong>}
      <span>{plural(matches, "{rate} in 1 match", "{rate} in {n} matches", { rate: percent(winRate) })}</span>
    </>
  );
}

/** One button for each way to play a hero. */
export const Ways = ({
  styles,
  marks,
  index,
  onPick,
  label,
}: {
  styles: Style[];
  marks: HeroPage["marks"];
  index: number;
  onPick(index: number): void;
  label: string;
}) => (
  <div role="group" aria-label={label}>
    {styles.map((entry, at) => (
      <button
        key={entry.key}
        type="button"
        className={lookOf(marks[at])}
        aria-pressed={at === index}
        onClick={() => onPick(at)}
      >
        {wordsOf(entry, at, marks[at])}
      </button>
    ))}
  </div>
);

function Styles({
  row,
  marks,
  index,
  canCompare,
  comparing,
  onCompare,
  onPick,
}: {
  row: HeroRow;
  marks: HeroPage["marks"];
  index: number;
  canCompare: boolean;
  comparing: boolean;
  onCompare(): void;
  onPick(index: number): void;
}) {
  const { run, busy, result } = useAction();
  const band = useRef<HTMLDivElement>(null);
  // In the smallest window the answer is just under the edge.
  useEffect(() => {
    if (result) band.current?.scrollIntoView({ block: "nearest" });
  }, [result]);
  const style = row.styles[index];
  if (!style) return null;
  const heroId = row.id;
  return (
    <div className="styles" ref={band}>
      {row.styles.length > 1 ? (
        <Ways styles={row.styles} marks={marks} index={index} onPick={onPick} label={t("Ways to play")} />
      ) : (
        <div className={`only ${lookOf(marks[0])}`}>{wordsOf(style, 0, marks[0])}</div>
      )}
      <div className="styles-actions">
        {canCompare && (
          <Button icon="cards" onClick={onCompare}>
            {comparing ? t("Single build") : t("Compare")}
          </Button>
        )}
        {row.styles.length > 1 &&
          (style.chosen ? (
            <p>{t("Used in your matches")}</p>
          ) : (
            <Button
              busy={busy}
              onClick={() => {
                // This button goes away, so the keyboard waits on the style that it was about.
                band.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
                void run({ type: "style", heroId, style: style.key });
              }}
            >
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
      </div>
      <Answer result={result} />
    </div>
  );
}

/** Side-by-side comparison of two styles of the same hero, highlighting what differs in each phase. */
function CompareBuilds({ styles, bases, leftIndex }: { styles: Style[]; bases: BuildView[]; leftIndex: number }) {
  const [rightPick, setRightPick] = useState<number>(() => (leftIndex === 0 ? 1 : 0));
  const rightIndex = rightPick !== leftIndex && rightPick < bases.length ? rightPick : leftIndex === 0 ? 1 : 0;
  const left = bases[leftIndex];
  const right = bases[rightIndex];
  const leftStyle = styles[leftIndex];
  const rightStyle = styles[rightIndex];
  if (!left || !right || !leftStyle || !rightStyle) return null;

  const titleOf = (style: Style): string => (style.focus ? `${style.focus} · ${t(style.name)}` : t(style.name));
  const allIds = (b: BuildView): Set<number> => new Set(b.steps.flatMap(({ items }) => items.map(({ id }) => id)));
  const leftIds = allIds(left);
  const rightIds = allIds(right);
  const shared = new Set([...leftIds].filter((id) => rightIds.has(id)));
  const phases = left.steps.map(({ step, title }) => ({
    step,
    title,
    left: left.steps.find((s) => s.step === step)?.items ?? [],
    right: right.steps.find((s) => s.step === step)?.items ?? [],
  }));
  const diff = (leftStyle.winRate - rightStyle.winRate) * 100;

  return (
    <section className="compare" aria-label={t("Compare builds")}>
      <div className="compare-bar">
        <span className="dim">{t("Compare against")}:</span>
        <div className="compare-picks" role="group" aria-label={t("Second build")}>
          {styles.map((entry, idx) =>
            idx === leftIndex ? null : (
              <button key={entry.key} type="button" aria-pressed={idx === rightIndex} onClick={() => setRightPick(idx)}>
                {titleOf(entry)}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="compare-cols">
        {[
          { style: leftStyle, build: left, winLead: diff > 0.2, unique: leftIds.size - shared.size },
          { style: rightStyle, build: right, winLead: diff < -0.2, unique: rightIds.size - shared.size },
        ].map(({ style, build, winLead, unique }) => (
          <div key={style.key} className="compare-head">
            <h3>{titleOf(style)}</h3>
            <p className="compare-stats">
              <b className={winLead ? "best" : ""}>{percent(style.winRate)}</b>
              <span className="dim">
                {plural(style.matches, "1 match", "{n} matches")} ·{" "}
                {plural(unique, "1 unique item", "{n} unique items")}
              </span>
            </p>
            <p className="dim compare-sample">{build.sample}</p>
          </div>
        ))}
      </div>
      {phases.map((phase) =>
        phase.left.length === 0 && phase.right.length === 0 ? null : (
          <div key={phase.step} className="compare-phase">
            <h4>{phase.title}</h4>
            <div className="compare-cols">
              {[phase.left, phase.right].map((items, side) => (
                <ul key={side} className="compare-items">
                  {items.map((item) => (
                    <li key={item.id} className={shared.has(item.id) ? "shared" : "unique"}>
                      <ItemCard item={item} />
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        ),
      )}
    </section>
  );
}

/** Where the build will be, while it opens. */
const Shape = () => (
  <div className="path build-shape" role="status" style={{ "--columns": 8 } as CSSProperties}>
    <span className="hidden">{t("Opening the build")}</span>
    {[0, 1].map((phase) => (
      <div key={phase} className="phase">
        <i />
        <div className="items">
          {Array.from({ length: 8 }, (_, tile) => (
            <i key={tile} />
          ))}
        </div>
      </div>
    ))}
  </div>
);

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
            <span className={change < 0 ? "bad" : "good"}>{points(change)}</span>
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

/** The name of a build that stands out, with the reason next to it and the drawing behind it. */
const Sign = ({ mark, name }: { mark: Mark; name: string }) => (
  <>
    <Drawing of={mark.kind} />
    {mark.kind === "meta" && <i aria-hidden>{mark.place}</i>}
    <div className="mark-name" title={why(mark)}>
      <strong>{name}</strong>
      <em className="mark-tag">{NAMES[mark.kind]()}</em>
      <span className="hidden">{why(mark)}</span>
    </div>
  </>
);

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
              {/* "1.7K" takes the plural of a thousand. */}
              <strong>{compact(played.matches)}</strong> {plural(Math.min(played.matches, 1000), "match", "matches")}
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
