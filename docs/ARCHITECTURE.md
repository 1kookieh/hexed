# Architecture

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
  -> clipboard -> mod pastes and saves in the store -> fixed build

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
2. **roster**: hero and enemies via the mod; without the mod, via the API. Limit of 90 s with the mod and 180 s without.
3. **calculating**: base of the hero plus adjustments. The data per hero and enemy pair is fetched here, in parallel, with cache; target of up to 10 s.
4. **ready**: the app waits for the mod's request, which happens on the first opening of the store. Without the mod, the build goes to the clipboard at this point, if the team is complete (`IMPORT.md`, "Without the mod").
5. **imported**: frozen. For a hero with two styles, the first build is marked `isHalfway` when it is in, and the second build is then offered to the game. The match is frozen from that point. If the partial roster is completed before importing, it recalculates; after that, only through the "Rebuild" button.
6. **ended**: saves to history and returns to **idle**.

**Restored match.** When the app restarts or the game log is read again in the middle of a match, the history gives back its builds. The time of the first import is kept as `halfwayAt`. A replayed answer from the log that is not after `halfwayAt` is ignored, so it cannot change the second build. Not tested in the game.

## Profile flow
The Profile screen and the summary on Match read three player endpoints through the client, with a cache of 10 minutes (see `API.md`, "Player profile"). `src/core/profile.ts` makes the numbers, and the screens only show them. The account ID goes only to deadlock-api. Nothing is written to disk for the profile. Not tested in the game.

While the match build has not arrived, the base already installed is available in the game.

## Electron processes
- **main**: orchestration, files, network, clipboard.
- **window renderer**: main interface (screens in `INTERFACE.md`).
- **CLI**: uses `core`, `data` and `game` without Electron, to demonstrate and test.

## Local data
In `%APPDATA%/Hexed`: `settings.json` (including the game folder, when the player chose one), `bases.json`, `pool.json` (what all heroes buy against each enemy, see `CALCULATION.md`), `cache/` (with `budget.json`, see `API.md`), `history/` (with `halfwayAt`, the time of the first import, for a match that had two builds), `backups/`, `logs/`. The API key uses Electron's secure storage (`safeStorage`).

## Updates and releases
`src/main/updates.ts` uses `electron-updater`. The feed is the GitHub Releases of `1kookieh/hexed` (`publish` in `electron-builder.yml`).
- The app checks 8 s after it starts, and then every 6 h. The automatic check runs only when "Update by itself" is on and no match is running. "Look for updates" in Settings checks at any time.
- Restarting into the new version is refused while a match runs. Before the app closes, the install waits for a write to the game files to end, and the clipboard goes back. If the install does not start, the app says so.
- The installed copy downloads a new version by itself. The installed copy is the one with the uninstaller next to the program. The portable and zip copies do not replace themselves: "Get the new version" opens the release page in the browser.
- Settings shows "Version X is downloading.", "Version X is ready." with "Restart and update", or "Version X is out.". Restarting stops the orchestrator first, then installs silently.
- `.github/workflows/release.yml` runs on a `v*` tag. It stops when the tag is not `v` plus the version in `package.json`. Then it runs the checks and `npm run dist`, and creates a **draft** release with the installers and `latest.yml`. Publishing the draft is what sends it to users.
- Not tested against a real release.

## Page security
The built page has a Content Security Policy (`electron.vite.config.ts`). Scripts come only from the app. Images come only from the API's asset host and Steam's avatar host. The development server does not get the policy, because it needs scripts inside the page.

## Environment variables
Read in `src/main/env.ts`. All are optional.

| Variable | Meaning |
|---|---|
| `HEXED_DATA` | data folder, instead of `%APPDATA%/Hexed` |
| `HEXED_STEAM` | Steam folder |
| `HEXED_GAME` | Deadlock game folder |
| `HEXED_NOW` | start of the clock, as a date. The clock runs on from there |

Any of them makes the installed app a test run: it uses no real folder. Its paths must then be inside the Windows temp folder, or the app stops. Without them, the installed app uses the real folders.
