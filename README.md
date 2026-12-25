<a id="top"></a>

<p align="center"><img src="docs/images/cover.webp" alt="Hexed. High-rank Deadlock builds, adjusted to every match"></p>

<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases/download/v1.9.0/Hexed-1.9.0-setup.exe"><img src="docs/images/readme/installer.svg" alt="Download the installer for Windows" height="56"></a>
  <a href="https://github.com/1kookieh/hexed/releases/download/v1.9.0/Hexed-1.9.0-portable.exe"><img src="docs/images/readme/portable.svg" alt="Download the portable version" height="56"></a>
  <a href="CHANGELOG.md"><img src="docs/images/readme/whats-new.svg" alt="What's new" height="56"></a>
</p>

<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases"><img src="docs/images/readme/version.svg" alt="Version 1.9.0"></a>
  <a href="#installation"><img src="docs/images/readme/windows.svg" alt="Windows 10 and 11"></a>
  <a href="https://github.com/1kookieh/hexed/actions/workflows/check.yml"><img src="https://github.com/1kookieh/hexed/actions/workflows/check.yml/badge.svg?branch=main" alt="Checks" height="28"></a>
  <a href="https://github.com/1kookieh/hexed/releases"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2F1kookieh.github.io%2Fhexed%2Fdata%2Fdownloads.json&style=for-the-badge&labelColor=1d1b26&color=c8102e" alt="Downloads of the releases" height="28"></a>
  <a href="https://github.com/1kookieh/hexed/stargazers"><img src="https://img.shields.io/github/stars/1kookieh/hexed?style=for-the-badge&label=stars&labelColor=1d1b26&color=c8102e" alt="Stars on GitHub" height="28"></a>
  <a href="LICENSE"><img src="docs/images/readme/license.svg" alt="License GPL-3.0"></a>
  <a href="https://deadlock-api.com"><img src="docs/images/readme/data.svg" alt="Data from deadlock-api"></a>
</p>

<p align="center">
  <a href="#installation">Installation</a> &nbsp;|&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;|&nbsp;
  <a href="#screens">Screens</a> &nbsp;|&nbsp;
  <a href="#safety-and-privacy">Safety and privacy</a> &nbsp;|&nbsp;
  <a href="#troubleshooting">Troubleshooting</a> &nbsp;|&nbsp;
  <a href="#development">Development</a>
</p>

Hexed is a Windows app that installs a build for every Deadlock hero in the **My Builds** tab of the game. The builds are updated once a day from the matches of high-rank players. When a match starts, Hexed reads the enemy team and prepares a second copy of your build with the items that answer those six heroes.

<p align="center"><img src="docs/images/match.webp" alt="The build of Seven for a match, with the items changed for the enemy team"></p>

## Features

- A build for every hero, in buying order for auto-buy, with imbue targets, ability points and a sell order. Heroes that people play in different ways have up to three.
- The builds that took off this week and the ones that win most, marked on the hero and ready to copy.
- Item changes for the enemy team, made once at the start of the match.
- A planner to prepare a hero against any team before you queue.
- Tier lists of heroes and items, by patch and rank.
- A match history with the scoreboard, the items of every player and the soul lead over time.
- The rank, hero and Steam friends of the 12 players in your match.
- Pick rate, win rate and grade of the Broker items during the Christmas event, in the app and in the game.
- Interface in 12 languages.

## Installation

### Requirements

