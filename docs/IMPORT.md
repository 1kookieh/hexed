# Getting builds into the game

| Build | When | Path | Needs the mod |
|---|---|---|---|
| Bases (one per style, all heroes), and the first version of the Match builds | game closed | `cached_hero_builds.kv3` | no |
| Bases of the hero in the open store, after a change of rank | game open, in the Hideout | code pasted into the store (see "Another rank in the Hideout") | yes. Without it, they wait for the game to close |
| Match (one per hero, of the chosen style) | game open | code pasted into the store | yes. Without it, the build goes to the clipboard and the player pastes it (see "Without the mod") |

## Names and icons
- Base: `✦ <Ability> <Hero> <Badge> | Hexed` for the main build, and `✧` for secondary builds, where `<Badge>` is `◎ GUN`, `❖ SPIRIT`, `◈ MELEE`, `■ TANK` or `✚ SUPPORT`. Example: `✦ Charged Shot Grey Talon ❖ SPIRIT | Hexed`.
- Match: `✦ <Ability> <Hero> <Badge> · Match | Hexed`, one for each hero, of the style that the player chose. Example: `✦ Charged Shot Grey Talon ❖ SPIRIT · Match | Hexed`. A long name is cut at the same place in both, so that the mod finds the base of a match build.
- Each build sets up to three `tags` icons in `CMsgHeroBuild`: the style tag (`Weapon`, `Spirit`, `Melee`, `Vitality` or `Healing`), the focus ability ID, and the key final item ID.
- Older names (`« CALICO » Base Gun | Hexed`, `Calico Base Gun | Hexed`) are still recognized by the installer and the mod, and are renamed in place on the next installation with the game closed.
- The last line of the description carries the marker `[mf:base:<hero>:<style>:<format>]` or `[mf:match:<style>:<match id>]`, where the style is `gun`, `spirit`, `melee`, `tank`, `support`, or `<style>-<abilityId>` for same-style ability variants. Example: `[mf:match:gun:77]`. Versions up to 1.5 wrote `other` for every style without guns. Those markers are still read, and replaced at the next installation. A match build that has not met a match yet uses `none` as its match ID. Only builds that have the marker and belong to the local account can be changed.

## Another rank in the Hideout
The game reads `cached_hero_builds.kv3` only when it opens, so with the game open a new rank can only go in through the store.
1. The player changes the rank. The app remembers which rank the bases in the game have (`rankInGame`, only in memory: after a restart of the app with the game open, everything waits for the game to close).
2. The player opens the shop in the Hideout. The mod writes `want base <hero>`. The app answers only when the log says that the player is in the Hideout, with no match, and only with a base that still has the old rank.
3. The code goes to the clipboard like the one of a match, for 20 s at most. Its description has the marker `mf:base`, with the hero. "Copy" of the app leaves the marker out, so the mod never pastes what the player copied.
4. The mod edits the base with the same name, or the only one of that style. When the scoreboard does not tell the hero, the app takes it from the log, and only the same name counts. It never creates one, and gives the selected build back. The next base goes in the same way.
5. The mod ignores a code that was in the clipboard when the shop opened. So each new `want base` during a loan gets a new code, also for another hero, for up to 40 s in all. Without this, a shop closed and opened again within the loan got nothing: seen in the real `console.log` on 2026-12-31. A loan that nobody took counts as a failure only when the mod kept asking.
6. Two failures of one base in a session end the attempts. Two bases of one style are left for the closed game, because only the style tells them apart after a change of rank.
7. When the game closes, the normal installation writes every base again. It writes a pasted base again in its place. That one has the name, `origin_build_id` 1, a style that the app lent since the last installation (`pastedBases` in the settings), and no installed base of the same style beside it. Any other base that came from a code is a copy that the player pasted: it never changes and never leaves.

During a match the app takes a new rank only when its builds are ready to download, and makes the build of that match again, as after a change of style. The next opening of the shop brings it. The bases wait for the Hideout.

