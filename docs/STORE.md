# Microsoft Store

The copy of the Store is a package (MSIX) that Microsoft signs, so SmartScreen shows no warning. It is the same app as the one on GitHub, except for the differences below. Checked against the documentation of Microsoft on 2026-12-26.

**Status:** the package builds and passes its test on a computer of GitHub. It was not sent to the Store, and nobody has tried it with the real Steam and Deadlock.

## Differences

| | GitHub | Store |
|---|---|---|
| New versions | Hexed downloads and installs them, with the signature of the owner | The Store does it |
| Start with Windows | A switch in Settings | A button that opens the startup apps of Windows. It is off at first |
| Uninstall | The uninstaller asks to undo the game changes and to delete the data | Windows does it without a question, and deletes the data and the backups. Settings says to undo the game changes first |
| Data | `%APPDATA%\Hexed` | `%LOCALAPPDATA%\Packages\<package>\LocalCache\Roaming\Hexed` |
| Steam and Deadlock | Started by the app | Started by Explorer, because what a package starts shares its private registry |

The two copies do not share settings. With both on one computer, the one of the Store shows a notice: they change the same game files.

The code asks `editionOf()` in `src/main/edition.ts`, or `isPackage()` in `src/game/steam.ts`.

## Build and test

- `npm run dist:store` writes `release/store/Hexed-<version>-store.appx`. It has no signature, so Windows does not install it.
- The workflow `store` builds the same file, keeps it for 14 days, and tests a copy with a certificate that is thrown away: install, first launch, data folder, Steam outside the package, screens, restart and uninstall (`scripts/store-test.ps1`).

## First submission

Only the owner can do these steps. They need an identity document and the agreement of the Store.

1. Open https://storedeveloper.microsoft.com and choose **Individual developer**. Use a personal Microsoft account. It has no fee, and asks for a government ID and a selfie. The country cannot be changed later, and neither can the type of account.
2. In Partner Center, open **Apps and games**, **New product**, **MSIX or PWA app**, and reserve the name **Hexed**. If the name is taken, choose another one.
3. Open **Product identity** and copy the three values into `electron-builder.store.yml`. They are not secret:
   - `Package/Identity/Name` goes into `identityName`
   - `Package/Identity/Publisher` goes into `publisher`
   - `Package/Properties/PublisherDisplayName` goes into `publisherDisplayName`
4. Run the workflow `store`, download the artifact `store-package`, and send the `.appx` in the page **Packages**. Only Windows Desktop.
5. Fill in the listing with the texts below, answer the age questions, and submit.

For each version after that: the workflow, the new `.appx` in a new submission, and the notes of `CHANGELOG.md`.

## What the review may refuse

- **10.5.3, data of other people.** Hexed shows the name, rank and matches of other Steam players, who did not agree to it. They come from public sources. The policy asks for consent when a product gives access to personal information of others.
- **10.5.2, consent.** Discord Rich Presence is on by default.
- **10.1.1, relation to other products.** The listing must not look official. The name of Deadlock is only in the description.
- **Files of a game.** No policy names an app that changes them. The notes below say what it changes.

## Listing

**Category:** Utilities & tools. **Price:** free. **Privacy policy:** https://github.com/1kookieh/hexed/blob/main/PRIVACY.md. **Website and support:** https://github.com/1kookieh/hexed.

**Description.** The first paragraph has to name the software that the app needs (policy 10.2.4).

> Hexed needs Steam and the game Deadlock on this computer. The optional shop mod also needs Deadlock Mod Manager.
>
> Hexed puts a build for every Deadlock hero in My Builds, made from high-rank matches and updated every day. When a match starts, it reads the enemy team from the game log and makes a copy of your build with items that answer those six heroes.
>
> - Builds for every hero, from the rank that you choose
> - A build adjusted to the enemies of each match
> - A planner for any team, before you queue
> - Tier lists of heroes and items by patch and rank
> - Your match history, with the scoreboard and the builds of every player
>
> Hexed never reads the memory of the game and never presses a key for you. Everything that it changes in Steam and in the game has a backup and can be undone in Settings. Undo the changes before you uninstall the app.
>
> Hexed is free and open source (GPL-3.0). It is not made or endorsed by Valve. Deadlock and Steam are trademarks of Valve Corporation.

**Why `runFullTrust`** (the form asks for it):

> Hexed is a desktop app made with Electron. It reads the log of the game Deadlock and writes the build file of the player in the Steam folder, outside the folders of a package. It does not run as administrator.

**Notes for certification:**

> The app needs Steam and Deadlock (free to play, by invitation) to install builds. Without them it opens, and the setup asks for the game folder. Changes, each with a backup and only after the user agrees in the setup: the build file of the player in Steam, the launch option -condebug of Deadlock, one mod file in the addons folder of the game and one line in gameinfo.gi. "Settings, Backups and data, Undo all game changes" takes them all out. The app does not read process memory, does not inject code and does not send input to the game.
