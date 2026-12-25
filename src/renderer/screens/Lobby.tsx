import { type CSSProperties, useEffect, useState } from "react";
import type { LobbyPerson, LobbyTeam } from "../../core/lobby.ts";
import { plural, t } from "../../core/text.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Empty, Picture, tint } from "../design/ui.tsx";
import "./lobby.css";

const PARTY = 6;
/** The API refuses a call now and then. The names are worth a few more tries. */
const TRIES = 4;
const TRY_AGAIN_MS = 20_000;

/** Who is in the party in the Hideout, or both teams of the match. */
export function Lobby() {
  const { lobby: key, match, gameOpen } = useAppState();
  const [last, setLast] = useState({ key, tries: 1 });
  const tries = last.key === key ? last.tries : 1;
  const lobby = useLoaded(() => bridge.lobby(), `${key} ${tries}`, { name: "lobby" });
  const isPartial = lobby?.isPartial === true && tries < TRIES;
  useEffect(() => {
    if (!isPartial) return;
    const timer = setTimeout(() => setLast({ key, tries: tries + 1 }), TRY_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [isPartial, key, tries]);
  if (!lobby) {
    const isLoading = key !== null && lobby === undefined;
    return (
      <div className="page duel">
        <div className="nobody">
          <h1>{t("Lobby")}</h1>
          {!isLoading && (
            <Empty title={match ? t("Reading the players") : gameOpen ? t("No party") : t("Deadlock is closed")}>
              <p>
                {match
                  ? t("Names and ranks show up about a minute into the match.")
                  : t("Your party shows up here in the Hideout, and both teams during a match.")}
              </p>
            </Empty>
          )}
        </div>
        <div
          className="seats"
          data-busy={isLoading || match !== null || undefined}
          {...(isLoading ? { role: "status", "aria-label": t("Loading the players") } : { "aria-hidden": true })}
        >
          {[0, 1].map((side) => (
            <ol key={side} className="team strips">
              {Array.from({ length: PARTY }, (_, index) => (
                <li key={index} className="free" style={{ "--deal": index } as CSSProperties}>
                  <Portrait src={null} />
                </li>
              ))}
            </ol>
          ))}
        </div>
      </div>
    );
  }
  const { mine, enemies } = lobby;
  if (enemies)
    return (
      <div className="page duel">
        <h1 className="hidden">{t("Lobby")}</h1>
        <Team name={t("Your team")} team={mine} />
        <Team name={t("Enemy team")} team={enemies} />
      </div>
    );
  return (
    <div className="page">
      <h1>{t("Your party")}</h1>
      <ol className="party strips">
        {mine.players.map((player, index) => (
          <li key={player.key} className={player.isMe ? "me" : ""} style={{ "--deal": index } as CSSProperties}>
            <Portrait src={player.person?.image ?? null} />
            {/* Steam has nothing larger than 184 px. The strip is taller, so only the blurred copy fills it. */}
            {player.person?.image && <Picture src={player.person.image} className="photo" />}
            <div className="plate">
              <strong>{nameOf(player)}</strong>
              <Rank player={player} />
            </div>
          </li>
        ))}
        {Array.from({ length: Math.max(0, PARTY - mine.players.length) }, (_, index) => (
          <li key={`free-${index}`} className="free" aria-hidden />
        ))}
      </ol>
      {mine.players.length < PARTY && (
        <p className="dim">
          {t(
            "Deadlock does not tell who was in the party before you. Steam friends show up here after your first match together.",
          )}
        </p>
      )}
    </div>
  );
}

const nameOf = ({ person, isBot, isMe }: LobbyPerson): string =>
  person?.name ?? (isBot ? t("Bot") : isMe ? t("You") : t("Private profile"));

const Portrait = ({ src }: { src: string | null }) =>
  src ? (
    <Picture src={src} className="art" />
  ) : (
    <span className="art">
      <Icon name="person" size={92} />
    </span>
  );

const Rank = ({ player: { rank, isBot } }: { player: LobbyPerson }) => (
  <span className="plate-rank">
    {rank && <Picture src={rank.image} />}
    {isBot ? "" : (rank?.name ?? t("Unranked"))}
  </span>
);

function Team({ name, team: { average, players } }: { name: string; team: LobbyTeam }) {
  const { heroes } = useAppState();
  return (
    <section>
      <header>
        <h2>{name}</h2>
        {average && (
          <p title={plural(average.of, "Mean of the 1 player with a rank", "Mean of the {n} players with a rank")}>
            <Picture src={average.rank.image} />
            {t("{rank} average", { rank: average.rank.name })}
          </p>
        )}
      </header>
      <ol className="team strips">
        {players.map((player, index) => {
          const art = heroes.find(({ id }) => id === player.hero?.id)?.art;
          const { group, person } = player;
          return (
            <li
              key={player.key}
              className={`${player.isMe ? "me" : ""} ${group ? `friends g${((group - 1) % 4) + 1}` : ""}`}
              style={{ ...tint(art?.color), "--deal": index } as CSSProperties}
            >
              <Portrait src={art?.card ?? player.hero?.image ?? null} />
              <div className="plate">
                <span className="plate-hero">
                  {player.hero?.name}
                  {player.isMe && person && <small>{t("You")}</small>}
                  {group && (
                    <em title={t("Friends on Steam")}>
                      <Icon name="lobby" size={16} />
                      <span className="hidden">{t("Friends, group {group}", { group })}</span>
                    </em>
                  )}
                </span>
                <span className="plate-name">
                  {person?.image && <Picture src={person.image} />}
                  <strong>{nameOf(player)}</strong>
                </span>
                <Rank player={player} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
