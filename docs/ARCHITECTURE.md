# Architecture

Nothing here was tested in the real game unless a line says so.

## Why app and mod
The app calculates, but the open game only accepts a build through the store's paste button. The mod triggers that button, but has no network or file access. Together, they remove the need for clicks.

| Piece | Responsibility |
|---|---|
| App | data, calculation, detection, base installation, interface, history |
| Panorama mod | read the heroes on the top scoreboard, paste and save the match build |

## Two paths to the game
```text
BASES (game closed)
deadlock-api -> calculation -> bases of all heroes -> cached_hero_builds.kv3 -> "My Builds"

MATCH (game open, with the mod)
console.log -> match detected -> hero + 6 enemies -> calculation
  -> clipboard -> mod pastes and saves in the store
  -> until 2 minutes: lane known -> the build again, offered only with other items
  -> from minute 10, every 5 minutes: souls on the scoreboard -> an enemy far ahead -> the build again, once per enemy

MATCH (game open, without the mod)
console.log -> match detected -> hero + 6 enemies -> calculation
  -> clipboard, by the app, when the team is complete -> the player pastes and saves -> fixed build
```

The bases never wait for the mod: the game reads its file once, at startup (`FACTS.md`, C6), so they are written with the game closed. See `IMPORT.md`.

## Base flow
Triggered once a day at 04:00 local time, when few people play and the computer is free. If the computer was off, it runs once at the first start of the app after that. Opening the app again reads `bases.json` and calls nothing. Nothing here touches a Match build that already exists: only the start of a match changes it, and only for the hero being played.
1. Update data with queue and cache. The run leaves part of the API's hourly budget for a match, and goes on when the budget returns (see `API.md`, "Limits and cost").
2. Calculate the bases of all heroes.
3. If `deadlock.exe` is open, keep the installation pending until it closes.
4. Install according to `IMPORT.md`. If nothing changed, do not write.

## Match flow
State machine, one instance per match ID:
```text
idle -> found -> roster -> calculating -> ready -> imported -> ended
                   \-> partial (time expired)   -/
```
1. **found**: the log carries the match ID.
2. **roster**: hero and enemies via the mod; without the mod, via the API. Limit of 90 s with the mod and 180 s without. The live query that also gives the players' accounts is in "Lobby flow".
3. **calculating**: base of the hero plus adjustments. The data per hero and enemy pair is fetched here, in parallel, with cache; target of up to 10 s.
4. **ready**: the app waits for the mod's request, which happens on the first opening of the store. Without the mod, the build goes to the clipboard at this point, if the team is complete (`IMPORT.md`, "Without the mod").
5. **imported**: frozen. For a hero with several styles, the app counts the builds that the game took (`placed`), and the next build is then offered to the game, up to the last one. The match is frozen from that point. If the partial roster is completed before importing, it recalculates; after that, only through the "Calculate again" button.
6. **ended**: saves to history and returns to **idle**.

**Restored match.** When the app restarts or the game log is read again in the middle of a match, the history gives back its build. A replayed answer from the log that is older than the build is ignored, because it speaks of the one that was replaced. Not tested in the game.

## Profile flow
The Profile screen and the summary on Match read three player endpoints through the client, with a cache of 5 minutes (see `API.md`, "Player profile"). `src/core/profile.ts` makes the list and the rank, and `src/core/record.ts` the numbers of the matches that the filters leave. The screens use `record.ts` directly, so it imports nothing that needs Node. The account ID goes only to deadlock-api. The answers stay in the disk cache under `cache/`, as every other API answer.

## Lobby flow
The Lobby screen (`INTERFACE.md`, "Lobby") has two sources. Its logic is in `src/core/lobby.ts`, and the handler is in `src/main/lookups.ts`.
- **In a match**, the players come from one live query of the broadcast for each match (`liveRoster` in `src/data/live.ts`). It is the same query that gives the teams without the mod, and it runs with the mod too. Timing (`src/main/orchestrator.ts`):
  - without the mod: from 30 s after the match is found;
  - with the mod: from 45 s after the clock. The clock is the start of the match, or 120 s after it is found when the log has no clock line.
  - The query stops once the 12 players are known. It is tried again after 30 s when it fails (`RETRY_MS.live`), until 480 s after the clock. A query waits at most 60 s.
  - A match that is not known to the query yet answers with an error, and the app tries again.
  - Without a key the app asks for 6 new matches per hour (`FACTS.md`, A6). Whether a failed query uses up that count was not checked.
