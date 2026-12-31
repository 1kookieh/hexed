/** The player: picture, rank and the last matches. */
import { useState, useSyncExternalStore } from "react";
import { PROFILE_FORM } from "../../core/config.ts";
import type { Form, PlayedView, Profile } from "../../core/profile.ts";
import { formOf } from "../../core/record.ts";
import { decimal, plural, t } from "../../core/text.ts";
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
/** Last answer for each player, so that a reload does not empty the screen. */
const last = new Map<number, Profile>();
const KEPT = 20;

/** Loads again after each match and when the player asks. Without an account, the player of this computer. */
export function useProfile(other?: number): Profile | null | undefined {
  const { match, loaded, settings } = useAppState();
  const account = other ?? settings.accountId ?? 0;
  const round = useSyncExternalStore(subscribe, () => reload.round);
  const load = async (): Promise<Profile | null> => {
    const profile = await bridge.profile({ accountId: other });
    if (profile) {
      last.delete(account);
      last.set(account, profile);
      const [oldest] = last.keys();
      if (last.size > KEPT && oldest !== undefined) last.delete(oldest);
    }
    return profile;
  };
  const key = other ? `${loaded} ${other} ${round}` : `${loaded} ${account} ${match?.matchId} ${round}`;
  const answer = useLoaded(load, key, { name: "profile" });
  return answer ?? last.get(account) ?? answer;
}

export const result = (won: boolean | null): string => (won === null ? t("Not counted") : won ? t("Won") : t("Lost"));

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
    <ol className="form" aria-label={t("Last matches, oldest first")}>
      {list.toReversed().map(({ matchId, hero, won, kills, deaths, assists }) => (
        <li
          key={matchId}
          className={won ? "won" : "lost"}
          title={t("{hero}: {result}, {kills}/{deaths}/{assists}", {
            hero: hero.name,
            result: result(won),
            kills,
            deaths,
            assists,
          })}
        >
          <Picture src={hero.image} />
          <span className="hidden">{t("{hero}, {result}", { hero: hero.name, result: result(won) })}</span>
        </li>
      ))}
    </ol>
  );
}

/** The page of a player has the other numbers below, for its own choice of matches. */
function Numbers({ form, place }: { form: Form; place: Place }) {
  const { wins, matches, kda, soulsPerMinute } = form;
  return (
    <dl className="numbers">
      <div>
        <dt>{t("Won in the last {matches}", { matches })}</dt>
        <dd>{percent(wins / matches, 0)}</dd>
      </div>
      {place === "link" && (
        <>
          <div>
            <dt title={t("Kills and assists for each death")}>{t("KDA")}</dt>
            <dd>{decimal(kda)}</dd>
          </div>
          <div>
            <dt>{t("Souls per minute")}</dt>
            <dd>{count(Math.round(soulsPerMinute))}</dd>
          </div>
        </>
      )}
    </dl>
  );
}

/** The picture is the button that asks for new data. */
function Refresh({ profile, size, onDone }: { profile: Profile; size: number; onDone(text: string): void }) {
  const [busy, setBusy] = useState(false);
  async function run(): Promise<void> {
    setBusy(true);
    try {
      const next = await bridge.profile({ refresh: true });
      const known = new Set(profile.list.map(({ matchId }) => matchId));
      const fresh = next?.list.filter(({ matchId }) => !known.has(matchId)).length ?? 0;
      onDone(!next ? t("Did not update. Try again.") : fresh ? plural(fresh, "1 new", "{n} new") : t("No new matches"));
      if (next) loadAgain();
    } catch {
      onDone(t("Did not update. Try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className="refresh" disabled={busy} aria-busy={busy} onClick={() => void run()}>
      <Avatar profile={profile} size={size} />
      <span>
        <Icon name="refresh" size={26} />
        {busy ? t("Updating") : t("Refresh")}
      </span>
    </button>
  );
}

/** The own page can ask for new data, the summary on Match opens that page, and anybody else is only shown. */
type Place = "own" | "link" | "other";

function Person({ profile, place }: { profile: Profile; place: Place }) {
  const size = place === "link" ? 64 : 96;
  const { person, rank } = profile;
  const [news, setNews] = useState("");
  return (
    <div className="person">
      {place === "own" ? (
        <Refresh profile={profile} size={size} onDone={setNews} />
      ) : (
        <Avatar profile={profile} size={size} />
      )}
      <div>
        <strong>{person?.name ?? (place === "other" ? t("Player") : t("You"))}</strong>
        <span>
          {rank && <Picture src={rank.image} />}
          {rank?.name ?? t("Unranked")}
          {rank?.points && (
            <b title={t("Points in this division, of what the next one takes")}>
              {`${count(rank.points.have)} / ${count(rank.points.need)}`}
            </b>
          )}
        </span>
        {place !== "link" && (
          <small role="status">
            {news
              ? t("Updated {when}. {news}", { when: when(profile.at), news })
              : t("Updated {when}", { when: when(profile.at) })}
          </small>
        )}
      </div>
    </div>
  );
}

/** Who the player is and how the last matches went. On the first screen it opens the profile. */
export function Summary({ profile, place = "own" }: { profile: Profile; place?: Place }) {
  const recent = profile.list.filter(({ won, brawl }) => won !== null && !brawl).slice(0, PROFILE_FORM);
  const form = formOf(recent);
  if (!form && place === "link") return null;
  const who = <Person profile={profile} place={place} />;
  return (
    <section className="summary" aria-label={t("Last matches")}>
      {place === "link" ? <a href="#profile">{who}</a> : who}
      {form && (
        <>
          <FormLine list={recent} />
          <Numbers form={form} place={place} />
        </>
      )}
    </section>
  );
}
