/** The player: picture, rank and the last matches. */
import type { Form, PlayedView, Profile } from "../../core/profile.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Picture } from "../design/ui.tsx";
import { count, percent } from "../format.ts";
import "./person.css";

/** Loads again after each match. */
export function useProfile(): Profile | null | undefined {
  const { match, loaded, settings } = useAppState();
  return useLoaded(() => bridge.profile(), `${loaded} ${settings.accountId} ${match?.matchId}`, { name: "profile" });
}

export const result = (won: boolean | null): string => (won === null ? "Not counted" : won ? "Won" : "Lost");

export function Avatar({ profile, size }: { profile: Profile | null | undefined; size: number }) {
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

function Person({ profile, size }: { profile: Profile; size: number }) {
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

/** Who the player is and how the last matches went. On the first screen it opens the profile. */
export function Summary({ profile, link = false }: { profile: Profile; link?: boolean }) {
  if (!profile.form) return null;
  const who = <Person profile={profile} size={link ? 64 : 96} />;
  return (
    <section className="summary" aria-label="Your last matches">
      {link ? <a href="#profile">{who}</a> : who}
      <FormLine list={profile.list.filter(({ won }) => won !== null).slice(0, profile.form.matches)} />
      <Numbers form={profile.form} />
    </section>
  );
}
