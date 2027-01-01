# External facts

Gathered on 2026-12-23 from documentation and open projects. Rows C6, C7, M6 to M8, U1, A13, A14, E1, E2, P1 to P5 and S1 were added on 2026-12-24. API facts were checked with real calls and log facts with a copy of the local `console.log`. **Nothing has been tested inside the game.** Statuses: `to confirm`, `confirmed`, `changed`, `not confirmed`.

## API
| ID | Fact | Source | Status |
|---|---|---|---|
| A1 | Base `https://api.deadlock-api.com`, specification at `/openapi.json`. It is the same one that feeds Statlocker | deadlock-api.com, statlocker.gg/faq | confirmed; the link with Statlocker was not checked, 2026-12-23 |
| A2 | Badge = tier*10 + subrank from 1 to 6. 8 Oracle, 9 Phantom, 10 Ascendant, 11 Eternus | openapi, deadlock.wiki/Ranked_Mode | confirmed (`/v1/assets/ranks`), 2026-12-23 |
| A3 | `min_average_badge` filters by the average of the two teams | openapi | confirmed (openapi and consistent sample sizes), 2026-12-23 |
| A4 | The default User-Agent of some libraries receives 403 | deadlock-build-advisor | not confirmed: no 403 seen with several User-Agents, 2026-12-23 |
| A5 | 30-day queries can return 504; 14 days usually pass | deadlock-build-advisor | not confirmed: 30-day queries answered in 1 to 7 s; the 504 path stays covered by tests, 2026-12-23 |
| A6 | Following a new match through the live roster, per IP: 6 per hour without a key; 10 per 10 min and 50 per hour with a key. Every live query: 20 per minute | openapi | changed, only read in the specification, 2026-12-23 |
| A8 | `/v1/patches` is deprecated. `/v2/patches` returns title, date and HTML notes | openapi, real call | confirmed, 2026-12-23 |
| A9 | Statistics budget per IP: 26,000 MB per minute and 65,000 MB per hour of scanned data. Costs per call and the app's use of the limit: see `API.md`, "Limits and cost". The first estimate of the costs was wrong | openapi, response headers, real calls | confirmed, measured 2026-12-23 |
| A10 | `same_lane_filter` defaults to false in `item-stats` and to true in `hero-counter-stats` | openapi | confirmed in the specification, 2026-12-23 |
| A11 | Christmas and Street Brawl items also come with `shopable: true`. Their images are in `/items/seasonal/` and `/items/brawl/` | real call | confirmed, 2026-12-23 |
| A12 | There are 44 selectable heroes. Violet and Baba carry `in_development: true` and are played in normal matches | real call | confirmed, 2026-12-23 |
| A13 | `match-history` of a player gives the result in `player_match_outcome`: 1 win, 2 loss, 3 and above not counted, 0 an old match (then `match_result` is compared with `player_team`) | real call, 2026-12-24. Details in `API.md`, "Player profile" | confirmed for 1 and 2 with the test account. Not confirmed for 0 and for 3 and above |
| A14 | `/v1/players/steam` and `/v1/players/rank` take several account IDs in one call, as the Lobby uses them. Their limits and cost were not measured | app code (`src/data/api.ts`), 2026-12-24 | to confirm with real calls |
| A15 | `item-stats` refuses `min_average_badge` with `game_mode=street_brawl`: Street Brawl has no numbers by rank | real call | confirmed, 2026-12-30 |
| A7 | Blitz builds are published in the game's build browser, with "BLITZ.GG" in the name, and should appear in `/v1/builds` | blitz.gg/deadlock | confirmed: 13 builds with BLITZ.GG in the name for Haze, 2026-12-23 |

