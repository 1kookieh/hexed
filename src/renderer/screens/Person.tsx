/** The player: picture, rank and the last matches. */
import { useState, useSyncExternalStore } from "react";
import { PROFILE_FORM } from "../../core/config.ts";
import type { Form, PlayedView, Profile } from "../../core/profile.ts";
import { formOf } from "../../core/record.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Picture } from "../design/ui.tsx";
import { count, percent, when } from "../format.ts";
import "./person.css";

/** The API keeps its answer for this long, so asking before tells nothing new. */
const OLD_MS = 5 * 60_000;
const reload = { round: 0, at: Date.now(), listeners: new Set<() => void>() };
function loadAgain(): void {
  reload.round++;
  reload.at = Date.now();
  for (const listener of reload.listeners) listener();
}
// The API learns of a match some minutes after its end: whoever comes back to the window sees it.
addEventListener("focus", () => {
  if (Date.now() - reload.at > OLD_MS) loadAgain();
});
const subscribe = (listener: () => void): (() => void) => {
  reload.listeners.add(listener);
  return () => reload.listeners.delete(listener);
};
let last: { account: number | null; profile: Profile } | null = null;

/** Loads again after each match and when the player asks. Meanwhile the last one stays on the screen. */
export function useProfile(): Profile | null | undefined {
  const { match, loaded, settings } = useAppState();
  const account = settings.accountId;
  const round = useSyncExternalStore(subscribe, () => reload.round);
  const load = async (): Promise<Profile | null> => {
    const profile = await bridge.profile();
    if (profile) last = { account, profile };
    return profile;
  };
  const answer = useLoaded(load, `${loaded} ${account} ${match?.matchId} ${round}`, { name: "profile" });
  return answer ?? (last?.account === account ? last.profile : answer);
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

/** The picture is the button that asks for new data. */
function Refresh({ profile, size, onDone }: { profile: Profile; size: number; onDone(text: string): void }) {
  const [busy, setBusy] = useState(false);
  async function run(): Promise<void> {
    setBusy(true);
    try {
      const next = await bridge.profile(true);
      const known = new Set(profile.list.map(({ matchId }) => matchId));
      const fresh = next?.list.filter(({ matchId }) => !known.has(matchId)).length ?? 0;
      onDone(!next ? "Did not update. Try again." : fresh ? `${fresh} new` : "No new matches");
      if (next) loadAgain();
    } catch {
      onDone("Did not update. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className="refresh" disabled={busy} aria-busy={busy} onClick={() => void run()}>
      <Avatar profile={profile} size={size} />
      <span>
        <Icon name="refresh" size={26} />
        {busy ? "Updating" : "Refresh"}
      </span>
    </button>
  );
}

function Person({ profile, size, isLink }: { profile: Profile; size: number; isLink: boolean }) {
  const { person, rank } = profile;
  const [news, setNews] = useState("");
  return (
    <div className="person">
      {isLink ? <Avatar profile={profile} size={size} /> : <Refresh profile={profile} size={size} onDone={setNews} />}
      <div>
        <strong>{person?.name ?? "You"}</strong>
        <span>
          {rank && <Picture src={rank.image} />}
          {rank?.name ?? "No rank yet"}
          {rank?.points && (
            <b title="Points in this division, of what the next one takes">
              {`${count(rank.points.have)} / ${count(rank.points.need)}`}
            </b>
          )}
        </span>
        {!isLink && <small role="status">{`Updated ${when(profile.at)}${news && `. ${news}`}`}</small>}
      </div>
    </div>
  );
}

/** Who the player is and how the last matches went. On the first screen it opens the profile. */
export function Summary({ profile, link = false }: { profile: Profile; link?: boolean }) {
  const recent = profile.list.filter(({ won }) => won !== null).slice(0, PROFILE_FORM);
  const form = formOf(recent);
  if (!form) return null;
  const who = <Person profile={profile} size={link ? 64 : 96} isLink={link} />;
  return (
    <section className="summary" aria-label="Your last matches">
      {link ? <a href="#profile">{who}</a> : who}
      <FormLine list={recent} />
      <Numbers form={form} />
    </section>
  );
}
