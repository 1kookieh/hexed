import { useMemo, useState } from "react";
import { MIN_CROWD_MATCHES } from "../../core/config.ts";
import type { HistoryRow } from "../../core/contract.ts";
import type { Profile as Data, Stats } from "../../core/profile.ts";
import type { CrowdMetric } from "../../core/crowd.ts";
import { isIn, standingOf, statsOf } from "../../core/record.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Choice, Empty, Picture, tint } from "../design/ui.tsx";
import { decimal, plural, t } from "../../core/text.ts";
import { count, percent } from "../format.ts";
import { length, Matches } from "./Matches.tsx";
import { Summary, useProfile } from "./Person.tsx";
import "./profile.css";

const MODES = { all: t("All matches"), ranked: t("Ranked"), unranked: t("Unranked") };
const HEROES_SHOWN = 6;

/** Everything about the player: who, the numbers, the heroes, and each match with the build that Hexed made for it. */
export function Profile() {
  const { match } = useAppState();
  const profile = useProfile();
  const builds = useLoaded(() => bridge.history(), `${match?.matchId} ${match?.delivery}`, { name: "history" });
  if (profile === undefined || builds === undefined) return <div className="page" aria-busy="true" />;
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
      {profile && <Summary profile={profile} />}
      {profile ? <Record profile={profile} builds={builds ?? []} /> : <Matches list={[]} builds={builds ?? []} />}
    </div>
  );
}

/** Somebody else, from the search. */
export function Player({ accountId }: { accountId: number }) {
  const profile = useProfile(accountId);
  if (profile === undefined) return <div className="page" aria-busy="true" />;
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
  const [mode, setMode] = useState("all");
  const [heroId, setHeroId] = useState(0);
  const { list, seasons } = profile;
  const period = seasons.find(({ id }) => id === season);
  const heroes = useMemo(
    () =>
      [...new Map(list.map(({ hero }) => [hero.id, hero])).values()].toSorted((a, b) => a.name.localeCompare(b.name)),
    [list],
  );
  const chosen = useMemo(
    () =>
      list.filter(
        (match) =>
          (!period || isIn(match, period)) &&
          (mode === "all" || match.ranked === (mode === "ranked")) &&
          (heroId === 0 || match.hero.id === heroId),
      ),
    [list, period, mode, heroId],
  );
  const stats = useMemo(() => statsOf(chosen), [chosen]);
  const [known, wanted] = [list, chosen].map((group) => new Set(group.map(({ matchId }) => String(matchId))));
  // The API does not know yet if the newest match was ranked.
  const isPending = ({ matchId, at, hero }: HistoryRow): boolean =>
    !known?.has(matchId) &&
    mode === "all" &&
    (!period || isIn({ at: at / 1000 }, period)) &&
    (heroId === 0 || hero.id === heroId);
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
        <select value={heroId} onChange={(event) => setHeroId(Number(event.target.value))} aria-label={t("Hero")}>
          <option value={0}>{t("All heroes")}</option>
          {heroes.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {stats ? (
        <>
          <Numbers stats={stats} crowd={heroId === 0 ? profile.crowd : null} />
          {heroId === 0 && (
            <section>
              <h2>{builds ? t("Your heroes") : t("Heroes")}</h2>
              <ol className="mine strips">
                {stats.heroes.slice(0, HEROES_SHOWN).map((own) => (
                  <Mine key={own.hero.id} own={own} />
                ))}
              </ol>
            </section>
          )}
        </>
      ) : (
        <p className="dim">{t("No match counted here.")}</p>
      )}
      <Matches
        key={`${season} ${mode} ${heroId}`}
        list={chosen}
        accountId={accountId}
        builds={(builds ?? []).filter((row) => wanted?.has(row.matchId) || isPending(row))}
      />
    </>
  );
}

const inARow = (streak: number): string =>
  streak > 0 ? plural(streak, "1 win", "{n} wins") : plural(Math.abs(streak), "1 loss", "{n} losses");

function Standing({ crowd, metric, value }: { crowd: Data["crowd"]; metric: CrowdMetric; value: number }) {
  if (!crowd) return null;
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

/** "crowd" is null with one hero chosen: each hero has other numbers than the mean of a player. */
function Numbers({ stats, crowd: known }: { stats: Stats; crowd: Data["crowd"] }) {
  const { all, ranked } = stats;
  const crowd = all.matches >= MIN_CROWD_MATCHES ? known : null;
  const standings: Partial<Record<string, [CrowdMetric, number]>> = {
    [t("Won")]: ["winRate", all.wins / all.matches],
    [t("KDA")]: ["kda", all.kda],
    [t("Souls per minute")]: ["soulsPerMinute", all.soulsPerMinute],
    [t("Kills per match")]: ["kills", stats.kills],
    [t("Deaths per match")]: ["deaths", stats.deaths],
    [t("Assists per match")]: ["assists", stats.assists],
  };
  const rows: [label: string, value: string, detail?: string][] = [
    [t("Won"), percent(all.wins / all.matches, 0), t("{wins} of {matches}", { wins: all.wins, matches: all.matches })],
    [t("KDA"), decimal(all.kda)],
    [t("Souls per minute"), count(Math.round(all.soulsPerMinute))],
    [t("Kills per match"), decimal(stats.kills)],
    [t("Deaths per match"), decimal(stats.deaths)],
    [t("Assists per match"), decimal(stats.assists)],
    [t("Average match"), length(stats.duration)],
    [t("Time in matches"), t("{hours} h", { hours: Math.round(stats.played / 3600) })],
    [
      t("Ranked won"),
      ranked.matches ? percent(ranked.wins / ranked.matches, 0) : "-",
      t("{wins} of {matches}", { wins: ranked.wins, matches: ranked.matches }),
    ],
    [t("Current streak"), inARow(stats.streak)],
    [t("Best streak"), stats.bestStreak ? inARow(stats.bestStreak) : "-"],
    [t("Most kills"), count(stats.mostKills)],
    [t("Most souls"), count(stats.mostSouls)],
  ];
  return (
    <section>
      <h2>{t("Statistics")}</h2>
      <dl className="record">
        {rows.map(([label, value, detail]) => {
          const standing = standings[label];
          return (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value}
                {detail && <small>{detail}</small>}
                {standing && <Standing crowd={crowd} metric={standing[0]} value={standing[1]} />}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function Mine({ own: { hero, wins, matches, kda } }: { own: Stats["heroes"][number] }) {
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  return (
    <li style={tint(art?.color)}>
      <a href={`#hero-${hero.id}`}>
        <Picture src={hero.image} />
        <span>
          <strong>{hero.name}</strong>
          <b>{percent(wins / matches, 0)}</b> {t("won of {matches}", { matches })}
          <span>{t("KDA {kda}", { kda: decimal(kda) })}</span>
        </span>
      </a>
    </li>
  );
}