- **Names, pictures, friends and ranks** come from `/v1/players/steam` and `/v1/players/rank`, with the accounts of the 12 players, or of the party. Both are kept in memory, for 72 h (names and friends) and 5 min (rank). A failure leaves the heroes on screen, without names and ranks.
- **Outside a match**, the party comes from two lines of `console.log` (`src/core/logParser.ts`, `party`):
  - `CMsgGCToClientPartyEvent` with `k_eJoinedParty`, `k_eLeftParty` or `k_ePlayerKicked`. The account in `initiator_account_id` joins or leaves. For a kick, the account in `target_account_id` is the one that leaves.
  - `[SOCache] CGCSOCacheUnsubscribedJob(owner=<Party:...>)` closes the party.
  - When the local account joins, the party is only that account. When it leaves, the party is empty. When the game is known to be closed, the party is empty too (`snapshot` in `src/main/orchestrator.ts`).
  - A friend who joins later gives the same line, and the code adds him. No such line was seen in the local log of 2026-12-23 (`FACTS.md`, P3). The players who were already in the party when the local account joined are not written by the game, so they are not known. The party panel of the interface has no ID (checked 2026-12-24). See `FACTS.md`, P1 to P4.
  - After a match, the allies of that match who are Steam friends of somebody in the party count as part of it, and their friends too (`wholeParty` in `src/core/lobby.ts`). They are forgotten when the local account joins or leaves a party, and one who leaves is taken out. Friends lists that are private do not count, and a friend who was in the team by chance would show up.
- **Privacy.** Account IDs and names of other players are not written to logs, to history or to fixtures. The answers of the API about them stay in memory (a client without a cache folder). The screen holds the lobby in memory only, and it is rebuilt when the window reads it.

## Discord
`src/main/discord.ts` speaks to the Discord of this computer through its local pipe (`\\?\pipe\discord-ipc-0` to `9`), without a package. `src/core/presence.ts` reads the place (menu, Hideout, queue, match, sandbox, tutorial, watching), the hero of the Hideout and the size of the party from the same lines of `console.log`, beside the state of the match and without changing it. `src/main/presence.ts` joins both.

- Shown only while `deadlock.exe` runs, Hexed is not paused and the setting is on. Otherwise the activity is cleared and the pipe is closed.
- The times come from the lines of the log, so the clock is right when Hexed starts in the middle of a game.
- In the Hideout, the first `[Server] Loaded hero <number>/<hero>` after the map loads whose number is not in a `Created bot <number>/` line is the player. A change of hero writes the line again with the same number, while bots and friends have their own.
- In the Hideout of a friend, `VMDL Camera Pose Success! "models/<path>.vmdl"` names the model that the camera follows. No other line there has the hero of the player. The path is matched with `models.hero_select` of the API. When the player comes back to life, the camera goes to a bot and back in less than a second. In a match it follows the others too, so it does not count there.
- The party: the game names only who comes in after the player, and the count of the Hideout only who already loaded it. So an own `k_eJoinedParty`, or a `Hideout Lobby Connection State` above 0, means at least one more person. The game writes that count only when the player arrives. So with an invitation to a party of three or more, whoever was still loading then is missing until the player loads the Hideout again.
- With the shop mod, its count of the party on the screen (`MOD.md`, "Party") replaces the count of the Hideout, also for whoever came or left during a match.
- A change is sent at once. Discord takes 5 updates in 20 seconds: from the sixth on, the last one waits until it is allowed.
- The hero of a match is the one of the match state. The kind of match is asked once, after the live roster answered and only while Discord is open, and a failure only leaves "Deadlock" in its place.
- The application of Discord is `DISCORD_ID` in `src/main/index.ts`, a public number. Outside the installed app, nothing is opened.
- Discord gets texts, a time, the size of the party, the address of the hero picture, the icon and two links: the button to the page of Hexed on GitHub, and a click on the icon to the site. Never a name, an account or a match number.

