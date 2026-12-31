# deadlock-api

Single source of statistics and builds. Confirm parameters and responses in `/openapi.json`.

| Endpoint | Use | Local cache |
|---|---|---|
| `/v1/assets/heroes?only_active=true` | playable heroes. `hideout_rich_presence` is the text of the Hideout for Discord; one of the 44 heroes has none | 24 h |
| `/v1/assets/items` | items, cost, category, components. `tooltip_sections` and `properties` make the description (`src/core/itemText.ts`), asked in a second call that is kept apart (`words`) | 24 h |
| `/v1/assets/ranks` | names and badges | 24 h |
| `/v2/patches` | patch notes; the last balance patch starts the period. The name of a patch is the title of one of its notes without the date (`patchName`). Most have none. Also the latest changes of a hero: the lines "- Hero: Skill - change" (`heroPatches`), matched with the English names of `/v1/assets/heroes` and `/v1/assets/items`. In non-English languages, Hexed also reads Valve's localized Steam announcements (`store.steampowered.com/events/ajaxgetpartnereventspageable`, `clan_accountid=45164767`) and aligns each line to the English note (`localizedHeroPatches`), falling back to English when Steam is unreachable or a patch has no translation. A note that is only a preview of a page is left out | 1 h |
| `/v1/analytics/hero-build-stats` | wins and matches per published build | 6 h |
| `/v1/builds` | build content: categories, items, notes, ability order. Filters `build_id`, `hero_id`, `search_name`, `only_latest` | 6 h |
| `/v1/analytics/item-stats` | result per item. `bucket=hero` returns all heroes in one call. Filters `hero_id`, `enemy_hero_ids`, `same_lane_filter`, `min_bought_at_s`, `max_bought_at_s`. `include_item_ids` keeps the matches of the players who also bought that item | 6 h |
| `/v1/analytics/item-wpa-stats` | effect of each item on the chance to win | 6 h |
| `/v1/analytics/scoreboards/players` | mains of a hero: `hero_id`, `sort_by=matches`, `min_matches` | 6 h |
| `/v1/analytics/player-performance-curve` | average souls of a hero per minute, with `resolution=0` | 6 h |
| `/v1/analytics/game-stats` | average match length | 6 h |
| `/v1/analytics/ability-order-tree` | ability order, with `hero_build_id`, or `include_item_ids` for the players who bought that item | 6 h |
| `/v1/analytics/hero-counter-stats` | matchups between heroes | 6 h |
| `/v1/matches/demo/live/query` | live roster (SSE): teams, heroes and the accounts of the players. Used by the Lobby too. A second query, once for each match and only for Discord, reads its mode from `CCitadelGameRulesProxy`: `m_eMatchMode` 1 unranked and 4 ranked, `m_eGameMode` 1 normal and 4 Street Brawl, as the bytes of the number in hexadecimal | session, not on disk |
| `/v1/players/steam-search` | players by name or account, for the search at the top. 100 at most, only with 5 matches or more in 30 days when it is a name | 5 min |
| `/v1/players/{account_id}/match-history` | matches of one player, for the Profile. The normal mode, unranked or ranked, and Street Brawl | 5 min |
| `/v1/matches/{match_id}/metadata` | scoreboard of one match, for the history. 1.2 MB, 5 KB of the read budget. Healing is `player_healing` plus `player_barriering`, and the items at the end are the ones with `sold_time_s` 0 | 24 h, only in memory |
| `/v1/players/{account_id}/rank` | badge and progress of one player, for the Profile | 5 min |
| `/v1/assets/ranked-seasons` | seasons, and the points that each division takes | 24 h |
| `/v1/players/rank?account_ids=` | current badges of several players, for the Lobby. Players without a badge are left out | 5 min |
| `/v1/players/steam?account_ids=` | name, picture and Steam friends of players, for the Lobby. Sent sorted | 72 h |

## Common filters
`game_mode=normal`, `min_average_badge=81` or `91`, `min_unix_timestamp` set to the later of the start of the balance patch and 30 days ago. Always send `same_lane_filter`: its default changes between endpoints.

**Balance patch**: patch notes with at least `MAJOR_PATCH_CHANGES` lines that change a number, and not about Street Brawl. Small fixes do not restart the period.

**Purchasable items**: `shopable` and not `disabled`, except images in `/items/seasonal/` and `/items/brawl/`.

**Street Brawl**: `item-stats` with `game_mode=street_brawl`, `bucket=hero` and `min_matches=1` returns what players took in the drafts, for every hero in one call. It refuses `min_average_badge`, so the numbers are of all ranks. An enhanced item has the ID of the normal one: `enhanced_items=only` gives its rows, and that question reads about 2,200 MB (2026-12-31). The app takes them away from the first answer instead of asking for `exclude`. `ability-order-tree` with the same `game_mode` gives the ability points, about 13 MB for each hero. Seven days read about 175 MB and answer in 3 s with 1.8 MB (2026-12-30). Kept for 6 hours (`DAILY_TTL`), so at most four calls a day. The daily run publishes both answers with the files of rank 81 (`publishedRank`), because they have no rank. `hero-stats` takes the same `game_mode`. A match has 8 heroes: 4,788,045 rows for 599,067 matches in the week to 2026-12-30.

