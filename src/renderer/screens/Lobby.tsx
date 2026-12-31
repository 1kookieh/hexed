import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { LIVE_STOP_MS, LOBBY_TO_CLOCK_MS } from "../../core/config.ts";
import type { LobbyPerson, LobbyTeam } from "../../core/lobby.ts";
import { plural, t } from "../../core/text.ts";
import { appState, bridge, onAppState, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Picture, tint } from "../design/ui.tsx";
import "./lobby.css";

const PARTY = 6;
/** The API refuses a call now and then. The names are worth a few more tries. */
const TRIES = 4;
const TRY_AGAIN_MS = 20_000;
/** The app stops asking for the players this long after it finds a match. */
const GIVE_UP_MS = LOBBY_TO_CLOCK_MS + LIVE_STOP_MS;

/** The match on screen, and when it was first seen. It counts while another screen is open. */
const seen = { matchId: "", at: 0 };
const watch = (): void => {
  const matchId = appState().match?.matchId ?? "";
  if (matchId !== seen.matchId) Object.assign(seen, { matchId, at: Date.now() });
};
watch();
onAppState(watch);

/** Nobody shows the players of this match any more. */
function useIsLate(matchId: string | undefined): boolean {
  const [late, setLate] = useState<string>();
  useEffect(() => {
    if (!matchId) return;
    const timer = setTimeout(() => setLate(matchId), Math.max(0, seen.at + GIVE_UP_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [matchId]);
  return matchId !== undefined && late === matchId;
}

/** Who is in the party in the Hideout, or both teams of the match. */
export function Lobby() {
  const { lobby: key, match, gameOpen, loaded, paused } = useAppState();
  const [last, setLast] = useState({ key, tries: 1 });
  const tries = last.key === key ? last.tries : 1;
  // The players of one match, or of one party, stay on screen while their names load again.
  const about = key ? { about: /^match \S+|^\w+/.exec(key)?.[0] ?? key } : {};
  const answer = useLoaded(
    async () => ({ tries, lobby: await bridge.lobby().catch(() => null) }),
    `${loaded} ${key} ${tries}`,
    { name: "lobby", ...about },
  );
  const lobby = answer?.lobby;
  // The answer of an earlier try stays until the next one, which must have its time to arrive.
  const isDue = key !== null && loaded && answer?.tries === tries && tries < TRIES && lobby?.isPartial !== false;
  useEffect(() => {
    if (!isDue) return;
    const timer = setTimeout(() => setLast({ key, tries: tries + 1 }), TRY_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [isDue, key, tries]);
  const isLate = useIsLate(match?.matchId);

  if (lobby?.enemies)
    return (
      <div className="page duel">
        <h1 className="hidden">{t("Lobby")}</h1>
        <Team name={t("Your team")} team={lobby.mine} isPartial={lobby.isPartial} />
        <Team name={t("Enemy team")} team={lobby.enemies} isPartial={lobby.isPartial} />
      </div>
    );
  if (lobby && (!match || isLate)) return <Party players={lobby.mine.players} isPartial={lobby.isPartial} />;
  const isLoading = key !== null && (!answer || !loaded);
  if (isLoading && !match && key.startsWith("party")) return <Party players={null} />;
  if (match || isLoading) {
    const isOver = isLate || paused;
    return (
      <div className="page duel" data-busy={!isOver || undefined}>
        <h1 className="hidden">{t("Lobby")}</h1>
        <Free name={t("Your team")}>
          <div role="status">
            {isLoading ? (
              <span className="hidden">{t("Loading the players")}</span>
            ) : isOver ? (
              t("No data for this team yet.")
            ) : (
              <>
                <strong>{t("Reading the players")}</strong>
                <span>{t("Names and ranks show up about a minute into the match.")}</span>
              </>
            )}
          </div>
        </Free>
        <Free name={t("Enemy team")} />
      </div>
    );
  }
  return (
    <div className="page duel">
      <h1 className="hidden">{t("Lobby")}</h1>
      <Free name={gameOpen ? t("No party") : t("Deadlock is closed")}>
        <div>{t("Your party shows up here in the Hideout, and both teams during a match.")}</div>
      </Free>
      <Free />
    </div>
  );
}

/** The free places of a team. They stand where the players will, so that nothing moves when these arrive. */
const Free = ({ name, children }: { name?: string; children?: ReactNode }) => (
  <section>
    {name && (
      <header>
        <h2>{name}</h2>
        {children}
      </header>
    )}
    <ol className="team strips" aria-hidden>
      <FreePlaces count={PARTY} />
    </ol>
  </section>
);

const FreePlaces = ({ count }: { count: number }) =>
  Array.from({ length: Math.max(0, count) }, (_, index) => (
    <li key={`free-${index}`} className="free" aria-hidden style={{ "--deal": index } as CSSProperties}>
      <Portrait src={null} />
    </li>
  ));

/** Without players, the places of a party that is loading. */
const Party = ({ players, isPartial = false }: { players: LobbyPerson[] | null; isPartial?: boolean }) => (
  <div className="page together" data-busy={!players || undefined}>
    <h1>{t("Your party")}</h1>
    <ol className="party strips">
      {players?.map((player, index) => (
        <li key={player.key} className={player.isMe ? "me" : ""} style={{ "--deal": index } as CSSProperties}>
          <Portrait src={player.person?.image ?? null} />
          {/* Steam has nothing larger than 184 px. The strip is taller, so only the blurred copy fills it. */}
          {player.person?.image && <Picture src={player.person.image} className="photo" />}
          <div className="plate">
            <strong>{nameOf(player, isPartial)}</strong>
            <Rank player={player} isPartial={isPartial} />
          </div>
          <Open player={player} isPartial={isPartial} />
        </li>
      ))}
      <FreePlaces count={PARTY - (players?.length ?? 0)} />
    </ol>
    {!players ? (
      <p className="hidden" role="status">
        {t("Loading the players")}
      </p>
    ) : (
      players.length < PARTY && (
        <p className="dim">
          {t(
            "Deadlock does not tell who was in the party before you. Steam friends show up here after your first match together.",
          )}
        </p>
      )
    )}
  </div>
);

/** What did not load stays empty: only a full answer tells that a profile is private or that a player has no rank. */
const nameOf = ({ person, isBot, isMe }: LobbyPerson, isPartial: boolean): string =>
  person?.name ?? (isBot ? t("Bot") : isMe ? t("You") : isPartial ? "" : t("Private profile"));

/** Covers the strip: a click anywhere on a player opens their profile. */
const Open = ({ player, isPartial }: { player: LobbyPerson; isPartial: boolean }) =>
  player.accountId && (
    <a
      className="open"
      href={player.isMe ? "#profile" : `#player-${player.accountId}`}
      aria-label={player.isMe ? t("Your profile") : nameOf(player, isPartial) || t("Player")}
    />
  );

const Portrait = ({ src }: { src: string | null }) =>
  src ? (
    <Picture src={src} className="art" />
  ) : (
    <span className="art">
      <Icon name="person" size={92} />
    </span>
  );

const Rank = ({ player: { rank, isBot }, isPartial }: { player: LobbyPerson; isPartial: boolean }) => (
  <span className="plate-rank">
    {rank && <Picture src={rank.image} />}
    <span>{rank?.name ?? (isBot || isPartial ? "" : t("Unranked"))}</span>
  </span>
);

function Team({ name, team: { average, players }, isPartial }: { name: string; team: LobbyTeam; isPartial: boolean }) {
  const { heroes, match } = useAppState();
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
          const { hero, group, person, isMe } = player;
          const art = heroes.find(({ id }) => id === hero?.id)?.art;
          return (
            <li
              key={player.key}
              className={`${isMe ? "me" : ""} ${group ? `g${((group - 1) % 4) + 1}` : ""}`}
              style={{ ...tint(art?.color), "--deal": index } as CSSProperties}
            >
              <Portrait src={art?.card ?? hero?.image ?? null} />
              {hero && match?.laneEnemies.includes(hero.id) && <span className="mark-tag">{t("Your lane")}</span>}
              <div className="plate">
                <span className="plate-hero">
                  <span>{hero?.name}</span>
                  {isMe && person && <small>{t("You")}</small>}
                </span>
                <span className="plate-name">
                  {person?.image && <Picture src={person.image} />}
                  <strong>{nameOf(player, isPartial)}</strong>
                </span>
                <div className="plate-foot">
                  <Rank player={player} isPartial={isPartial} />
                  {group && (
                    <em title={t("Friends on Steam")}>
                      <Icon name="lobby" size={18} />
                      <span className="hidden">{t("Friends, group {group}", { group })}</span>
                    </em>
                  )}
                </div>
              </div>
              <Open player={player} isPartial={isPartial} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