## Finding Steam and the game
`src/game/steam.ts`. Read only, on the player's computer. The app looks for Steam in this order: the registry key `HKCU\Software\Valve\Steam` (`SteamPath`), then `HKLM\SOFTWARE\WOW6432Node\Valve\Steam` (`InstallPath`), then `Program Files (x86)\Steam`. The first of these folders that holds `steamapps` is used. If none does, the first one found is used.

For Deadlock, it reads the library list of Steam (`libraryfolders.vdf`), then the usual library folders on every drive: `SteamLibrary`, `Steam`, `Games\SteamLibrary` and `Games\Steam`, from C to Z. The game is in `steamapps\common\<install folder>\game\citadel`. A library that has the game's manifest wins over a leftover folder. Checked read-only on a real computer on 2026-12-24: found by itself in 76 ms. Not tested on other computers.

The Profile screen has one list of matches. It joins all matches of the player from the API with every Hexed build in `history/`, by match ID. A build whose match is not in the API list is still shown. A match the API does not know yet has its build only, with no result. The screen is in `INTERFACE.md`, "Profile".

While the match build has not arrived, the base already installed is available in the game.

## Electron processes
- **main**: orchestration, files, network, clipboard.
- **window renderer**: main interface (screens in `INTERFACE.md`). The window is 540 x 820 until the setup ends, then 1280 x 820. `createWindows` in `src/main/windows.ts` sets the size from the saved setup state (`INTERFACE.md`, "First launch").
- **CLI**: uses `core`, `data` and `game` without Electron, to demonstrate and test.

## Local data
In `%APPDATA%/Hexed`: `settings.json` (including the game folder, when the player chose one), `bases.json`, `pool.json` (what all heroes buy against each enemy, see `CALCULATION.md`), `cache/` (with `budget.json`, see `API.md`), `history/`, `backups/`, `logs/`. The API key uses Electron's secure storage (`safeStorage`).

- **Limits of time and size**: statistics 14 days (`src/data/cleanup.ts`), copies of game files 5 of each kind and 30 days, with the oldest kept up to 90 (`src/game/files.ts`), log 30 days and 512 KB (`src/main/log.ts`). Answers about other people stay in memory.
- **One log**: `logs/hexed.log`. Every line goes through `src/main/mask.ts`, which hides account numbers, known names, the folder of the user and keys. The report for support uses the same mask.
- **Undo** (`src/main/undo.ts`): builds of every account, the mod, the lines in `gameinfo.gi`, the launch option and the start with Windows. Each step runs alone, so one that fails can be tried again. What the player changed later stays, and the addons line stays while another mod is there, which the answer says. Choosing another game folder takes the mod out of the one before.
- **Delete** (`src/main/wipe.ts`): only the names that the app uses. The uninstaller (`resources/installer.nsh`) opens the app with `--uninstall`, which asks both questions. An update, a silent uninstall and one for all users ask nothing and leave everything. When something could not be undone, the data stays, because it has the list of what to undo.

## Messages to the author
The app (`src/data/feedback.ts`) sends a message straight to a webhook of a private Discord channel. There is no server of Hexed in between.
- **The address of the webhook** comes in when the app is built, from `MAIN_VITE_FEEDBACK_WEBHOOK`: a secret of the repository on GitHub for the releases (`RELEASE.md`), or `.env.local` for a build of your own. It is not in the code, but it is in the installed app, where somebody who looks for it finds it. With it, one can write in the channel or delete the webhook. Then make another webhook, change the secret and publish a new version: the older ones stop sending.
- **Limits:** 2,000 characters of text, 100 of contact and 5 messages every 10 minutes for each open copy of the app. The count is a brake for the window, not a protection of the webhook.
- A message cannot mention anybody (`allowed_mentions`), and a link always shows its address.
- A copy on test folders sends nothing. `test/feedback.test.ts` runs the sender against a false Discord.

## Usage data
`sendUsage` in `src/data/feedback.ts` sends one card (`usageEmbed` in `src/core/usage.ts`) to a second webhook, `MAIN_VITE_USAGE_WEBHOOK`. `index.ts` looks at the start and every 6 hours, and sends when `usage` is true and the day changed (`usageDay`). `usage` is null until the player answered, and null sends nothing. A failure waits for the next look. A webhook takes about 30 messages a minute, so thousands of players would need a server. Without the address, or on test folders, nothing is sent and the option is not shown.