## Detection
| ID | Fact | Source | Status |
|---|---|---|---|
| D1 | There is no Game State Integration. `-condebug` makes the game write `game/citadel/console.log` | deadlock-stats, deadlock-build-advisor | confirmed with the local log, 2026-12-23 |
| D2 | `Lobby <n> for Match <id> created` and `destroyed` open and close the match. A connection drop only generates a new `Connected to` | deadlock-stats | confirmed for created and destroyed; the reconnection line was not observed, 2026-12-23 |
| D3 | `OnGameStateChanged: GameInProgress (7)` starts the clock, but the Hideout also writes this line | deadlock-build-advisor | confirmed: the Hideout uses map `dl_hideout`, matches use `start` and `dl_midtown`, 2026-12-23 |
| D4 | `[U:1:<id>]` carries the local account | deadlock-stats | confirmed, but only in the Hideout, 2026-12-23 |
| D5 | Hero model paths in the log do not prove who is in the match | deadlock-build-advisor | confirmed, 2026-12-23 |
| D6 | The log is recreated when the game opens | deadlock-stats | not confirmed, 2026-12-23 |
| D7 | Discord shows what a program sends to its local pipe: frames of opcode, length and JSON, `SET_ACTIVITY` with details, state, start, party, two pictures and up to two buttons. A picture may be any public https address. It takes 5 updates in 20 seconds. The program needs an application ID, which is public | `discord/discord-api-docs`, `developers/topics/rpc.mdx`, `developers/events/gateway-events.mdx` and `developers/developer-tools/game-sdk.mdx` | confirmed in the documentation, and by the real Discord with three examples, 2026-12-25: it takes the start in seconds, loads both pictures from their address, and answers with the party and the button |
| D8 | In the Hideout of this computer, the first `[Server] Loaded hero <number>/<hero>` after the map loads that is not a bot is the player. The bots are named before, in `Created bot <number>/`, and may load first. A change of hero writes it again with the same number. Bots have other numbers | `console.log` of the owner | confirmed in two sessions for the first line, and for five changes in one session, 2026-12-25, and with the bots first, 2026-12-26 |
| D9 | In the Hideout of a friend there is no `Loaded hero` line. ` VMDL Camera Pose Success! "models/<path>.vmdl"` names the model that the camera follows: the player, except for an instant when they come back to life, or somebody else in a match. The API gives the same path in `models.hero_select` | `console.log` of the owner, `/v1/assets/heroes` | confirmed in one session with a change from Seven to Mirage, 2026-12-26, and with Vyper on 2026-12-24. All 44 heroes have a path. Skins with a model of their own were not seen |

Extra details from the local log: UTF-8 with BOM, a few invalid bytes, CRLF, prefix `MM/DD HH:MM:SS `. Panorama lines carry `[PanoramaScript] ` before the text. The local hero and the game mode do not appear. The lobby opens 55 to 91 s before `GameInProgress`.

## Party
| ID | Fact | Source | Status |
|---|---|---|---|
| P1 | `CMsgGCToClientPartyEvent: { party_id event initiator_account_id }` with `k_eJoinedParty` and the local account, and `k_eLeftParty` with another account. These are the two lines the local log of 2026-12-23 has | local `console.log`, copy, 2026-12-23 | confirmed: one of each in that log |
| P2 | `k_ePlayerKicked` with `target_account_id`: the kicked account is the one that leaves. The parser reads it that way | app code (`src/core/logParser.ts`) | to confirm in game |
| P3 | A friend who joins the party after the local account gives a `k_eJoinedParty` line with the account of the friend. After accepting an invitation, the log only has the line of the local account, with no account of the others. `Hideout Lobby Connection State` goes from `NoLobby (0)` to `NoServer (1)`, `TryingToConnect (4)` and `Connected (5)` when the friend joins, not when the party is made. The shared Hideout runs on a server of Valve, and `Players: <n>` counts who is already there | real `console.log` of 2026-12-24 and 2026-12-26 | confirmed. That who loads first reads 1 is an inference from what the Discord of a friend showed: their log was not read |
| P4 | `[SOCache] CGCSOCacheUnsubscribedJob(owner=<Party:...>)` closes the party | app code (`src/core/logParser.ts`) | to confirm in game |
| P5 | The party panel of the interface (`citadel_party.xml`) has no account ID. The players who were already in the party when the local account joins are not written by the game | game files, checked 2026-12-24 | confirmed in the game files; the log behaviour was not seen beyond P1 |
| P6 | The picture of a party member is a `CitadelAvatarImage`, which only has `SetAccountID`: a script cannot read the account back. deadlock-api has no query for a party. Steam serves pictures of at most 184 px | game files and `client.dll`, API specification, 2026-12-24 | confirmed |
| P8 | `CitadelParty` is in `hud.vxml`, the page in which the script of the mod runs. Its layout has `LocalPlayer` apart from `PartyMembersList`, and the style names the states `Empty` and `Invited` of a `PartyMember` | `citadel_party.vxml`, `citadel_party.vcss` and `client.dll` of 6965, read only, 2026-12-26 | confirmed in the files. The code that fills it skips the account of the player, always draws five places, and gives each one `FullMember`, `Invited` or `Empty`. That a script reads it well: to confirm in game |
| P7 | In a real match with 1.6.0, the import of the mod ended with `done ok` for the first and the second build, and the live roster gave the 12 players in 2.3 s after one timeout | `console.log` and history of the owner, 2026-12-24 | confirmed |

