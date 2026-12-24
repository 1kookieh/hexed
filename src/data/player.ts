/** The matches and the rank of one player. */
import type { LastRank, PlayedMatch } from "../core/profile.ts";
import type { Api } from "./api.ts";
import { ApiError } from "./client.ts";

export interface PlayerRecord {
  matches: PlayedMatch[];
  at: number;
  rank: LastRank | null;
  /** The player asked the service to share nothing. */
  isHidden: boolean;
}

/** Null when the matches did not load. The rank is an extra. */
export async function loadRecord(
  api: Pick<Api, "played" | "rank">,
  accountId: number,
  { isMe, refresh, onError }: { isMe: boolean; refresh: boolean; onError(error: unknown): void },
): Promise<PlayerRecord | null> {
  let isHidden = false;
  const missing = (error: unknown): null => {
    // The answer for a protected account. Its owner still sees their own matches.
    if (!isMe && error instanceof ApiError && error.status === 403) isHidden = true;
    onError(error);
    return null;
  };
  const [played, rank] = await Promise.all([
    api.played(accountId, refresh && isMe).catch(missing),
    api.rank(accountId, refresh && isMe).catch(missing),
  ]);
  if (isHidden) return { matches: [], at: 0, rank: null, isHidden };
  return played && { ...played, rank, isHidden };
}
