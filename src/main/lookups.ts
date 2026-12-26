/** What the screens ask about players: a profile, a scoreboard, a search and the lobby. */
import { boardOf } from "../core/board.ts";
import type { Crowd } from "../core/crowd.ts";
import crowdSample from "../core/crowd.json";
import { lobbyOf } from "../core/lobby.ts";
import { namedLike, playersOf } from "../core/players.ts";
import { profileOf } from "../core/profile.ts";
import type { Api } from "../data/api.ts";
import { ApiError } from "../data/client.ts";
import { loadRecord } from "../data/player.ts";
import type { Handlers } from "./ipc.ts";
import type { CoreState } from "./orchestrator.ts";

export interface LookupsDeps {
  /** Its answers stay on the disk, so it is only for the player of this computer. */
  api: Api;
  /** For everybody else: nothing of them goes to the disk. */
  others: Api;
  crowd(): Promise<Crowd | null>;
  state(): Pick<CoreState, "assets" | "players" | "party" | "allies">;
  myAccount(): number | undefined;
  log(message: string): void;
}

export function createLookups({
  api,
  others,
  crowd: publishedCrowd,
  state,
  myAccount,
  log,
}: LookupsDeps): Pick<Handlers, "profile" | "board" | "players" | "lobby"> {
  /** An extra that did not come is left out. The log says which kind of error it was, and nothing about the player. */
  const missingFor =
    (name: string) =>
    (error: unknown): null => {
      log(`${name}: ${error instanceof ApiError ? error.kind : "failed"}`);
      return null;
    };

  return {
    async profile({ accountId: other, refresh = false }) {
      const { assets } = state();
      const me = myAccount();
      const accountId = other ?? me;
      if (!assets || !accountId) return null;
      const source = accountId === me ? api : others;
      // Without the matches there is no profile. The rank and the name are extras.
      const missing = missingFor("profile");
      const isMe = accountId === me;
      const [record, seasons, people, crowd] = await Promise.all([
        loadRecord(source, accountId, { isMe, refresh, onError: missing }),
        api.seasons().catch(missing),
        // Steam knows a new picture at once, and the service only when somebody asks it to look again.
        source
          .profiles([accountId], { live: isMe, fresh: isMe && refresh })
          .catch(() => source.profiles([accountId]))
          .catch(missing),
        publishedCrowd(),
      ]);
      const person = record?.isHidden ? null : people?.get(accountId);
      return (
        record &&
        profileOf(assets, {
          ...{ person: person ? { name: person.name, image: person.image } : null, seasons: seasons ?? [] },
          crowd: crowd ?? (crowdSample as Crowd),
          ...record,
        })
      );
    },
    async board({ matchId, accountId = myAccount() ?? 0 }) {
      const { assets } = state();
      if (!assets) return null;
      const missing = missingFor("board");
      const match = await others.endedMatch(matchId).catch(missing);
      if (!match) return null;
      const ids = match.players.flatMap((player) => player.accountId ?? []);
      // Names and ranks are extras: the numbers show up without them.
      const [people, badges] = await Promise.all([
        others.profiles(ids).catch(missing),
        others.badges(ids).catch(missing),
      ]);
      return boardOf(assets, match, { accountId, people, badges });
    },
    async players(text) {
      const { assets } = state();
      if (!assets) return null;
      // The text of the search stays out of the log.
      const missing = missingFor("players");
      const found = await others.findPlayers(text).catch(missing);
      if (!found) return null;
      const named = namedLike(text, found);
      // Without the ranks there is no order, so the search did not work.
      const badges = await others.badges(named.map(({ accountId }) => accountId)).catch(missing);
      return badges && playersOf(assets, named, badges);
    },
    async lobby() {
      const { assets, players, party, allies } = state();
      const me = myAccount();
      if (!assets || !me || (!players && party.length === 0)) return null;
      const ids = players ? players.flatMap(({ accountId }) => accountId ?? []) : [...party, ...allies];
      // Names and ranks are extras: the heroes show up without them.
      const missing = missingFor("lobby");
      const [people, badges] = await Promise.all([
        others.profiles(ids).catch(missing),
        others.badges(ids).catch(missing),
      ]);
      return lobbyOf(assets, { me, players, party, allies, people, badges });
    },
  };
}
