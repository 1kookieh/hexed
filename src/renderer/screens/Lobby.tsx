import { type CSSProperties, useEffect, useState } from "react";
import type { LobbyPerson, LobbyTeam } from "../../core/lobby.ts";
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
  const [tries, setTries] = useState(1);
  const lobby = useLoaded(() => bridge.lobby(), `${key} ${tries}`, { name: "lobby" });
  const isPartial = lobby?.isPartial === true && tries < TRIES;
  useEffect(() => {
    if (!isPartial) return;
    const timer = setTimeout(() => setTries((old) => old + 1), TRY_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [isPartial, tries]);
  if (!lobby)
    return (
      <div className="page">
        <h1>Lobby</h1>
        {key && lobby === undefined ? (
          <div className="duel" role="status" aria-label="Loading the players">
            {[0, 1].map((side) => (
              <ol key={side} className="team strips">
                {Array.from({ length: PARTY }, (_, index) => (
                  <li key={index} className="free empty" style={{ animationDelay: `${index * 70}ms` }} />
                ))}
              </ol>
            ))}
          </div>
        ) : (
          <Empty title={match ? "Reading the players" : gameOpen ? "No party" : "Deadlock is closed"}>
            <p>
              {match
                ? "Names and ranks show up about a minute into the match."
                : "Your party shows up here in the Hideout, and both teams during a match."}
            </p>
          </Empty>
        )}
      </div>
    );
  const { mine, enemies } = lobby;
  if (enemies)
    return (
      <div className="page duel">
        <h1 className="hidden">Lobby</h1>
        <Team name="Your team" team={mine} />
        <Team name="Enemy team" team={enemies} />
      </div>
    );
  return (
    <div className="page">
      <h1>Your party</h1>
      <ol className="party strips">
        {mine.players.map((player, index) => (
          <li key={player.key} className={player.isMe ? "me" : ""} style={{ "--deal": index } as CSSProperties}>
            {/* Steam keeps the same picture in a larger size. */}
            <Portrait src={player.person?.image?.replace(/_medium(?=\.jpg$)/, "_full") ?? null} />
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
      <p className="dim">Only players who join after you show up here.</p>
    </div>
  );
}

const nameOf = ({ person, isBot, isMe }: LobbyPerson): string =>
  person?.name ?? (isBot ? "Bot" : isMe ? "You" : "Private profile");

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
    {isBot ? "" : (rank?.name ?? "Unranked")}
  </span>
);

function Team({ name, team: { average, players } }: { name: string; team: LobbyTeam }) {
  const { heroes } = useAppState();
  return (
    <section>
      <header>
        <h2>{name}</h2>
        {average && (
          <p title={`Mean of the ${average.of} players with a rank`}>
            <Picture src={average.rank.image} />
            {average.rank.name} average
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
                  {player.isMe && person && <small>You</small>}
                  {group && (
                    <em title="Friends on Steam">
                      <Icon name="lobby" size={16} />
                      <span className="hidden">{`Friends, group ${group}`}</span>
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
