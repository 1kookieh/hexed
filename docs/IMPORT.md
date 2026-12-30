# Getting builds into the game

| Build | When | Path | Needs the mod |
|---|---|---|---|
| Bases (one per style, all heroes), and the first version of the Match builds | game closed | `cached_hero_builds.kv3` | no |
| Match (one per style of the hero) | game open | code pasted into the store | yes. Without it, the build goes to the clipboard and the player pastes it (see "Without the mod") |

## Names and icons
- Base: `✦ <Ability> <Hero> <Badge> | Hexed` for the main build, and `✧` for secondary builds, where `<Badge>` is `◎ GUN`, `❖ SPIRIT`, `◈ MELEE`, `■ TANK` or `✚ SUPPORT`. Example: `✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed`.
- Match: `✦ <Ability> <Hero> <Badge> · Match | Hexed`, one for each base of the hero. Example: `✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed`. A long name is cut at the same place in both, so that the mod finds the base of a match build.
- Each build sets up to three `tags` icons in `CMsgHeroBuild`: the style tag (`Weapon`, `Spirit`, `Melee`, `Vitality` or `Healing`), the focus ability ID, and the key final item ID.
- Older names (`« CALICO » Base Gun | Hexed`, `Calico Base Gun | Hexed`) are still recognized by the installer and the mod, and are renamed in place on the next installation with the game closed.
- The last line of the description carries the marker `[mf:base:<hero>:<style>:<format>]` or `[mf:match:<style>:<match id>]`, where the style is `gun`, `spirit`, `melee`, `tank`, `support`, or `<style>-<abilityId>` for same-style ability variants. Example: `[mf:match:gun:77]`. Versions up to 1.5 wrote `other` for every style without guns. Those markers are still read, and replaced at the next installation. A match build that has not met a match yet uses `none` as its match ID. Only builds that have the marker and belong to the local account can be changed.

## Base installation
1. Find the account: the one that is signed in to Steam (`ActiveUser` in the registry), or the last one that was (`loginusers.vdf`). It is never asked. The app looks again when `loginusers.vdf` changes and when Deadlock starts.
2. Confirm that `deadlock.exe` is closed.
3. Read the KV3 and validate it: reading and rewriting it without changes must preserve every value.
4. In `Unpublished`, update the builds with the `mf:base` marker, keeping the local ID. The Match build of each style is only created here, with the marker `[mf:match:<style>:none]`. After that, only a match changes it, by pasting. Create the missing ones with the lowest free ID from 1 to 1000.
5. Keep `Favorites`, `SavedLastUsed` and other builds identical. `LastUsedBuilds` only changes for a hero without a selected build, and only with "Select Hexed builds by default" on (`keepSelected`).
6. Backup with date and hash in `%APPDATA%/Hexed/backups`, keeping the 20 most recent plus the oldest one of each kind.
7. Write to a temporary file in the same folder, check again that the game is closed, rename, reread and compare. If they differ, restore.
8. If the file does not exist, instruct the user to open the game once. Do not invent one from scratch.

The bases go in with the game closed because the game reads the file only at startup, about 4 seconds after it opens (`FACTS.md`, C6 and C7). A base written while the game is open is not seen until the next start. Not tested in the game.

**Steam Cloud.** On the next game launch, compare the file with what was written. If the cloud has replaced it, reinstall when the game closes and warn the user. If this happens two times in a row, show the conflict on screen instead of insisting.

For local builds, `publish_timestamp` is absent or 0. The pasted code uses another set of fields (fact B3): treat the two formats separately.

## Styles
One base per style, and one match build per style, for each hero. A hero has up to three bases (`MAX_STYLES`), and the first one is the main base. Not tested in the game.
- A style that the hero loses loses its base. Its match build goes too: `planInstall` removes a match build only when the hero no longer has a base of that style. A hero whose calculation failed keeps its builds.
- A selection that pointed to a removed build goes to the main base.
- Whatever the player selected stays, ours or not. With "Select Hexed builds by default" on, a hero without a selected build gets the main base.
- The match starts from the style set for the hero in the settings (`styles`). Without one, or when that style has no base, it starts from the main base. The hero page sets it.
- When a hero has more than one style, a match makes one build for each of them. The first one is the style chosen for the hero, and `others` holds the other styles, in order. The game takes the first one, then the next ones (see "Match import"). Not tested in the game.

## Language
The builds in the game are in the language of the app. After a change, the next installation writes the bases and the match builds again in the new one (`installedLanguage`), and none stays in the old one. It needs the game closed, so with the game open the old names stay until it closes. A build that the mod pasted loses its marker when the game saves it: Hexed knows it by the name and by `origin_build_id` 1 (`FACTS.md`, B6). Not tested in the game.

## Layout in the game
| Line | Queued | Optional, beside it |
|---|---|---|
| 1 | Early Game | Early options |
| 2 | Mid Game | Mid options |
| 3 | Late Game, with the sell order in the description. Mid Game and Hyper Late have their own | Late options |
| 4 | Hyper Late, for a match longer than the average | |
| 5 | | Any time |

A line holds 11 items. A phase with more items breaks into rows, and its options keep the same height.

## Match import
1. The mod notes in the log that the store was opened.
2. The app saves all clipboard content, puts the code there and responds. If the content cannot be saved, it does not replace it and offers manual copy.
3. The mod creates or reuses the build with `mf:match` for that style, pastes, checks the name and saves.
4. The mod confirms in the log. If the match has more styles, the app then offers the next build, and the mod pastes it the same way, until the last one. The app counts the builds that the game took (`placed`). At the end, the build that the player had is selected again. Who had the base of that style stays on its match build (see `MOD.md`). The app restores the previous clipboard content, unless the user has copied something else.
5. Failure: up to two new attempts on the next store opening. After that, the window shows "Copy to game".

The previous build with `mf:match` for the same hero and style is replaced, so each hero has one match build per style. The full history stays in the app. The history keeps `halfwayAt`, the time of the first import, and `placed`, the number of builds the game took, for matches that had more than one build. Not tested in the game.

## Without the mod
When the mod is not active and was not set up, the app copies the build of the match to the clipboard by itself (setting `autoCopy`, on by default). It does this once the team is complete, because a copied build does not change. The clipboard holds one build at a time, so only the first build of the match is copied by itself. The window then says: "Build copied. In the shop, edit `<name of the match build>`, paste and save."
1. Open the shop and edit the Match build of the hero for that style.
2. Paste the build (the paste button of the game).
3. Save.

Each other style is copied only when the player presses "Copy to game" for that style. This path does not restore the clipboard afterwards. "Copy to game" in the window copies the style that is shown, at any time. Not tested in the game.

## Restore
Settings has "Remove Hexed builds" and "Backups", in "Backups and data" (see `INTERFACE.md`). Both require the game closed.
