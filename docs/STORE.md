# Microsoft Store

The copy of the Store is a package (MSIX) that Microsoft signs, so SmartScreen shows no warning. It is the same app as the one on GitHub, except for the differences below. Checked on 2026-12-26 against the documentation of Microsoft: [policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies), [account](https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account), [visibility](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/visibility-options).

**Status:** approved and live in the Microsoft Store as **Hexed Companion** (Store ID `9PNDDV7C6XH5`, https://apps.microsoft.com/detail/9PNDDV7C6XH5; live on `2.2.6.0` since 2027-01-01). Inside the app the name stays Hexed. The workflow `store` builds the `.appx` package with both webhooks and runs `scripts/store-test.ps1` on a Windows runner.

## Updating the Store on every release

Every new version in `package.json` must also be shipped to the Microsoft Store:

1. Push the release commit to `main`, wait for `check.yml`, and push the tag `v<x.y.z>`.
2. Wait for the `store` workflow (triggered automatically by the `v*` tag, or manually via `gh workflow run store.yml --ref main`) to pass (`npm run dist:store` + `scripts/store-test.ps1`).
3. Download the artifact `store-package` (`gh run download <runId> -n store-package -D release/store`) and verify `AppxManifest.xml` has `Name="1kookieh.HexedCompanion"` and `Version="<x.y.z>.0"`.
4. In Partner Center → **Hexed Companion** → start a new submission, upload `release/store/Hexed-<x.y.z>-store.appx` under **Packages** (Windows 10/11 Desktop only; click **Save** so the older `.appx` is removed), update *What's new in this version* from `CHANGELOG.md`, keep the `runFullTrust` explanation in **Notes for certification**, and click **Submit for certification**. (Direct API publishing via Microsoft Entra ID is only available when Partner Center supports Entra tenant association, typically Company accounts; Store installs update automatically once Microsoft approves the submission.)

## Differences

| | GitHub | Store |
|---|---|---|
| New versions | Hexed downloads and installs them, with the signature of the owner | The Store does it |
| Start with Windows | A switch in Settings | A button that opens the startup apps of Windows. It is off at first |
| Uninstall | The uninstaller asks to undo the game changes and to delete the data | Windows does it without a question, and deletes the data and the backups. Settings says to undo the game changes first |
| Data | `%APPDATA%\Hexed` | `%LOCALAPPDATA%\Packages\<package>\LocalCache\Roaming\Hexed` |
| Steam and Deadlock | Started by the app | Started and closed through Explorer, because what a package starts shares its private registry |

The two copies do not share settings. With the Store copy and an installed copy on one computer, the one of the Store shows a notice (it does not see a portable copy): they change the same game files.

The code asks `editionOf()` in `src/main/edition.ts`, or `isPackage()` in `src/game/steam.ts`.

## Build and test

- `npm run dist:store` writes `release/store/Hexed-<version>-store.appx`. It has no signature, so Windows does not install it.
- The workflow `store` builds the same file, keeps it for 14 days, and tests a copy with a certificate that is thrown away: install, first launch, data folder, Steam outside the package, screens, restart and uninstall (`scripts/store-test.ps1`).

## First submission

Only the owner can do these steps. They need an identity document and the agreement of the Store.

1. Done on 2026-12-26: the individual account, the reserved name, and the three values of **Product identity** in `electron-builder.store.yml`. The package has to have the same values and the same name.
2. Run the workflow `store`, download the artifact `store-package`, and send the `.appx` in the page **Packages**. Only Windows Desktop.
3. In **Visibility**, choose **Private audience** with a group that has only your own account. After a public submission, this choice is gone.
4. Fill in the listing with the texts below, answer the age questions, and submit.
5. Install it from the Store, and try it with the real Steam and Deadlock: builds, mod, Play, start with Windows, undo, uninstall. Uninstall the copy of GitHub first.
6. Make a second submission with **Public audience**. Then put the link in the README.

For each version after that: a higher version in `package.json`, the workflow, the new `.appx` in a new submission, and the notes of `CHANGELOG.md`.

## What the review may refuse

- **10.5.3, data of other people.** Hexed shows the name, rank and matches of other Steam players, who did not agree to it. They come from public sources. The policy asks for consent when a product gives access to personal information of others.
- **10.5.2, consent.** Discord Rich Presence is on by default.
- **10.1.1, relation to other products.** The listing must not look official. The name of Deadlock is only in the description.
- **10.2.7, clean uninstall.** The app has to say how to remove it cleanly. Windows does not undo the game changes: the mod, the line in `gameinfo.gi`, the launch option and the builds stay unless the player undoes them first. Settings and the description say so.
- **11.2, content of others.** All content has to be original, licensed, or used as the owner or the law permits. The app and the screenshots show heroes, items and ranks of Valve, and Hexed has no written permission.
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

> The app needs Steam and Deadlock to install builds. Without them it opens, and the setup asks for the game folder. Changes, each with a backup and only after the user agrees in the setup: the build file of the player in Steam, the launch option -condebug of Deadlock, one mod file in the addons folder of the game and one line in gameinfo.gi. "Settings, Backups and data, Undo all game changes" takes them all out. The app does not read process memory, does not inject code and does not send input to the game.
