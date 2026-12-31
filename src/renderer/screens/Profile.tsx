import { useMemo, useState } from "react";
import { MIN_CROWD_MATCHES, PROFILE_PAGE } from "../../core/config.ts";
import type { HistoryRow } from "../../core/contract.ts";
import type { PlayedView, Profile as Data, Stats } from "../../core/profile.ts";
import type { Crowd, CrowdMetric } from "../../core/crowd.ts";
import { isIn, standingOf, statsOf } from "../../core/record.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Choice, Empty, HeroSelect, Picture, tint } from "../design/ui.tsx";
import { decimal, plural, t } from "../../core/text.ts";
import { count, percent } from "../format.ts";
import { length, Matches } from "./Matches.tsx";
import { Summary, useProfile } from "./Person.tsx";
import "./profile.css";

const MODES = { all: t("All matches"), ranked: t("Ranked"), unranked: t("Unranked"), brawl: t("Street Brawl") };
/** "All" is every match of the normal game: Street Brawl has other numbers, so it only shows in its own tab. */
const isMode = ({ ranked, brawl }: PlayedView, mode: string): boolean =>
  mode === "brawl" ? brawl : !brawl && (mode === "all" || ranked === (mode === "ranked"));
const HEROES_SHOWN = 6;

/** The shape of the page to come. */
const Loading = () => (
  <div className="page profile profile-loading" role="status" aria-busy="true" aria-label={t("Loading the players")}>
    <i />
    <i />
    <div className="record">
      {Array.from({ length: 6 }, (_, index) => (
        <i key={index} />
      ))}
    </div>
    <ol className="played">
      {Array.from({ length: PROFILE_PAGE }, (_, index) => (
        <li key={index} />
      ))}
    </ol>
  </div>
);

/** Everything about the player: who, the numbers, the heroes, and each match with the build that Hexed made for it. */
export function Profile() {
  const { match } = useAppState();
  const profile = useProfile();
  const builds = useLoaded(() => bridge.history(), `${match?.matchId} ${match?.delivery}`, {
    name: "history",
    about: "own",
  });
  if (profile === undefined || builds === undefined) return <Loading />;
  if ((profile?.list.length ?? 0) + (builds?.length ?? 0) === 0)
    return (
      <div className="page">
        <Empty title={profile ? t("No matches yet") : t("Your matches did not load")}>
          <p className="dim">
            {profile
              ? t("Matches with a Hexed build show up here.")
              : t("Check your connection and open this page again.")}
          </p>
        </Empty>
      </div>
    );
  return (
    <div className="page profile">
      <h1 className="hidden">{t("Your profile")}</h1>
      {profile ? (
        <>
          <Summary profile={profile} />
          <Record profile={profile} builds={builds ?? []} />
        </>
      ) : (
        <>
          <div role="status">
            <strong>{t("Your matches did not load")}</strong>
            <p className="dim">{t("Check your connection and open this page again.")}</p>
          </div>
          <Matches list={[]} builds={builds ?? []} />
        </>
      )}
    </div>
  );
}

/** Somebody else, from the search. */
export function Player({ accountId }: { accountId: number }) {
  const profile = useProfile(accountId);
  if (profile === undefined) return <Loading />;
  return (
    <div className="page profile">
      <h1 className="hidden">{profile?.person?.name ?? t("Player")}</h1>
      {profile && <Summary profile={profile} place="other" />}
      {profile && profile.list.length > 0 ? (
        <Record key={accountId} accountId={accountId} profile={profile} builds={null} />
      ) : (
        <Empty title={profile ? t("No matches here") : t("These matches did not load")}>
          <p className="dim">
            {profile?.isHidden
              ? t("The statistics service does not share this player.")
              : profile
                ? t("The statistics service knows no match of this player.")
                : t("Try again in a minute.")}
          </p>
        </Empty>
      )}
    </div>
  );
}

/** The matches of one season, mode and hero, and what they say. The builds are only known for the own matches. */
function Record(props: { profile: Data; builds: readonly HistoryRow[] | null; accountId?: number }) {
  const { profile, builds, accountId } = props;
  const [season, setSeason] = useState("all");
  const { list, seasons } = profile;
  const [mode, setMode] = useState(list.length > 0 && list.every(({ brawl }) => brawl) ? "brawl" : "all");
  const [heroId, setHeroId] = useState(0);
  const period = seasons.find(({ id }) => id === season);
  const { heroes: known } = useAppState();
  const heroes = useMemo(
    () =>
      [...new Map(list.map(({ hero }) => [hero.id, known.find(({ id }) => id === hero.id) ?? hero])).values()].toSorted(
        (a, b) => a.name.localeCompare(b.name),
      ),
    [list, known],
  );
  const chosen = useMemo(
    () =>
      list.filter(
        (match) =>
          (!period || isIn(match, period)) && isMode(match, mode) && (heroId === 0 || match.hero.id === heroId),
      ),
    [list, period, mode, heroId],
  );
  const stats = useMemo(() => statsOf(chosen), [chosen]);
  const [listed, wanted] = [list, chosen].map((group) => new Set(group.map(({ matchId }) => String(matchId))));
  // The API does not know yet if the newest match was ranked.
  const isPending = ({ matchId, at, hero }: HistoryRow): boolean =>
    !listed?.has(matchId) &&
    mode === "all" &&
    (!period || isIn({ at: at / 1000 }, period)) &&
    (heroId === 0 || hero.id === heroId);
  const rows = (builds ?? []).filter((row) => wanted?.has(row.matchId) || isPending(row));
  return (
    <>
      <div className="record-filter">
        <Choice
          options={{ all: t("All time"), ...Object.fromEntries(seasons.map(({ id, name }) => [id, name])) }}
          value={season}
          onChange={setSeason}
          label={t("Season")}
        />
        <Choice options={MODES} value={mode} onChange={setMode} label={t("Mode")} />
        <HeroSelect heroes={heroes} value={heroId || null} onChange={(id) => setHeroId(id ?? 0)} />
      </div>
      {stats && <Numbers stats={stats} crowd={heroId === 0 && mode !== "brawl" ? profile.crowd : null} />}
      {stats && heroId === 0 && (
        <section>
          <h2>{builds ? t("Your heroes") : t("Heroes")}</h2>
          <ol className="mine strips">
            {stats.heroes.slice(0, HEROES_SHOWN).map((own) => (
              <Mine key={own.hero.id} own={own} />
            ))}
          </ol>
        </section>
      )}
      {chosen.length + rows.length === 0 ? (
        <Empty title={t("No matches here")} />
      ) : (
        <Matches key={`${season} ${mode} ${heroId}`} list={chosen} accountId={accountId} builds={rows} />
      )}
    </>
  );
}