Tested with a fake Panorama and a simulated session. Confirmed in the game on 2026-12-31: the store of the Hideout lets a base be edited, pasted and saved (`done base ok` in the real `console.log`, once). **Not tested in the game**: the new code after the shop opens again, and a new rank during a match.

## Base installation
1. Find the account: the one that is signed in to Steam (`ActiveUser` in the registry), or the last one that was (`loginusers.vdf`). It is never asked. The app looks again when `loginusers.vdf` changes and when Deadlock starts.
2. Confirm that `deadlock.exe` is closed.
3. Read the KV3 and validate it: reading and rewriting it without changes must preserve every value.
4. In `Unpublished`, update the builds with the `mf:base` marker, keeping the local ID. The one Match build of the hero is created here with the marker `[mf:match:<style>:none]`, for the style chosen in the app. After that, a match changes it, by pasting, and an installation changes it only for another style or language. The match builds of the other styles, from versions up to 2.2.2, leave. Create the missing ones with the lowest free ID from 1 to 1000.
5. Keep `Favorites`, `SavedLastUsed` and other builds identical. `LastUsedBuilds` only changes for a hero without a selected build (0 or Valve's own default build ID for that hero from `cfg/valve_builds.kv3`), and only with "Select Hexed builds by default" on (`keepSelected`), plus repairing selections pointing to removed Hexed builds.
6. Backup with date and hash in `%APPDATA%/Hexed/backups`, keeping the 20 most recent plus the oldest one of each kind.
7. Write to a temporary file in the same folder, check again that the game is closed, rename, reread and compare. If they differ, restore.
8. If the file does not exist, instruct the user to open the game once. Do not invent one from scratch.

The bases go in with the game closed because the game reads the file only at startup, about 4 seconds after it opens (`FACTS.md`, C6 and C7). A base written while the game is open is not seen until the next start. Not tested in the game.

**Steam Cloud.** On the next game launch, compare the file with what was written. If the cloud has replaced it, reinstall when the game closes and warn the user. If this happens two times in a row, show the conflict on screen instead of insisting.

For local builds, `publish_timestamp` is absent or 0. The pasted code uses another set of fields (fact B3): treat the two formats separately.

## Styles
One base per style, and one match build, for each hero. A hero has up to three bases (`MAX_STYLES`), and the first one is the main base. Not tested in the game.
- A style that the hero loses loses its base. A match build of that style gives its place to the one of the chosen style. A hero whose calculation failed keeps its builds.
- A selection that pointed to a removed build goes to the main base.
- Whatever the player selected stays, ours or not. With "Select Hexed builds by default" on, a hero without a selected build gets the main base.
- The match starts from the style set for the hero in the settings (`styles`). Without one, or when that style has no base, it starts from the main base. The hero page sets it.
- When a hero has more than one style, a match makes one build, of the chosen style. A new choice during the match makes the build again, against the same team (`styleDue` and `applyStyle` in the orchestrator), and the mod pastes it over the last one the next time the store opens. Only the app changes it. Not tested in the game.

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

**Texts.** They are written for somebody who does not know the game. Each note says, in this order: what changed in this match or that the item is core, what the item does (`MAX_NOTE_EFFECTS` sentences: first against the enemies, then for the player), when to use it, on which ability it goes, who calls for it, what it becomes or makes room for, and at the end when players buy it and how many. A sentence that does not fit is left out whole, so the numbers go first. The note of a base starts the same way, without what belongs to a match, and keeps the share and the points of the item for the app.

What an item does comes from its properties (`givesOf` and `useOf` in `src/data/assets.ts`), so a new item needs no change. Only what the API tells in words alone is named there (`NAMED_GIVES`, `NAMED_USES`): Fury Trance silences who uses it, and Unstoppable helps only before the stun. The lines of the 44 items to activate were compared with the text of the game on 2026-12-30. A value counts from half of what makes it a reason to buy, and an item that nothing describes says what its slot does. The moment to use it comes from the part that the API calls `active`. A core item that the path sells for a better one does not get "do not sell it" (checked on all heroes, 279 builds). These two never touch `effects` and `counter`, which the calculation reads.

Each phase ends with one lesson (`lessonText`), without numbers of the game, because a patch would make them false. The app does not show it.

A note of a match build has up to `MAX_MATCH_NOTE_BYTES` (360), one of a base 240, and all notes together up to `MAX_MATCH_NOTES_BYTES` (11,000): a longer build gets shorter notes. The first category of a match build starts with every change (`changesText`, up to 480 bytes), because the game loses the description of a pasted build (`FACTS.md`, B6). The first description stays in the file, so its text is true before and after a match, and an installation renews an old one. Measured on 2026-12-30, Haze against six enemies: 7.6 KB of notes in English, 10.2 in Japanese, 10.5 in Russian. Of the 1,936 categories of the 300 most loved builds, 1,022 have a text, the longest with 1,945 bytes. Not tested in the game.

A line holds 11 items. A phase with more items breaks into rows, and its options keep the same height. The height counts the lines of the description (`linesOf` in `present.ts`), because the game puts the items under the text and cuts what does not fit (`#ModsContainer`, `overflow: clip`, in its own style sheet). Measured on a picture of the owner on 2026-12-31: 11 px and 19 for each line of text, then 120 for each row of items. Up to 2.2.4 the height was 160 for each row, enough for one line of text only. The options say only when to buy them, so that their narrow box stays low. The new height is not tested in the game.

## Match import
1. The mod notes in the log that the store was opened.
2. The app saves all clipboard content, puts the code there and responds. If the content cannot be saved, it does not replace it and offers manual copy.
3. The mod creates or reuses the match build of the hero, pastes, checks the name and saves.
4. The mod confirms in the log. At the end, the build that the player had is selected again. Who had the base of that style, or a match build, stays on the match build (see `MOD.md`). The app restores the previous clipboard content, unless the user has copied something else.
5. Failure: up to two new attempts on the next store opening. After that, the window shows "Copy to game". The reason goes to `hexed.log`, in a line that starts with `import:`.
6. A build that the player has open and that is not in "My Builds" could not be selected again, so the mod leaves it alone and answers `the build of the player is not in the list`. It uses up no attempt of the app. The mod asks up to three times with that build open, and starts again as soon as another one is selected. The window asks the player to select a build of Hexed. This was the first answer in two of the three matches of 2026-12-30.
7. "Copy to game" does not turn the import off: the next opening of the store still gets the build. Each code is different (`updatedAt`), because the mod ignores a code that was in the clipboard when the store opened. A store that opens again in the first 20 s of a loan gets a new code, which stays another 20 s, so a loan never lasts more than 40 s. A loan that nobody took counts as a failure only when the mod kept asking, not when the player closed the store. A store closed in the middle of an import does not count either.
8. At the start of a match the build also goes in with the store closed, and the lane can change it once more (`MOD.md`, "Start of the match" and "Lane"). A failure there says `import with the store closed` in `hexed.log` and counts as no attempt.
9. A return of the clipboard that fails is tried again, up to 20 times, because the app has the only copy of what the player had there.

Selecting the base of another style in the store of a match is the same as choosing that style in the app: the next opening of the store brings its match build. Only a selection made while the store is open counts, and not one of the 2 to 5 seconds of an import.

The previous match build of the hero is replaced, whatever its style, so each hero has one. The full history stays in the app. Not tested in the game.

## Without the mod
When the mod is not active and was not set up, the app copies the build of the match to the clipboard by itself (setting `autoCopy`, on by default). It does this once the team is complete, because a copied build does not change. The window then says: "Build copied. In the shop, edit the match build of Hexed, paste and save."
1. Open the shop and edit the match build of the hero.
2. Paste the build (the paste button of the game).
3. Save.

After another choice in the app, the player presses "Copy to game" and pastes over the same match build. This path does not restore the clipboard afterwards. Not tested in the game.

## Restore
Settings has "Remove Hexed builds" and "Backups", in "Backups and data" (see `INTERFACE.md`). Both require the game closed.