**Broker**: `item-stats` with `corrupted_items=only` and `min_matches=1` returns the items that players took from the Broker, one row per pick. `bucket=hero` covers all heroes in one call: 509 MB for all ranks, 349 MB from Oracle, 30 MB from Eternus, with two days of event (2026-12-24). The app asks for the last 7 days once a day, and for another rank only when the player opens it. `/v1/assets/items` lists these items as shopable, with a picture under `/items/seasonal/`, and with the class name as the name, so the names come from the files of the game.

**Mains**: `item-stats`, `hero-stats` and `hero-build-stats` accept `account_ids` with 500 IDs in the URL (about 5,200 characters). `player-performance-curve` with that filter answers 504. The IDs are public, stay only in memory and in the disk cache of the player and lobby lists, and never go to logs, fixtures or screens.

**Player profile.** The Profile screen reads the three player endpoints above. Filters: `game_mode` 1 with `match_mode` 1 (unranked) or 4 (ranked), and `game_mode` 4 (Street Brawl, `match_mode` 1, 8 players; checked with real rows on 2026-12-31). Other matches are left out.
- Win or loss: `player_match_outcome` 1 is a win and 2 is a loss. 3 and above do not count. 0 is an old match: then the app compares `match_result` with `player_team`.
- **Player search.** The API sorts by how much the name looks like the text, so the first 100 are not all the players with a common name. Nobody found is a 404. The ranks come from one call for all of them, and each account counts as one of the 100,000 per hour. Measured on 2026-12-24: 0.5 to 0.9 s with the ranks. The text goes only to deadlock-api, and never to the log.
- The account ID goes only to deadlock-api. It is not written to logs, fixtures, docs or screens.
- The Lobby sends the accounts of the 12 players of a match, or of the party, to the same API (`/v1/players/steam` and `/v1/players/rank`). It is the same rule: no log, no history, and the answers stay in memory until the app closes. The search and the pages of other players do the same. Cost of these calls: not measured yet.
- `force_refetch=true` on the match history makes the API ask Steam. It takes 1 request per hour and IP, then answers 429. Hexed sends it only for Refresh, and falls back to the plain call. A 429 on a path outside the statistics budget does not stop the statistics.
- `last_match.player_rank_final_flat_progress` counts the points of the whole ladder. `rank_info` of the season has the points of each division. Checked on 2026-12-24 with two accounts: badge 71 with 39,960 is 960 of 1,000, and badge 52 with 27,000 is 0.
- Cost, checked on 2026-12-24: about 0.5 MB of the read budget, and an answer of 2.6 MB for a player with 4,323 matches.
- Not tested in the game. Calculation: `CALCULATION.md`, "Profile numbers".

## Live roster
Used for the Lobby as well as for the teams. The query runs from 30 s after the match is found without the mod, and from 45 s after the clock with it. It stops at 480 s after the clock, and each query waits at most 60 s. Where it is called, and why, is in `ARCHITECTURE.md`, "Lobby flow". Account IDs are the Steam ID minus 76561197960265728. Not tested in the game.

```sql
SELECT "m_steamID", "m_iTeamNum", "m_PlayerDataGlobal__m_nHeroID", "m_nAssignedLane"
FROM CCitadelPlayerController
```
The server sends one row per player on each update: close the connection as soon as all 12 have a hero. Bots have `m_steamID` 0. A match that has not started yet returns an error: retry with increasing intervals.

## Limits and cost
Measured on 2026-12-23 with real calls, badge 81 and up, 27 days, unless noted.

**Limits, per IP.** The statistics endpoints share two sliding windows: 26,000 MB per minute and 65,000 MB per hour. With a key: 104,000 and 520,000. A request is admitted while any budget is left. At most 16 requests may run at once; more gives 429 with `Retry-After: 1`. The client sends 8. Responses stay cached on the server for 1 h, so repeating the same URL costs little.

**Cost of a call** is the compressed megabytes that it read: header `x-ch-read-compressed-bytes` divided by 1e6.
- The `ratelimit-*` headers only show the tighter window, usually the minute. The app counts the hour itself.
- `/v1/builds`, `/v1/assets` and patches do not count.
- `cf-cache-status: HIT` costs nothing. Its limit headers belong to whoever asked first, so the app ignores them.