## Steam
| ID | Fact | Source | Status |
|---|---|---|---|
| S1 | Steam is found in the registry (`HKCU` and `HKLM`), then in `Program Files (x86)\Steam`. Deadlock is found in the library list of Steam, then in the usual library folders of every drive. Found by itself in 76 ms | read-only check on the test computer, 2026-12-24 | confirmed on one computer; other computers not tested |

## Inventory
| ID | Fact | Source | Status |
|---|---|---|---|
| I1 | 9 slots during the lane phase and 12 at the end. An upgrade consumes its components | deadlock.wiki/Items | confirmed only in this secondary source, 2026-12-23 |
| I2 | At most 4 active items. The Christmas event adds one more, which Hexed ignores | deadlock.wiki/Items | confirmed only in this secondary source, 2026-12-23 |

## Build cache
| ID | Fact | Source | Status |
|---|---|---|---|
| C1 | `Steam/userdata/<account>/1422450/remote/cfg/cached_hero_builds.kv3` stores the local builds | deadlock-build-sync, deadlock-stats | confirmed with copies of three local caches (181 of 182 builds encode to identical bytes), 2026-12-23 |
| C2 | Binary KV3, version 5. The game wrote LZ4 until December 2026, and Zstandard since the patch of 2026-12-24. It was seen to read LZ4 too. Root with `LastUsedBuilds`, `Favorites`, `Unpublished`, `SavedLastUsed` | deadlock-stats | confirmed with copies of three local caches (181 of 182 builds encode to identical bytes), 2026-12-23 |
| C3 | Each item in `Unpublished` is a blob that wraps `CMsgHeroBuild` in field 1. Local IDs from 1 to 1000. The envelope also carries empty fields 2, 3 and 8 | deadlock-stats, deadlock-build-sync | confirmed with copies of three local caches (181 of 182 builds encode to identical bytes), 2026-12-23 |
| C4 | A build inserted with the game closed appears in "My Builds" when the game opens. With the game open, it does not appear and is lost | deadlock-stats, test of 2026-12-16 | to confirm |
| C5 | The file is in a folder synced by Steam Cloud, which may replace the local version | morrowshore.com | to confirm |
| C6 | The game reads `cached_hero_builds.kv3` only at startup, and writes it back from its own state when it closes. A build written while the game is open is not read until the next start | deadlock-stats `ARCHITECTURE.md` (in German, test of 2026-12-16). Checked 2026-12-24 | from references, not confirmed in game. The GameTracking `DumpSource2/commands.txt` has no build cache entry |
| C7 | The game reads the file about 4 seconds after it opens | test note, 2026-12-24. Not in the sources of C6 | to confirm in game |
| C8 | `cfg/valve_builds.kv3` inside `pak01_dir.vpk` lists Valve's built-in default build IDs per hero (`1001`–`1046`, 46 builds for 44 heroes; Abrams and Dynamo have two each). Deadlock writes those IDs into `LastUsedBuilds` for heroes without a user-selected build, and some of those IDs collide with community published builds of other heroes (e.g. `1041` is Violet's default and a Yamato published build). `SavedLastUsed` caches snapshots of previously played builds | installed `pak01_dir.vpk`, `cached_hero_builds.kv3` of the owner, and `/v1/builds` API | confirmed, 2027-01-01 |

## Build code
| ID | Fact | Source | Status |
|---|---|---|---|
| B1 | The paste button accepts `base64(zstd(CMsgHeroBuild))`; uncompressed zstd blocks work | deadlock-stats, deadlock-build-advisor | to confirm |
| B2 | Schema in `Protobufs/citadel_gcmessages_common.proto` | SteamDatabase/GameTracking-Deadlock | confirmed: real builds survive the round trip, 2026-12-23 |
| B3 | `hero_build_id` equal to 0 is rejected. There are reports of silent discarding without fields 1, 3, 4, 9 and 13 | the two projects differ in the detail | to confirm |
| B4 | A category without `width` and `height` hides the items | deadlock-build-advisor | not confirmed; builds with and without height exist. Hexed always writes both, 2026-12-23 |
| B5 | Names such as `#Citadel_HeroBuilds_EarlyGame`, `MidGame` and `LateGame` are translated by the game | deadlock-shuffle | confirmed that published and local builds use these names, 2026-12-23 |
| B6 | A build that the game pasted from a code is saved with `origin_build_id` equal to the ID inside the code (1 for Hexed), and without the description | the file of the owner, read after matches with the mod | confirmed on one computer, 2026-12-24 |

