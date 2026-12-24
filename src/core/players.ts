/** Players that a search by name found, the best rank first. */
import { type RankView, rankView } from "./lobby.ts";
import type { Assets, Author } from "./types.ts";

export interface FoundPlayer extends Author {
  accountId: number;
  /** Matches in the last 30 days. It tells apart people with the same name. */
  matches: number;
}

export type PlayerView = FoundPlayer & { rank: RankView | null };

/** SteamID64 of the account 0. */
const FIRST_STEAM_ID = 76561197960265728n;
const MAX_ACCOUNT = 4_294_967_295n;

/** The account behind an account number, a SteamID64, or the address of a profile with one. Null for a name. */
export function accountIn(text: string): number | null {
  const digits = /^(?:(?:https?:\/\/)?steamcommunity\.com\/profiles\/)?(\d{1,17})\/?$/i.exec(text.trim())?.[1];
  if (!digits) return null;
  const id = BigInt(digits);
  const account = id >= FIRST_STEAM_ID ? id - FIRST_STEAM_ID : id;
  return account > 0n && account <= MAX_ACCOUNT ? Number(account) : null;
}

const plain = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The API also answers with names that only look like the text. They stay out, unless nobody has it in the name. */
export function namedLike(text: string, found: readonly FoundPlayer[]): readonly FoundPlayer[] {
  const account = accountIn(text);
  const wanted = plain(text.trim());
  const named = found.filter(({ accountId, name }) => accountId === account || plain(name).includes(wanted));
  return named.length > 0 ? named : found;
}

/** By rank. In the same rank, the most active first, and then the smaller account. */
export function playersOf(
  assets: Assets,
  found: readonly FoundPlayer[],
  badges: ReadonlyMap<number, number>,
): PlayerView[] {
  const badge = ({ accountId }: FoundPlayer): number => badges.get(accountId) ?? 0;
  return found
    .toSorted((a, b) => badge(b) - badge(a) || b.matches - a.matches || a.accountId - b.accountId)
    .map((player) => ({ ...player, rank: rankView(assets, badge(player)) }));
}