- Windows 10 or 11
- Deadlock on Steam
- [Deadlock Mod Manager](https://deadlockmods.app), only for the optional shop mod

### Download

Get a file from the [latest release](https://github.com/1kookieh/hexed/releases/latest).

| File                       | Description                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `Hexed-1.9.0-setup.exe`    | Installer, recommended. Installs new versions by itself while Deadlock is closed.     |
| `Hexed-1.9.0-portable.exe` | Single file, no installation. Tells you when a new version is out and can install it. |
| `Hexed-1.9.0.zip`          | The portable version as a folder.                                                     |

> [!NOTE]
> The installer has no Windows code-signing certificate, so SmartScreen may stop the first launch. Choose **More info**, then **Run anyway**. [SECURITY.md](SECURITY.md#how-to-check-a-download) explains how to verify a download.

### First launch

1. Close Deadlock and open Hexed.
2. Choose what Hexed may change: the builds in your account, the launch option that lets it follow your matches, the shop mod, and the start with Windows. The mod is off by default.
3. Click **Make these changes** and start the game.

Hexed keeps a backup of each game file that it changes. **Settings, Backups and data** restores them, and also has **Undo everything in the game**.

### With and without the shop mod

|                     | With the mod                       | Without the mod                                                |
| ------------------- | ---------------------------------- | -------------------------------------------------------------- |
| Base builds         | Installed while the game is closed | Installed while the game is closed                             |
| Build for the match | Arrives when you open the shop     | Copied to the clipboard. Edit a build in the shop and paste it |
| Broker statistics   | In the app and under each item     | In the app                                                     |

> [!IMPORTANT]
> Four parts of version 1.9.0 have not been verified in a live match yet: the shop mod on the Deadlock update of December 24, the new Broker labels, the change from the base to the match build, and the change of language. The [changelog](CHANGELOG.md) lists what was not tested in each version.

## How it works

### Base build

The project publishes new builds every day, from matches at Oracle or higher, and the app installs them after 04:00. If they are not available, the app calculates them on your computer. Settings also offers Phantom, Ascendant and Eternus.

<p align="center"><img src="docs/images/build.webp" alt="The gun build of Haze, from the early game to Hyper Late" width="760"></p>

1. Hexed finds up to 500 players with at least 20 matches on the hero in the last 30 days.
2. It takes the published builds that these players use most and removes those with a clearly lower win rate. The one closest to what the players have bought since the last balance patch is the starting point.
3. Up to four more builds of the same style are added, so the result does not depend on one author.
4. An item stays when enough of these players buy it. Items with a larger effect than others of the same price come first.
5. Items follow the time at which players buy them. Hexed simulates the purchases with the souls and slots available at each minute, so that auto-buy does not stop.
6. The result is split into phases. Early Game is the lane, Mid Game goes to minute 25, and Late Game fills the slots. Hyper Late replaces weaker items in long matches. Each phase has optional items that auto-buy skips.

When a hero has too few matches since the last patch, Hexed uses the next rank below. If they are still too few, it uses the last 30 days, and then lower ranks. The app shows the rank, the period and the number of matches of each build.

### Match build

For each item, Hexed compares how often players buy it against a hero with how often they buy it in general. It then combines the results of the six enemies. The part that affects every item of the same price is removed, because some heroes only make matches longer.

The picture at the top shows Seven against Vindicta, Infernus, Lash, Venator, Drifter and Graves. These are the changes:

| Item              | Purchases against this team | Phase                                        |
| ----------------- | --------------------------- | -------------------------------------------- |
| Trophy Collector  | 1.2x                        | Early Game                                   |
| Dispel Magic      | 1.8x                        | Mid Game                                     |
| Counterspell      | 1.4x                        | Mid Game                                     |
| Plated Armor      | 1.6x                        | Late Game                                    |
| Bullet Resilience | 1.3x                        | Late Game. Toxic Bullets moves to Hyper Late |
| Lightning Scroll  | 1.3x                        | Hyper Late                                   |

Oracle or higher, November 26 to December 24, 2026.

- An item needs about 1.2x to enter. A match changes at most six items, and can add two more to Hyper Late. Expensive counters that find no slot are listed beside Hyper Late, and auto-buy skips them.
- If there are souls and a slot for the item, nothing leaves the build. Otherwise it replaces an item of the same phase and price that is less useful against this team, or a late item waits in Hyper Late.
- Items that define the hero always stay.
- The build does not change again until the match ends.
- If the base already fits the enemy team, the app says so and changes nothing.

The numbers describe what players buy. They do not prove that an item wins matches. [docs/CALCULATION.md](docs/CALCULATION.md) has the formulas and thresholds.

### Your selected build

Hexed does not replace a build that you chose. If the Hexed base is selected when the match starts, the game changes to its version for the enemy team. A build from another author, or one of your own, stays selected. For heroes without a selected build, Settings has "Start on the Hexed build when none is selected", which is off by default.

## Screens

Player names in the pictures are invented.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/board.webp" alt="Scoreboard of a match, with both teams"><br>Scoreboard of a match, opened from the history.</td>
    <td width="50%" valign="top"><img src="docs/images/board-builds.webp" alt="Items and abilities of a player in a match"><br>Items with the time of purchase, and the order of the abilities, for every player.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/planner.webp" alt="The planner, with Seven against six enemies"><br>Planner, with the heroes and items that do well against a team.</td>
    <td valign="top"><img src="docs/images/tiers.webp" alt="The tier list of the heroes"><br>Tier list of the heroes. Items have one too.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/lobby.webp" alt="Both teams of a match, with ranks"><br>Lobby, with both teams during a match. Steam friends have an icon of the same color.</td>
    <td valign="top"><img src="docs/images/broker.webp" alt="Broker items by grade"><br>Broker items of the Christmas event.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/heroes.webp" alt="The heroes, sorted by matches"><br>Heroes. Each page has the builds, matchups and most played community builds.</td>
    <td valign="top"><img src="docs/images/items.webp" alt="An item and the heroes that use it"><br>Items, with the heroes that build them and the phase.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/hero.webp" alt="The page of Lash, with a gun build in the top meta"><br>Hero page. The builds with the best win rates, and the ones that took off this week, have a mark.</td>
    <td valign="top"><img src="docs/images/settings.webp" alt="The settings, in a panel over the screen"><br>Settings, in a panel over the screen.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/profile.webp" alt="Rank, recent matches and statistics of a player"><br>Profile, with statistics by season, mode and hero.</td>
    <td valign="top"><img src="docs/images/search.webp" alt="Players in the search, sorted by rank"><br>Search of players by Steam name, account number or profile address.</td>
  </tr>
</table>

<details>
<summary>Christmas theme</summary>

The theme is on from December 1 to January 6. Settings, Look has the Classic theme.

<img src="docs/images/christmas.webp" alt="The match screen with the Christmas theme">
</details>

### Keyboard shortcuts

| Keys                                         | Action                                        |
| -------------------------------------------- | --------------------------------------------- |
| <kbd>Ctrl</kbd> <kbd>K</kbd>                 | Search heroes, items and players              |
| <kbd>Ctrl</kbd> <kbd>1</kbd> to <kbd>6</kbd> | Match, Lobby, Planner, Heroes, Items, Profile |
| <kbd>Ctrl</kbd> <kbd>,</kbd>                 | Settings                                      |

## Safety and privacy

Hexed does not read or change the memory of the game, inject code, or send keyboard and mouse input. It reads `console.log`, which the game writes, and the builds file in your Steam folder. It only changes or removes builds that it created.

The shop mod puts one file in the `addons` folder and a line in `gameinfo.gi`, and leaves the files of other mods as they are. Valve has no published rules about mods, so using it is at the risk of your account. Hexed works without the mod.

There is no account and no tracking. Hexed asks [deadlock-api](https://deadlock-api.com) for statistics, with your Steam account number, the players of your match, what you type in the search, and an API key if you added one. It asks Steam for profile pictures, and GitHub for new versions and the builds of the day. A new version is installed only with a valid signature of the project.

See the [privacy policy](PRIVACY.md) ([português](PRIVACY.pt-BR.md)), the [terms](TERMS.md) and the [security policy](SECURITY.md).

## Troubleshooting

| Problem                               | Solution                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Deadlock was not found                | In Settings, Game, choose the folder that contains `game`, usually `Steam\steamapps\common\Deadlock`.                |
| The builds are not in the game        | The game reads them when it opens. Close Deadlock, wait a minute for Hexed to write them, and open it again.         |
| There is no build for the match       | Open the shop once. Without the mod, paste the build from the clipboard.                                             |
| The build is different from yesterday | The base follows what high-rank players buy, and is calculated once a day.                                           |
| The window flickers or stays black    | In Settings, App, turn off Hardware acceleration.                                                                    |
| You want the original game files back | In Settings, Backups and data, open Backups and choose Restore.                                                      |
| You want to remove Hexed              | Use Settings, Backups and data, Undo everything in the game, then uninstall. The uninstaller also offers both steps. |

For anything else, [open an issue](https://github.com/1kookieh/hexed/issues/new/choose).

## Development

Hexed uses Electron, React and TypeScript. You need Node.js 22.15 or later.

```bash
git clone https://github.com/1kookieh/hexed.git
cd hexed
npm ci
npm run dev:ui   # interface with sample data
npm run dev      # full app, with a temporary folder in place of Steam
npm run check    # types, lint and tests
npm run dist     # installer, portable and zip, in release/
```

```mermaid
flowchart LR
  api[(deadlock-api)] --> data
  data["src/data<br>requests, limits, cache"] --> core["src/core<br>build calculation"]
  game["src/game<br>Steam, game log, shop mod"] --> main
  core --> main["src/main<br>main process"]
  main <--> renderer["src/renderer<br>interface"]
  main --> builds[(My Builds)]
```

- [Architecture](docs/ARCHITECTURE.md)
- [Build calculation](docs/CALCULATION.md)
- [Build import](docs/IMPORT.md) and [shop mod](docs/MOD.md)
- [Contributing](CONTRIBUTING.md)

## Credits

Match data and images come from [deadlock-api](https://deadlock-api.com). Parts of Hexed are based on [deadlock-build-sync](https://github.com/sxndmxn/deadlock-build-sync), [Deadlock Stats](https://github.com/PharellJay/deadlock-stats) and [Grimoire](https://github.com/Slush97/grimoire). [THIRD_PARTY.md](THIRD_PARTY.md) has the details.

## License

[GPL-3.0](LICENSE). Hexed is a fan project and is not made or endorsed by Valve. Deadlock, Steam and the hero art belong to Valve Corporation.