| Call | Cost (MB) | Note |
|---|---|---|
| `hero-stats` | 26 | |
| `item-stats`, `bucket=hero` | 850 | all heroes in one call |
| `hero-build-stats`, all heroes | 88 to 114 | |
| the builds that took off: `hero-build-stats` and `hero-stats` for 30, 7 and 2 days | 139 | once a day for everybody, in the run of Oracle. The marks also ask for `item-stats` with `bucket=hero` for 7 days and for the month before the last one, below the 850 of the first line each |
| `item-wpa-stats` | 398 | |
| `hero-counter-stats` | 133 to 156 | all heroes in one call |
| `item-stats`, `hero_id` and `bucket=enemy_hero` | 23 to 47 | one hero against the enemies. The app uses this |
| `item-stats`, `bucket=hero` and `enemy_hero_ids` | 2,339 per enemy | 103,000 for all heroes. This used up the limit on 2026-12-23 |
| `player-performance-curve`, one hero | 121 to 168 | the last 7 days cost 40, but they moved items in 9 of 68 bases, so the app asks for the whole period |
| `scoreboards/players` | 2 to 8 | without `account_ids`, up to 10,000 players |
| `scoreboards/players`, with `account_ids` | 60 to 206 | not used: the app counts the mains in the list of everybody. Measured on 2026-12-25 with 150 to 500 accounts |
| `hero-stats`, with `account_ids` | 660 to 746 | replaced by the scoreboard: the sum of matches is the same (23,380 and 860) |
| `hero-build-stats`, with `account_ids` | 186 | |
| `item-stats`, with `account_ids` | 292 to 482 | 379 to 340 and 482 to 439 from Oracle 3 up instead of Oracle 1, so a higher rank saves only a tenth |
| `item-stats`, `hero_build_id` for everybody | 5 to 44 | |
| `ability-order-tree`, `hero_build_id` for everybody | 25 | the app uses this, one call per hero |
| `ability-order-tree`, with `account_ids` | 329 to 434 | not used. For 43 heroes and builds, the mains and everybody gave the same order |

The cheap form (`hero_id` and `bucket=enemy_hero`) and the old form (`bucket=hero` with `enemy_hero_ids`) gave the same numbers: 122 items compared, 0 differences.

**How the app stays inside the limit.** Not tested in the game: this is API behaviour only.
- The project publishes the daily bases once a day, for the six ranks that the app offers, from Ritualist up (`.github/workflows/builds.yml`, `src/data/published.ts`). They come first. Without them, or for another rank, the installation calls the API directly, with the limit of its own network. There is no server and no shared key.
- Measured on 2026-12-31, one run of a rank reads 21 GB (Eternus), 35 GB (Ascendant), 37 to 40 GB (Phantom) and up to 53 GB (Oracle). Emissary and Ritualist are estimated at 67 and 82 GB, from one `item-stats` call at each rank, so they wait for the next hour. All the ranks go online together, when the slowest one ends.
- The daily run waits and goes on when the hourly limit stops it, at any step. A rank that still fails keeps the files of its last run online, and the app ignores them after `PUBLISHED_KEEP_MS`.
- The daily run starts up to `DAILY_SPREAD_MIN` minutes later on each computer, so they do not all ask at once.
- `src/data/budget.ts` books the expected cost of each call before it is sent, then settles it with the real cost. It keeps the spend of the last hour in `budget.json`, in the cache folder. The CLI keeps it in `.cache/budget.json`.
- A call that was never made costs `UNKNOWN_COST` (500 MB) until its answer tells the real cost.
- `src/data/client.ts` uses only a `share` of each limit. `API_SHARE` (0.85) is the share for everything. `API_DAILY_SHARE` (0.75) is the share of the daily run in the app, so there is always room for a match. The CLI uses `API_SHARE`, and all of it for `publish`, which runs on a computer of GitHub without matches.
- When less than 10% of a window is left, the client waits for its reset.
- A call waits for room for up to 90 s. A longer wait fails, and the caller tries again later.
- Constants are in `src/core/config.ts`.
- Statistics stay on the disk for 30 h (`STATS_TTL` in `src/data/api.ts`). The daily run renews what is older than 6 h (`DAILY_TTL`), and matches and hero pages read the same answers for the rest of the day. The souls curve keeps 72 h (`SLOW_TTL`).
- Purchases and the totals they are divided by always come from the same run. When the daily run cannot renew a statistic, it fails instead of using the old answer, and the hero keeps its previous base. When a run stopped halfway, a match asks again for whatever is more than 6 h older than the rest (`sameRun`).
- After a normal run, matches and hero pages ask for nothing. The exception is a match with fewer than `MIN_MATCHUP_MATCHES` matches against an enemy, usual in the first days of a patch. It widens to 30 days, about 2,500 MB the first time each day, out of the share that the daily run leaves free.
- A call that never reached the database costs nothing in the count: no network, or a 429. A timeout and a 504 keep their estimate, and neither is repeated. An answer that breaks off costs what its header says.
- After a 429, a 5xx other than 504, or without a network, a hero waits for the next try. It never gets a base from a lower rank or without its mains for that reason.
- Two processes can share the file: each one adds what the other wrote.
- The daily run gets part of the heroes done. The rest go to `todo` and continue 30 minutes later (`RETRY_MS.bases`). Rounds that bring nothing new wait longer, up to 2 h. Each hero keeps its bases from before until then.

## Sources we do not use
- **Statlocker**: its own API requires an approved key and covers matches and profiles, not builds. Its raw data already comes from the deadlock-api.
- **Blitz site and app**: no public API. Its builds come in through those published in the game (`search_name=BLITZ.GG`), with the same result and without depending on scraping, which breaks with every site change.
