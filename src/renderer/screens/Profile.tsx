import type { Form, PlayedView, Profile as Player } from "../../core/profile.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Empty, Picture, tint } from "../design/ui.tsx";
import { count, percent, when } from "../format.ts";
import "./profile.css";

/** Loads again after each match. */
export function useProfile(): Player | null | undefined {
  const { match, loaded, settings } = useAppState();
  return useLoaded(() => bridge.profile(), `${loaded} ${settings.accountId} ${match?.matchId}`);
}

const length = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const result = (won: boolean | null): string => (won === null ? "Not counted" : won ? "Won" : "Lost");

export const Result = ({ match: { won, kills, deaths, assists } }: { match: PlayedView }) => (
  <b
    className={`result ${won === null ? "" : won ? "won" : "lost"}`}
  >{`${result(won)} ${kills}/${deaths}/${assists}`}</b>
);

export function Avatar({ profile, size }: { profile: Player | null | undefined; size: number }) {
  const image = profile?.person?.image;
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      {image ? <Picture src={image} /> : <Icon name="person" size={size * 0.56} />}
    </span>
  );
}

/** Newest on the right, as a line that goes up with a win and down with a loss. */
function FormLine({ list }: { list: readonly PlayedView[] }) {
  return (
    <ol className="form" aria-label="Last matches, oldest first">
      {list.toReversed().map(({ matchId, hero, won, kills, deaths, assists }) => (
        <li
          key={matchId}
          className={won ? "won" : "lost"}
          title={`${hero.name}: ${result(won)}, ${kills}/${deaths}/${assists}`}
        >
          <Picture src={hero.image} />
          <span className="hidden">{`${hero.name}, ${result(won)}`}</span>
        </li>
      ))}
    </ol>
  );
}

function Numbers({ form }: { form: Form }) {
  const { wins, matches, kda, soulsPerMinute } = form;
  return (
    <dl className="numbers">
      <div>
        <dt>{`Won in the last ${matches}`}</dt>
        <dd>{percent(wins / matches, 0)}</dd>
      </div>
      <div>
        <dt title="Kills and assists for each death">KDA</dt>
        <dd>{kda.toFixed(1)}</dd>
      </div>
      <div>
        <dt>Souls per minute</dt>
        <dd>{count(Math.round(soulsPerMinute))}</dd>
      </div>
    </dl>
  );
}

function Person({ profile, size }: { profile: Player; size: number }) {
  const { person, rank } = profile;
  return (
    <div className="person">
      <Avatar profile={profile} size={size} />
      <div>
        <strong>{person?.name ?? "You"}</strong>
        <span>
          {rank && <Picture src={rank.image} />}
          {rank?.name ?? "No rank yet"}
        </span>
      </div>
    </div>
  );
}

const counted = (profile: Player): PlayedView[] => profile.list.filter(({ won }) => won !== null);

/** The player on the first screen: who, how the last matches went, and the way to the whole profile. */
export function Summary() {
  const profile = useProfile();
  if (!profile?.form) return null;
  return (
    <section className="summary" aria-label="Your last matches">
      <a href="#profile">
        <Person profile={profile} size={64} />
      </a>
      <FormLine list={counted(profile).slice(0, profile.form.matches)} />
      <Numbers form={profile.form} />
    </section>
  );
}

export function Profile() {
  const profile = useProfile();
  if (profile === undefined) return <div className="page" aria-busy="true" />;
  if (!profile?.all || !profile.form)
    return (
      <div className="page">
        <Empty title={profile ? "No matches yet" : "Your matches did not load"}>
          <p className="dim">
            {profile
              ? "The public match history has no ranked or unranked match of this account."
              : "The match history needs your Steam account and a connection. Open this page again in a moment."}
          </p>
        </Empty>
      </div>
    );
  const { all, form, heroes, list } = profile;
  return (
    <div className="page profile">
      <h1 className="hidden">Your profile</h1>
      <header className="summary">
        <Person profile={profile} size={96} />
        <FormLine list={counted(profile).slice(0, form.matches)} />
        <Numbers form={form} />
      </header>
      <section>
        <h2>Your heroes</h2>
        <p className="dim">{`${count(all.matches)} matches since ${new Date(all.since * 1000).toLocaleDateString("en-US", { month: "long", year: "numeric" })}, ${percent(all.wins / all.matches, 0)} won.`}</p>
        <ol className="mine">
          {heroes.slice(0, 6).map((own) => (
            <Mine key={own.hero.id} own={own} />
          ))}
        </ol>
      </section>
      <section>
        <h2>Matches</h2>
        <ol className="played">
          {list.map((match) => (
            <Played key={match.matchId} match={match} />
          ))}
        </ol>
      </section>
    </div>
  );
}

function Mine({ own: { hero, wins, matches, kda } }: { own: Player["heroes"][number] }) {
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

function Played({ match }: { match: PlayedView }) {
  const { hero, won, kills, deaths, assists, souls, duration, at, ranked, change } = match;
  return (
    <li className={won === null ? "" : won ? "won" : "lost"}>
      <a href={`#hero-${hero.id}`}>
        <Picture src={hero.image} />
        <span>
          <strong>{hero.name}</strong>
          <time dateTime={new Date(at * 1000).toISOString()}>{when(at * 1000)}</time>
        </span>
      </a>
      <b>{result(won)}</b>
      <span>
        {`${kills} / ${deaths} / ${assists}`}
        <small>Kills, deaths, assists</small>
      </span>
      <span>
        {count(souls)}
        <small>{`Souls, ${count(Math.round(souls / Math.max(1, duration / 60)))} per minute`}</small>
      </span>
      <span>
        {length(duration)}
        <small>{ranked ? (change ? `Ranked, ${change > 0 ? "+" : ""}${change}` : "Ranked") : "Unranked"}</small>
      </span>
    </li>
  );
}