## Auto-buy
| ID | Fact | Source | Status |
|---|---|---|---|
| A1 | The game can queue a build at the start ("Auto-queue build at game start") and buy the next item of the queue near the shop ("Auto-purchase items") | game texts, `citadel_main_english` | confirmed in the texts, 2026-12-23. Behaviour to confirm in the game |
| A2 | Optional categories do not enter the queue | game texts | confirmed in the texts, 2026-12-23. Behaviour to confirm in the game |
| A3 | An item bought through the queue is imbued on the ability set in the build (`imbue_target_ability_id`) | game texts | confirmed in the texts, 2026-12-23. Behaviour to confirm in the game |
| A4 | `sell_priority`, 0 to 100, decides what auto-buy sells first when the slots are full | game texts | confirmed in the texts, 2026-12-23. Not used |
| A5 | The queue follows the order of the categories and of the items in them | assumption | to confirm |
| A6 | An upgrade costs its price minus the price of its component | hiddenking.gg/guides/soul-economy, 2026-11-04 | confirmed by one guide, 2026-12-30 |

## Mod
| ID | Fact | Source | Status |
|---|---|---|---|
| M1 | VPK in `game/citadel/addons/pakNN_dir.vpk`, with the line `Game citadel/addons` in `SearchPaths` of `gameinfo.gi`. Game updates remove the line | deadlock-stats | confirmed that the line exists locally; removal by an update was not observed, 2026-12-23 |
| M2 | Changing other lines of `gameinfo.gi` may block matchmaking | deadlock-stats, divineskins.gg | to confirm |
| M3 | Panorama has no network or files; it reads the clipboard via `TextEntryInsertFromClipboard` and writes to `console.log` | deadlock-stats | to confirm |
| M4 | The top scoreboard shows the heroes seconds after the start, in the client's language. Your own team is the one with the `LocalPlayer` class | deadlock-stats | to confirm |
| M5 | Valve has not published rules about mods | divineskins.gg, 2026-10-29 | to confirm |
| M6 | The game loads only the `pakNN_dir.vpk` files right in `citadel/addons`. Subfolders and other names are not loaded, which is how mod managers turn a mod off | deadlock-stats (M1), the app's reading of the folder (`src/game/mod.ts`), 2026-12-24 | to confirm in game |
| M7 | The shop page `panorama/layout/citadel_shop_mods_build.vxml_c` sits in `pak01_dir.vpk`. Two loaded packages that replace it cannot both work | the app's check of the local `pak01_dir.vpk` (`shopPage` in `src/game/mod.ts`), 2026-12-24. The reason for the conflict is an inference | to confirm in game |
| M8 | `gameinfo.gi` without a `Mod` or `Write` key uses the first `Game` path for it. With an addons folder first, Deadlock stops at the start with "Unable to read default keybinding configuration (user_keys_default)". The file of Valve has neither key since the update of 2026-09-29 | rules 3 and 4 in the comment of `gameinfo.gi`; Slush97/grimoire, pull request 415 (a report from a player, and the fix); deadlock-mod-manager and the community guides add the four lines | confirmed in the sources; not tested in the game |
| M9 | The page of the shop that Hexed replaces was the same up to version 6957 (CRC `b4146041`). Version 6959 of 2026-12-24 adds `trusted="false"` to the name of the build (CRC `db69dca7`). Every ID, class and event that the script uses is still there. The Broker panel, `hud.vxml` and the names of the event did not change from 6956 to 6959. Version 6960 of 2026-12-25 changes only the Hideout: the page has the same CRC, the Broker panels are the same, and no hero or item changed. Versions 6961, 6962 and 6965 of 2026-12-25 change no page that Hexed uses: the installed 6965 has the same CRC. 6965 brings a message in the first minute that the stall of the Broker is closed, until 2026-12-29, and the 44 heroes and 851 items of the API are the same | installed games 6957, 6959 and 6960, read only; SteamDatabase/GameTracking-Deadlock, commits `c9f8e79ab9`, `3545d6e487` and `7710b45d09` | confirmed, 2026-12-25 |
| M10 | At the start the game reads `cached_hero_builds.kv3` and writes it back at once. With no change by the player, the file stays the same, byte for byte, also after the game closes | real game opened to its title screen, 2026-12-24 | confirmed for that case |
| M11 | The Broker offers his items on `CitadelItemDraftPanel`, `id="ItemDraft"` in `hud.vxml`, next to `TopBar`. Each card is a `CitadelItemDraftOption` with the class `DraftOption`, the ID `DraftOption1` to `DraftOption3` and the name in the label `ItemName`. `popup_christmas_broker` is in the package, but nothing opens it | screenshot of a real match, layouts and `client.dll` of 2026-12-24, read only | confirmed on screen and in the files; that a script reads the name is to confirm in game |
| M12 | The names of the event items are in `resource/localization/citadel_christmas_items`, in every language of the game | game files of 2026-12-24, read only | confirmed |
| M13 | The Broker is out of the game. The API has more than a million picks of his items from 11:30 to 15:30 UTC of 2026-12-25, and none from 23:30 UTC on. It still lists his items | `item-stats` with `corrupted_items=only` in windows of 4 hours, 2026-12-26; the owner | confirmed |
| M14 | The names of the items of the shop and of the 17 legendaries are in `resource/localization/citadel_gc_mod_names`, in every language of the game | game files, read only | confirmed, 2026-12-30 |
| M15 | Whether an "Enhanced" card of the draft keeps the plain name of the item in `ItemName` | none | to confirm in the game |
| M16 | The top scoreboard has a label `SoulsValue` with the souls of each player of both teams, hidden only in Street Brawl | `panorama/layout/citadel_hud_top_bar_player`, game files, read only | confirmed, 2026-12-30 |
| M17 | How `SoulsValue` writes the number ("12.3k" or "12,345") | real bot match `console.log`, 2027-01-01 | confirmed: `souls 20:3500,14:7500,...,80:12000,...` read all 12 heroes at minute 10 |
| M18 | Refines M3: a mod reaches the network through the browser inside the game. A hidden `CitadelHTMLPanel` opens a page, and the page answers through its title (event `HTMLTitle`, up to about 4,096 characters each) | script of the mod Build Gem, read in an installed copy, and its lines in a real `console.log` with live data in 3 to 7 s | confirmed for a page on the internet, 2026-12-30. Not known: a page on `127.0.0.1`, and an import with the store closed |
| M19 | The mod reads the 12 heroes on the scoreboard while the map loads, 32 s before `PreGameWait` and 67 s before the clock starts. The store page of the game is made again 4 s after `PreGameWait`, when the hero is in the map | `console.log` of a match of the owner on 2.2.2, 2026-12-30 | confirmed in one match |
| M20 | The scoreboard marks the cards of the lane of the player with the class `IsInLocalPlayerLane`, and the style of the game has a color for enemies with it | `citadel_hud_top_bar.vcss` and the names in `client.dll`, files on the disk, read only | the class is confirmed, 2026-12-30. That enemies get it before the clock starts, and that it is the assigned lane: to confirm in the game |
| M21 | Whether the store events (list, edit, paste, save) work with the store closed | real bot matches `console.log` (`Rat King` and `Ivy`), 2027-01-01 | failed twice with `open=false` (`done early failed: the build is not in the list`): `FavoriteBuildList` stays empty while the store is closed |
| M22 | Each enemy Walker that a team destroys opens one more item slot for all six players, three in all | deadlock.wiki/Extra_Slots (2026-12-11), deadlockbible.com | confirmed by two sources, 2026-12-30 |
| M23 | A dead trooper leaves an orb that floats up. A shot at it secures its souls, or takes them from the other team. Dying takes longer as the match goes on: 8 s at 5 min, 38 s at 20, 70 s at 30 | deadlock.wiki/Souls and /Death (2026-12-20, 2026-11-30) | confirmed, 2026-12-30 |
| M24 | The official words of each language are in loose files, `game/citadel/resource/localization/<set>/<set>_<language>.txt`: Walker is Andador, Wanderer, Sentinelle, Kroczyciel, Шагоход, 机甲 | installed game, read only | confirmed, 2026-12-30 |
| M25 | A card of the Street Brawl draft has the class `isEnhanced` or `isRare`. A rare item is a normal item of the next tier (`normal_mod_tier`, `rare_mod_tier`), and an enhanced one keeps the ID of the normal item | `citadel_item_draft_panel.vcss_c`, `generic-data` and `item-stats` of deadlock-api, 2026-12-31 | confirmed in the files, not seen in a match |
| M26 | The game does not mark the next ability of the selected build (`build_suggestion`) in Street Brawl. The style has no rule against it | seen by the owner in a match on 2026-12-31, and the log of another mod | confirmed in the game |
| M27 | First times in a match: small camps 2:00, boxes and statues 3:00, medium camps and bridge buffs 5:00, large camps and Sinner's Sacrifice 8:00. Bridge buffs come every 5:00, the others some time after they are cleared. The crates of the Bell Tower and the Sunken Plaza come at 5:00 and the first rift between 10:00 and 12:00 | `misc-entities` of deadlock-api (`initial_spawn_time`, `initial_spawn_delay_in_seconds`), 2026-12-31. The plaza and the rift only from deadlockvault.net and deadlockitembuilder.com | confirmed in the data, the last two only in sites |
| M28 | The cards of the top bar have `AbilityButton4` with `cooldown_timer` and `UltimateUnlocked` / `UltimateCooldownReady`. Deadlock's `client.dll` also exposes a Panorama dialog variable `{i:ult_cooldown}` on each card (unused by Valve's unmodded XML, used by HUD++ via `<Label text="{i:ult_cooldown}" />`) | `pak01_dir.vpk`, `client.dll`, `HUD++`, and real bot match `console.log`, 2027-01-01 | confirmed: `AbilityButton4` returned `ults own unread 0/1` and `ults enemy unread 0/5` even with Tab open (`open=1`), while `{i:ult_cooldown}` carries live seconds for both teams |
| M29 | In Street Brawl all four abilities are open from the start (`Tier0` without `not_trained`). `ability-order-tree` has at most 12 steps there, 3 for each ability, against 16 and 4 in the normal mode | real log of a custom match (`taken=1111` before the first point) and 47 answers of deadlock-api, 2026-12-31 | confirmed |
| M30 | The minimap (`minimap_persp`, `canvas`) draws the rift as `.map_button.capture_point`, with `koth_warning` before it opens, and the urn as `idol_spawn`, `idol_dropping`, `idol_return_friendly` and `idol_return_enemy`. The meter of the rift is `KothCashInMeter`, with `koth_enabled` | layouts, styles, and real bot match `console.log`, 2027-01-01 | `rift=01` (`KothCashInMeter` `koth_enabled`) confirmed at 12:55 (`at=775`); urn marks still to confirm when urn spawns |
| M31 | The urn comes at 10:00 and then every 5:00. The next rift comes 6 to 8 minutes after the last one | deadlockvault.net, deadlockitembuilder.com, lockbuilds.com | only in sites |
| M32 | `PlayerAbilitiesContainer`, with the four ability icons, is in the card of every player of both teams. Its parent has opacity 0 until `wants_scoreboard` | layout and styles of the game, 2026-12-31 | the number on the icon of an enemy is to confirm in the game |

