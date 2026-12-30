import { type ReactNode, useState } from "react";
import type { HeroRow, MatchView } from "../../core/contract.ts";
import type { BuildView, HeroPage } from "../../core/view.ts";
import { bridge, useAction, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { AbilityOrder, Answer, BuildPath, Button, Empty, Picture, Source, tint } from "../design/ui.tsx";
import { count, percent, picture, points } from "../format.ts";
import { ALT_STAR, MAIN_STAR } from "../../core/style.ts";
import { plural, t } from "../../core/text.ts";
import { Broker } from "./Broker.tsx";
import { Ways } from "./Hero.tsx";
import { Summary, useProfile } from "./Person.tsx";
import "./match.css";

export function Match() {
  const { match, heroes, gameOpen, mod, data, paused } = useAppState();
  const { run, busy, result } = useAction();
  const profile = useProfile();
  if (match) return <Live match={match} />;
  const last = heroes.toSorted((a, b) => (b.lastMatchAt ?? 0) - (a.lastMatchAt ?? 0))[0];
  const best = heroes
    .filter(({ numbers }) => numbers)
    .toSorted((a, b) => (b.numbers?.winRate ?? 0) - (a.numbers?.winRate ?? 0) || a.id - b.id)
    .slice(0, 6);
  const problems: [string, string][] = [];
  if (paused) problems.push([t("Paused."), "settings-match"]);
  if (!heroes.some(({ base }) => base === "installed")) problems.push([t("Builds not installed yet"), "settings-care"]);
  if (mod === "missing") problems.push([t("No mod: paste match builds by hand"), "settings-game"]);
  return (
    <div className="waiting">
      <Picture src={last?.art.background ?? null} className="waiting-scene" />
      <div className="page">
        <Empty title={gameOpen ? t("Waiting for a match") : t("Open Deadlock")}>
          <p>
            {paused
              ? t("Stops match builds and automatic changes to the game.")
              : !gameOpen
                ? t("Installs today's builds, then starts the game.")
                : mod === "missing"
                  ? t("Your build shows up here when a match starts. Copy it to the game from this screen.")
                  : t("Your build shows up here and in the shop when a match starts.")}
          </p>
          <p className="waiting-links">
            {!gameOpen && (
              <Button kind="main" icon="play" busy={busy} onClick={() => void run({ type: "play" })}>
                {busy ? t("Opening") : t("Play")}
              </Button>
            )}
            <a className={`button ${gameOpen ? "main" : ""}`} href="#planner">
              {t("Plan against a team")}
            </a>
            <a className="button" href="#heroes">
              {t("See the builds")}
            </a>
          </p>
          <Answer result={result} />
        </Empty>
        {problems.length > 0 && (
          <ul className="checks" aria-label={t("Needs attention")}>
            {problems.map(([text, to]) => (
              <li key={text}>
                <a href={`#${to}`}>
                  <Icon name="settings" size={18} />
                  {text}
                </a>
              </li>
            ))}
          </ul>
        )}
        {profile && <Summary profile={profile} place="link" />}
        {best.length > 0 && (
          <section className="waiting-heroes">
            <div>
              <header>
                <h3>{t("Strongest heroes now")}</h3>
                <Source scope={data.scope} />
              </header>
              <ol className="strongest strips">
                {best.map((hero) => (
                  <li key={hero.id} style={tint(hero.art.color)}>
                    <a href={`#hero-${hero.id}`}>
                      <Picture src={hero.art.card ?? hero.image} />
                      <span>
                        <strong>{hero.name}</strong>
                        {percent(hero.numbers?.winRate ?? 0)}
                      </span>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Live({ match }: { match: MatchView }) {
  const { heroes, data, status, paused, mod } = useAppState();
  const { run, busy, result } = useAction();
  const { hero, build } = match;
  const page = useLoaded(() => (hero ? bridge.hero(hero.id) : Promise.resolve(null)), `${hero?.id} ${data.key}`, {
    name: "hero",
    about: String(hero?.id),
  });
  const row = heroes.find(({ id }) => id === hero?.id);
  const isLeftToDo = match.delivery === "failed" || (match.delivery === "none" && mod === "missing");
  return (
    <article>
      <header className="versus">
        <Picture src={row?.art.background ?? null} className="versus-scene" />
        <h1 className="versus-me">
          <Picture src={row?.art.card ?? null} />
          {row?.art.logo ? <img src={picture(row.art.logo)} alt={row.name} /> : (hero?.name ?? t("Your hero"))}
        </h1>
        <Enemies match={match} page={page} />
      </header>
      <div className="versus-bar">
        <p className={match.delivery === "imported" ? "ready" : undefined} role="status">
          {result ? <Answer result={result} /> : status}
        </p>
        <Button disabled={!build} busy={busy} onClick={() => void run({ type: "rebuild" })}>
          {t("Calculate again")}
        </Button>
        {/* In the color of the hero only when the build does not get to the game by itself. */}
        <Button
          kind={isLeftToDo ? "main" : "plain"}
          icon="copy"
          disabled={!build}
          busy={busy}
          onClick={() => void run({ type: "copy" })}
        >
          {t("Copy to game")}
        </Button>
      </div>
      <div className="page">
        {row && row.styles.length > 1 && <Chooser row={row} isIn={match.delivery === "imported"} />}
        {match.partial && (
          <p className="dim">
            {t("This build answers {answered} of the 6 enemies. The others did not show up in time.", {
              answered: match.enemies.length,
            })}
          </p>
        )}
        {build ? <Build build={build} styles={null} /> : paused ? <p className="dim">{t("Paused.")}</p> : <Reading />}
        {hero && <Broker key={hero.id} heroId={hero.id} name={hero.name} />}
      </div>
    </article>
  );
}

/** Which way to play gets the match build. Another one takes the place of the last, also in the middle of a match. */
function Chooser({ row, isIn }: { row: HeroRow; isIn: boolean }) {
  const { run, result } = useAction();
  return (
    <section className="chooser">
      <h2>{t("Your match build")}</h2>
      <div className="styles">
        <Ways
          styles={row.styles}
          marks={row.styles.map(({ mark }) => mark)}
          index={row.styles.findIndex(({ chosen }) => chosen)}
          onPick={(at) => {
            const style = row.styles[at];
            if (style && !style.chosen) void run({ type: "style", heroId: row.id, style: style.key });
          }}
          label={t("Your match build")}
        />
        {/* It says what is left to do, so it goes away once the build is in. */}
        <Answer result={result?.ok && isIn ? null : result} />
      </div>
    </section>
  );
}

function Enemies({ match, page }: { match: MatchView; page: HeroPage | null | undefined }) {
  const { heroes } = useAppState();
  return (
    <ol className="versus-enemies strips" aria-label={t("Enemy team")}>
      {Array.from({ length: 6 }, (_, index) => {
        const enemy = match.enemies[index];
        if (!enemy) return <li key={index} className="unknown" aria-label={t("Not read yet")} />;
        const row = heroes.find(({ id }) => id === enemy.id);
        const against = page?.against.find((entry) => entry.hero.id === enemy.id);
        return (
          <li key={enemy.id} style={{ background: row?.art.color ?? undefined }}>
            <a href={`#hero-${enemy.id}`}>
              <Picture src={row?.art.card ?? enemy.image} />
              <span>
                {match.laneEnemies.includes(enemy.id) && <em className="mark-tag">{t("Your lane")}</em>}
                <strong>{enemy.name}</strong>
                {against ? (
                  <span
                    title={[
                      t("Win rate, and points above or below usual"),
                      plural(against.matches, "1 match", "{n} matches"),
                      page?.scope,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  >
                    {percent(against.winRate)}{" "}
                    <b className={against.change < 0 ? "bad" : "good"}>{points(against.change)}</b>
                  </span>
                ) : (
                  <span>{page === undefined ? "\u00a0" : t("No data")}</span>
                )}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/** The shape of the page to come, while the enemies are being read: four changes, and a row of items. */
const Reading = () => (
  <div className="reading" role="status" aria-label={t("The build is not ready yet")}>
    {[4, 8].map((places) => (
      <div key={places}>
        {Array.from({ length: places }, (_, index) => (
          <i key={index} style={{ animationDelay: `${index * 70}ms` }} />
        ))}
      </div>
    ))}
  </div>
);

/** The builds of a plan, or of a match up to 2.2.2: the one to show, and the buttons that change it. */
export function useStyles(build: BuildView | null): [BuildView | null, ReactNode] {
  const [wanted, setWanted] = useState<string | null>(null);
  if (!build?.others) return [build, null];
  const all = [build, ...build.others];
  const keyOf = (entry: BuildView): string => entry.slot ?? entry.style.key;
  const shown = all.find((entry) => keyOf(entry) === wanted) ?? build;
  const buttons = (
    <div className="pair" role="group" aria-label={t("Ways to play this match")}>
      {all.map((entry) => {
        const key = keyOf(entry);
        const title = entry.focus ? `${entry.focus} · ${t(entry.style.name)}` : t(entry.style.name);
        return (
          <button key={key} type="button" aria-pressed={entry === shown} onClick={() => setWanted(key)}>
            <strong>{`${entry.isMain !== false ? MAIN_STAR : ALT_STAR} ${title}`}</strong>
            <span>{plural(entry.swaps.length, "1 change", "{n} changes")}</span>
          </button>
        );
      })}
    </div>
  );
  return [shown, buttons];
}

/** A build of a match: what changed because of the enemies first, and then all of it. */
export function Build({ build, styles }: { build: BuildView; styles: ReactNode }) {
  const changes = build.swaps;
  return (
    <>
      <section>
        <header className="build-head">
          <h2>{t("Changed for this team")}</h2>
          {styles}
        </header>
        {changes.length === 0 ? (
          <p className="dim">
            {t("No changes. Players of {hero} buy nothing clearly more often against this team.", {
              hero: build.hero.name,
            })}
          </p>
        ) : (
          <ul className="changes">
            {changes.map((change) => (
              <li key={change.in.id} className={change.in.slot}>
                <span className="changes-art">
                  {change.out && !change.later && <Picture src={change.out.image} className="changes-out" />}
                  <Picture src={change.in.image} className="changes-in" />
                </span>
                <div>
                  <h3>
                    {change.in.name} <span>{count(change.in.price)}</span>
                  </h3>
                  <p className="changes-kind">
                    <em className="mark-tag">{change.title}</em>
                    {change.out &&
                      (change.later
                        ? t("Before {name}", { name: change.out.name })
                        : t("Instead of {name}", { name: change.out.name }))}
                  </p>
                  <p>{change.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <BuildPath build={build} />
      <section>
        <h2>{t("Ability points")}</h2>
        <div className="scroll">
          <AbilityOrder abilities={build.abilities} />
        </div>
      </section>
      <footer className="dim">
        <p>{build.source}</p>
        <p>{build.sample}</p>
        {build.scope && <p>{build.scope}</p>}
        {build.missing.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </footer>
    </>
  );
}
