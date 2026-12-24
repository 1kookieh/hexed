import { useMemo, useState } from "react";
import type { HistoryRow } from "../../core/contract.ts";
import type { Profile as Data, Stats } from "../../core/profile.ts";
import { isIn, statsOf } from "../../core/record.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Choice, Empty, Picture, tint } from "../design/ui.tsx";
import { count, percent } from "../format.ts";
import { length, Matches } from "./Matches.tsx";
import { Summary, useProfile } from "./Person.tsx";
import "./profile.css";

const MODES = { all: "All matches", ranked: "Ranked", unranked: "Unranked" };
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
        <Empty title={profile ? "No matches yet" : "Your matches did not load"}>
          <p className="dim">
            {profile ? "Matches with a Hexed build show up here." : "Check your connection and open this page again."}
          </p>
        </Empty>
      </div>
    );
  return (
    <div className="page profile">
      <h1 className="hidden">Your profile</h1>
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
      <h1 className="hidden">{profile?.person?.name ?? "Player"}</h1>
      {profile && <Summary profile={profile} place="other" />}
      {profile && profile.list.length > 0 ? (
        <Record key={accountId} profile={profile} builds={null} />
      ) : (
        <Empty title={profile ? "No matches here" : "These matches did not load"}>
          <p className="dim">
            {profile ? "The statistics service knows no match of this player." : "Try again in a minute."}
          </p>
        </Empty>
      )}
    </div>
  );
}

/** The matches of one season, mode and hero, and what they say. The builds are only known for the own matches. */
function Record({ profile, builds }: { profile: Data; builds: readonly HistoryRow[] | null }) {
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
          options={{ all: "All time", ...Object.fromEntries(seasons.map(({ id, name }) => [id, name])) }}
          value={season}
          onChange={setSeason}
          label="Season"
        />
        <Choice options={MODES} value={mode} onChange={setMode} label="Mode" />
        <select value={heroId} onChange={(event) => setHeroId(Number(event.target.value))} aria-label="Hero">
          <option value={0}>All heroes</option>
          {heroes.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {stats ? (
        <>
          <Numbers stats={stats} />
          {heroId === 0 && (
            <section>
              <h2>{builds ? "Your heroes" : "Heroes"}</h2>
              <ol className="mine strips">
                {stats.heroes.slice(0, HEROES_SHOWN).map((own) => (
                  <Mine key={own.hero.id} own={own} />
                ))}
              </ol>
            </section>
          )}
        </>
      ) : (
        <p className="dim">No match counted here.</p>
      )}
      <Matches
        key={`${season} ${mode} ${heroId}`}
        list={chosen}
        builds={(builds ?? []).filter((row) => wanted?.has(row.matchId) || isPending(row))}
      />
    </>
  );
}

const inARow = (streak: number): string =>
  `${Math.abs(streak)} ${streak > 0 ? (streak === 1 ? "win" : "wins") : streak === -1 ? "loss" : "losses"}`;

function Numbers({ stats }: { stats: Stats }) {
  const { all, ranked } = stats;
  const rows: [label: string, value: string, detail?: string][] = [
    ["Won", percent(all.wins / all.matches, 0), `${count(all.wins)} of ${count(all.matches)}`],
    ["KDA", all.kda.toFixed(1), [stats.kills, stats.deaths, stats.assists].map((mean) => mean.toFixed(1)).join(" / ")],
    ["Souls per minute", count(Math.round(all.soulsPerMinute))],
    ["Average match", length(stats.duration)],
    ["Time in matches", `${count(Math.round(stats.played / 3600))} h`],
    [
      "Ranked won",
      ranked.matches ? percent(ranked.wins / ranked.matches, 0) : "-",
      `${count(ranked.wins)} of ${count(ranked.matches)}`,
    ],
    ["Current streak", inARow(stats.streak)],
    ["Best streak", stats.bestStreak ? inARow(stats.bestStreak) : "-"],
    ["Most kills", count(stats.mostKills)],
    ["Most souls", count(stats.mostSouls)],
  ];
  return (
    <section>
      <h2>Statistics</h2>
      <dl className="record">
        {rows.map(([label, value, detail]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value}
              {detail && <small>{detail}</small>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Mine({ own: { hero, wins, matches, kda } }: { own: Stats["heroes"][number] }) {
  const art = useAppState().heroes.find(({ id }) => id === hero.id)?.art;
  return (
    <li style={tint(art?.color)}>
      <a href={`#hero-${hero.id}`}>
        <Picture src={art?.card ?? hero.image} />
        <span>
          <strong>{hero.name}</strong>
          <b>{percent(wins / matches, 0)}</b> {`won of ${matches}`}
          <span>{`KDA ${kda.toFixed(1)}`}</span>
        </span>
      </a>
    </li>
  );
}