The card has no number of the computer, only the days since the last card of that copy (at most 30). That is enough to count each person once in a day, in 7 and in 30 days: a card counts when the one before it is older than the period. A new installation or a deleted `settings.json` counts as a new person. `scripts/usage.ts` runs in `usage.yml` each day after 00:20 UTC, reads the channel with a bot and posts the summary of the day before. The log of that run is public, so the script prints no numbers. Who takes the webhook out of the app can send false cards.

## Updates and releases
`src/main/updates.ts` uses `electron-updater`. The feed is the GitHub Releases of `1kookieh/hexed` (`publish` in `electron-builder.yml`).
- The app checks 8 s after it starts. Then every 2 minutes it asks only for the number of the newest version: a `HEAD` of `releases/latest`, which answers with the tag and no body. A number that is new starts the whole check, with the signature. When that check or the download fails, the same version waits 30 minutes. The whole check also runs every 6 h. All of this runs only when "Automatic updates" is on and no match is running. "Check for updates" in Settings checks at any time.
- Restarting into the new version is refused while a match runs. The app first stops as on any exit: a write to the game files ends, and the clipboard goes back. Only then the installer starts. If it does not start, the old version opens again.
- The installed copy downloads a new version by itself. The installed copy is the one with the uninstaller next to the program. The portable copy, and one from the zip of a release up to 1.9.0, wait for a click on "Download update". Then they download and check the same installer, and "Restart and update" runs it. From there on Hexed is an installed copy in the folder of the installer, with the same settings. The old file or folder stays, and the user can delete it. Copies up to 1.5.1 open the release page instead. Not tested with a real release.
- **By itself.** With "Automatic updates" on, an installed copy with a version ready looks every 30 s. When no match runs, Deadlock is closed and no first setup is running, it installs and opens again (`force`). Each version gets one try (`forced` in `settings.json`), so an installer that fails does not restart the app again and again: the button and the install on exit stay. A window that was closed stays closed. Copies of 1.6.0 do not have this: there the version goes in on exit or with the button.
- Settings shows "Downloading version X.", "Version X is ready to install." with "Restart and update", or "Version X is available.". Restarting stops the orchestrator first, then installs silently.
- `.github/workflows/release.yml` runs on a `v*` tag. It stops when the tag is not `v` plus the version in `package.json`. Then it runs the checks and `npm run dist`. A second job, which runs no code of the project, creates a **draft** release with the installer, its blockmap, the portable version and `latest.yml`. The owner signs it (`docs/RELEASE.md`). Publishing the draft is what sends it to users.
- Before an update is installed, the app checks the Ed25519 signature in `hexed-release.txt` against `RELEASE_KEYS`, the version and the hash of the installer.
- Not tested against a real release.
- The copy of the Microsoft Store does none of this: the Store updates it (`STORE.md`).

## Speed of the screens
Measured on 2026-12-24 with sample data, a window of 1280 x 720, in offscreen Electron.
- Development build, with the processor slowed 4 times: opening a hero went from a worst frame of 583 ms to 217 ms.
- Production build, at normal speed: the worst frame of every screen change is 50 ms or less. Scrolling: 17 ms.

What was fixed, and the rules that keep it:
- Each screen change captured the 44 hero cards and all items. Now only the cards that travel get a name (`data-move` in `tokens.css`, `DESIGN.md`, "Motion between screens").
- A closed community build drew all its items. Now the items are drawn only when the row is opened (`Hero.tsx`).
- Without hardware acceleration, a screen change is instant and skips the view transition (`morph` in `src/renderer/bridge.ts`).
- Data that a screen loads is kept by name for the next time it opens (`useLoaded` with `name`). Data that never changes for its key is not loaded again (`isFixed`, used by the Planner insights).