## Updates
| ID | Fact | Source | Status |
|---|---|---|---|
| U1 | The installed app reads `latest.yml` from the newest published GitHub release of `1kookieh/hexed`. A draft release is not published, so no one receives it | `electron-builder.yml` (`publish`), `.github/workflows/release.yml` (`--draft`), 2026-12-24 | to confirm: not tested against a real release |

## Electron
| ID | Fact | Source | Status |
|---|---|---|---|
| E1 | `app.disableHardwareAcceleration()` can be called only before the app is ready. Electron 45.8.2 | `node_modules/electron/electron.d.ts` (the typings), 2026-12-24 | confirmed in the typings; the effect in the game is not tested |
| E2 | With "Hardware acceleration" off, "Restart now" closes the app and opens it again by itself. The page is then drawn by "Microsoft Basic Render Driver", not by the graphics card. Turning it on again shows "Restart now" | test of the packaged app, with a temporary data folder, 2026-12-24 | confirmed in the packaged app; not tested in the game |

## Reference projects
| Project | License | Use |
|---|---|---|
| sxndmxn/deadlock-build-sync | MIT | build cache (`packages/steam`) and statistical method (`docs/build-method.md`) |
| PharellJay/deadlock-stats | GPL-3.0 | detection, mod and full flow (`ARCHITECTURE.md`, in German) |
| guicfreitas/deadlock-build-advisor | all rights reserved | read-only access to the technical notes |
