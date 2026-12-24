import type { Profile as Player } from "../../core/profile.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Empty, Picture, tint } from "../design/ui.tsx";
import { count, percent } from "../format.ts";
import { Matches } from "./Matches.tsx";
import { Summary, useProfile } from "./Person.tsx";
import "./profile.css";

/** Everything about the player: who, the heroes, and each match with the build that Hexed made for it. */
export function Profile() {
  const { match } = useAppState();
  const profile = useProfile();
  const builds = useLoaded(() => bridge.history(), `${match?.matchId} ${match?.delivery}`, { name: "history" });
  if (profile === undefined || builds === undefined) return <div className="page" aria-busy="true" />;
  const list = profile?.list ?? [];
  if (list.length + (builds?.length ?? 0) === 0)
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
      {profile?.all && (
        <section>
          <h2>Your heroes</h2>
          <p className="dim">{`${count(profile.all.matches)} matches since ${new Date(profile.all.since * 1000).toLocaleDateString("en-US", { month: "long", year: "numeric" })}, ${percent(profile.all.wins / profile.all.matches, 0)} won.`}</p>
          <ol className="mine strips">
            {profile.heroes.slice(0, 6).map((own) => (
              <Mine key={own.hero.id} own={own} />
            ))}
          </ol>
        </section>
      )}
      <Matches list={list} builds={builds ?? []} />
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