## Cost at rest
Measured on 2026-12-25 with the built app on temporary folders and a 50 Hz screen. The Steam folder was empty, so the reading of the log is not in these numbers.
- A window without the focus draws nothing: `[data-away]` pauses every animation that does not end (`preferences.ts`). Before, the Christmas lights drew 50 frames per second. With the focus, the lights blink in steps, and the window draws about 30.
- With the game open, the app uses about 2% of one core with the window in the background, and 1.4% in the tray. Measured again on 2026-12-26 with a simulated match and a log that grows: between 0.3% and 2.2% in every state, which is the noise of a run of 12 s. The start of a match costs about 0.7 s of one core, once.
- The look for the game (`tasklist.exe`, 34 ms of CPU and 100 ms until the answer) only runs when the log had no new line since the last one. In a real log of 65 minutes, 323 of the 389 spaces of 10 s had a line. The end of the game is seen up to 10 s later than before. Every write to a file still asks Windows first.
- The log is read twice a second with one buffer of 64 KB: 0.25 ms of CPU for each read without new lines, and 0.56 ms before, with a new buffer of 1 MB each time. The read is not skipped when the size of the file is the same: the game keeps the file open, and Windows can show the new size late.
- The app keeps its normal priority. What it starts (Steam, the browser, the installer) would get a lower one from it.
- A main window that stays closed for `SLEEP_MS`, or that starts hidden, ends its page (`forcefullyCrashRenderer` in `src/main/windows.ts`). `SLEEP_MS` is 1 minute since 2026-12-26 (5 before). The working set goes from about 580 MB to 317-375 MB after use, and from 428 MB to 335 MB after a hidden start. The window object stays, and loads the page again when the player opens it or when a match needs it: about 0.3 s. Windows records no crash.
- What a screen has to remember goes through `remembered` (`src/renderer/bridge.ts`), because a module variable is lost with the page.

## Hardware acceleration
- An error that nothing catches goes to the log and the app goes on. When the page crashes, it loads again, but not twice within 10 seconds (`src/main/windows.ts`).
- The setting `hardwareAcceleration` (on by default) is read from `settings.json` before Electron is ready (`wantsHardwareAcceleration` in `src/main/store.ts`). A missing or unreadable file means on.
- When it is off, `app.disableHardwareAcceleration()` runs before the app is ready (`src/main/index.ts`). Electron accepts the call only before ready (`electron.d.ts`).
- The running app keeps the value it started with. `needsRestart` is true when the saved value differs from it, and then Settings shows "Restart now".
- The `restart` action is refused while a match runs, and waits for a write to the game files to end (`canClose`). Then it relaunches with the same arguments, without `--hidden`, and quits. Tested on 2026-12-24 in the packaged app, with a temporary data folder. The copy used is not recorded. The restart worked, and the page was drawn without the graphics card. Details in `FACTS.md`, E2. The portable copy relaunches from its own file (`PORTABLE_EXECUTABLE_FILE`).

## Page security
The pages are on `hexed://app/`, which only reads the folder of the built pages (`src/main/pages.ts`). The look that versions up to 1.3.0 kept in the storage of the page is not read: the fuse `grantFileProtocolExtraPrivileges` closes that storage. Every permission of the page is refused. The fuses in `electron-builder.yml` stop the program from running as Node, from taking `NODE_OPTIONS` or an inspector, and from opening with an `app.asar` that is not its own. The installed app also takes no remote debugging port. A copy on test folders does, for the tests.

The built page has a Content Security Policy (`electron.vite.config.ts`). Scripts come only from the app. Images come only from the API's asset host and Steam's avatar host. The development server does not get the policy, because it needs scripts inside the page.

## Environment variables
Read in `src/main/env.ts`. All are optional.

| Variable | Meaning |
|---|---|
| `HEXED_DATA` | data folder, instead of `%APPDATA%/Hexed` |
| `HEXED_STEAM` | Steam folder |
| `HEXED_GAME` | Deadlock game folder |
| `HEXED_NOW` | start of the clock, as a date. The clock runs on from there |

Any of them makes the installed app a test run: it uses no real folder. Its paths must then be inside the Windows temp folder, or the app stops. Without them, the installed app uses the real folders. A test run and `npm run dev` show no Windows notification and do not take the app ID of Hexed: for a notification, Electron writes a shortcut in the Start menu, and with the same ID Windows shows its name and icon for the installed app. The portable version notifies with its icon in the tray, because that shortcut would lead to the temporary folder where it runs. Each start of the installed or portable version repairs or removes such a shortcut from 2.0.3 and older (`repairShortcut` in `edition.ts`).