const inARow = (streak: number): string =>
  streak > 0 ? plural(streak, "1 win", "{n} wins") : plural(Math.abs(streak), "1 loss", "{n} losses");

function Standing({ crowd, metric, value }: { crowd: Crowd; metric: CrowdMetric; value: number }) {
  const { side, percent: share } = standingOf(crowd, metric, value);
  return (
    <span
      className={`mark-tag standing ${side}`}
      title={t("Against {players} players of the last 30 days, of every rank", { players: count(crowd.players) })}
    >
      {side === "top" ? t("Top {percent}%", { percent: share }) : t("Bottom {percent}%", { percent: share })}
    </span>
  );
}

/**
 * First the numbers that the game has a standing for, then the ones that only tell the player something.
 * "crowd" is null with one hero chosen, and in Street Brawl: they have other numbers than the mean of a player.
 */
function Numbers({ stats, crowd: known }: { stats: Stats; crowd: Data["crowd"] }) {
  const { all, ranked } = stats;
  const crowd = all.matches >= MIN_CROWD_MATCHES ? known : null;
  const sample = ({ wins, matches }: { wins: number; matches: number }): string =>
    t("{wins} of {matches}", { wins, matches });
  const main: [label: string, value: string, metric: CrowdMetric, compared: number, sample?: string][] = [
    [t("Won"), percent(all.wins / all.matches, 0), "winRate", all.wins / all.matches, sample(all)],
    [t("KDA"), decimal(all.kda), "kda", all.kda],
    [t("Souls per minute"), count(Math.round(all.soulsPerMinute)), "soulsPerMinute", all.soulsPerMinute],
    [t("Kills per match"), decimal(stats.kills), "kills", stats.kills],
    [t("Deaths per match"), decimal(stats.deaths), "deaths", stats.deaths],
    [t("Assists per match"), decimal(stats.assists), "assists", stats.assists],
  ];
  const hours = stats.played / 3600;
  const others: [label: string, value: string, sample?: string][] = [
    [t("Average match"), length(stats.duration)],
    [t("Time in matches"), t("{hours} h", { hours: hours < 10 ? decimal(hours) : Math.round(hours) })],
    [t("Current streak"), inARow(stats.streak)],
    [t("Best streak"), stats.bestStreak ? inARow(stats.bestStreak) : "-"],
    [t("Most kills"), count(stats.mostKills)],
    [t("Most souls"), count(stats.mostSouls)],
  ];
  // With no ranked match, or with nothing else, it would say the same as the first number.
  if (ranked.matches > 0 && ranked.matches < all.matches)
    others.splice(2, 0, [t("Ranked won"), percent(ranked.wins / ranked.matches, 0), sample(ranked)]);
  return (
    <section>
      <h2>{t("Statistics")}</h2>
      <dl className="record">
        {main.map(([label, value, metric, compared, detail]) => (
          <div key={label}>
            <Label text={label} sample={detail} />
            <dd>{value}</dd>
            {crowd && (
              <dd>
                <Standing crowd={crowd} metric={metric} value={compared} />
              </dd>
            )}
          </div>
        ))}
      </dl>
      <dl className="record others">
        {others.map(([label, value, detail]) => (
          <div key={label}>
            <Label text={label} sample={detail} />
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const Label = ({ text, sample }: { text: string; sample: string | undefined }) => (
  <dt>
    {text} {sample && <small>{sample}</small>}
  </dt>
);

function Mine({ own: { hero, wins, matches, kda } }: { own: Stats["heroes"][number] }) {
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  return (
    <li style={tint(art?.color)}>
      <a href={`#hero-${hero.id}`}>
        <Picture src={art?.card ?? hero.image} />
        <span>
          <strong>{hero.name}</strong>
          <b>{percent(wins / matches, 0)}</b> {t("won of {matches}", { matches })}
          <span>{t("KDA {kda}", { kda: decimal(kda) })}</span>
        </span>
      </a>
    </li>
  );
}
