import { type CSSProperties, useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import type { BuildView, CommunityView, HeroPage, ItemView } from "../../core/view.ts";
import { bridge, morph, useAction, useAppState, useLoaded } from "../bridge.ts";
import { AbilityOrder, Answer, Bars, BuildPath, Button, Empty, Face, ItemCard, Picture } from "../design/ui.tsx";
import { Icon } from "../design/icons.tsx";
import { compact, count, MEASURES, percent, picture, points } from "../format.ts";
import "./hero.css";

export function Hero({ heroId }: { heroId: number }) {
  const { heroes, data } = useAppState();
  const row = heroes.find(({ id }) => id === heroId);
  const page = useLoaded(() => bridge.hero(heroId), `${heroId} ${data.key}`, { name: "hero" });
  const [picked, setPicked] = useState<number | null>(null);
  if (!row)
    return (
      <div className="page">
        <Empty title="This hero is not in the game now">
          <a href="#heroes">See all heroes</a>
        </Empty>
      </div>
    );
  const chosen = Math.max(
    0,
    row.styles.findIndex((style) => style.chosen),
  );
  const index = Math.min(picked ?? chosen, Math.max(0, row.styles.length - 1));
  const build = page?.bases[index];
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
        {row.styles.length > 0 && <Styles row={row} index={index} onPick={(next) => morph(() => setPicked(next))} />}
        {build ? (
          <Base build={build} />
        ) : (
          <Empty title={page === undefined ? "Opening the build" : "No build for this hero yet"}>
            <p className="dim">{page === undefined ? "" : (row.reason ?? "Check back after the next daily update.")}</p>
          </Empty>
        )}
        {page && (
          <>
            <div className="hero-numbers">
              <Measures page={page} />
              <Matchups page={page} />
            </div>
            <Community builds={page.community} name={row.name} />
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
  const share = (place: number): number => 1 - (place - 1) / Math.max(1, places.of);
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
              <dt>Win rate</dt>
              <dd>{percent(numbers.winRate)}</dd>
              <Bars at={share(places.wins)} />
              <dd className="place">
                {places.wins} of {places.of} heroes
              </dd>
            </div>
            <div>
              <dt>Picked in</dt>
              <dd>{percent(numbers.pick, 0)}</dd>
              <Bars at={share(places.pick)} />
              <dd className="place">
                {places.pick} of {places.of} heroes
              </dd>
            </div>
            <div>
              <dt>Matches</dt>
              <dd>{compact(numbers.matches)}</dd>
            </div>
          </dl>
        )}
        {scope && <p>{scope}</p>}
      </div>
    </header>
  );
}

function Styles({ row, index, onPick }: { row: HeroRow; index: number; onPick(index: number): void }) {
  const { run, busy, result } = useAction();
  const style = row.styles[index];
  if (!style) return null;
  const heroId = row.id;
  return (
    <div className="styles">
      <div role="tablist" aria-label="Ways to play">
        {row.styles.map((entry, at) => (
          <button key={entry.key} type="button" role="tab" aria-selected={at === index} onClick={() => onPick(at)}>
            <strong>{entry.name}</strong>
            <span>
              {percent(entry.winRate)} in {count(entry.matches)} matches
            </span>
          </button>
        ))}
      </div>
      <div className="styles-actions">
        {row.styles.length > 1 &&
          (style.chosen ? (
            <p>Used in your matches</p>
          ) : (
            <Button busy={busy} onClick={() => void run({ type: "style", heroId, style: style.key })}>
              Use in my matches
            </Button>
          ))}
        <Button
          kind="main"
          icon="copy"
          busy={busy}
          onClick={() => void run({ type: "copy-base", heroId, style: style.key })}
        >
          Copy to game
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
          <h2>Ability points</h2>
          <div className="scroll">
            <AbilityOrder abilities={build.abilities} />
          </div>
        </div>
        <div className="hero-source">
          <h3>Where it comes from</h3>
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
      <h2>In an average match</h2>
      <p className="dim">Against the average of all heroes</p>
      <ul className="measures">
        {parts.map(({ key, value, change }) => (
          <li key={key}>
            <span>{MEASURES[key]}</span>
            <strong>{value < 100 ? value.toFixed(1) : count(value)}</strong>
            <span className="scale">
              <i className={change < 0 ? "less" : "more"} style={{ width: `${(Math.abs(change) / widest) * 50}%` }} />
            </span>
            <span>
              {change > 0 ? "+" : ""}
              {(change * 100).toFixed(0)}%
            </span>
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
          <li key={hero.id} title={`${count(matches)} matches`}>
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
      <h2>Against other heroes</h2>
      <p className="dim">Win rate, and points above or below usual</p>
      <div className="matchup-lists">
        {all ? (
          list("Best to worst", against)
        ) : (
          <>
            {list("Wins more", against.slice(0, half))}
            {list("Wins less", against.slice(-half).toReversed())}
          </>
        )}
      </div>
      <Button kind="quiet" onClick={() => setAll(!all)}>
        {all ? "Show only the extremes" : `Show all ${against.length}`}
      </Button>
    </section>
  );
}

function Community({ builds, name }: { builds: CommunityView[]; name: string }) {
  if (builds.length === 0) return null;
  return (
    <section>
      <h2>Community builds for {name}</h2>
      <p className="dim">Most favorited this week</p>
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

function Shared({ build, index }: { build: CommunityView; index: number }) {
  const { run, busy, result } = useAction();
  const { id, name, author, favorites, groups } = build;
  const [isOpen, setOpen] = useState(false);
  return (
    <li className="shared" style={{ "--deal": index } as CSSProperties}>
      <details name="community" onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
        <summary>
          <Picture src={author?.image ?? null} className="shared-author" />
          <span className="shared-name">
            <strong>{name}</strong>
            <span>{author ? `by ${author.name}` : "Published in the game"}</span>
          </span>
          <span className="shared-items">
            {preview(build).map((item) => (
              <span key={item.id} className={item.slot} title={item.name}>
                <Picture src={item.image} />
              </span>
            ))}
          </span>
          <span className="shared-numbers">
            {build.result && (
              <span title={build.result.scope}>
                <strong>{percent(build.result.winRate)}</strong> wins in {compact(build.result.matches)}
              </span>
            )}
            {favorites !== null && (
              <span title={`${count(favorites)} favorites this week`}>
                <strong>{compact(favorites)}</strong> favorites
              </span>
            )}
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
        {result?.ok ? "Copied" : "Copy"}
      </Button>
      <Answer result={result} />
    </li>
  );
}
