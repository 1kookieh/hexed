<a id="readme-top"></a>

<div align="center">

<img src="docs/images/cover.webp" alt="Hexed. High-rank Deadlock builds, adjusted to every match">

[![Downloads][downloads-status]][releases-url]
[![GitHub Release][release-status]][latest-url]
[![Windows][windows-status]](#installation)
[![Checks][checks-status]][checks-url]
[![GitHub Issues][issues-status]][issues-url]
[![License][license-status]](LICENSE)
[![Built with Electron][electron-status]][electron-url]

A Windows app that puts a high-rank build for every Deadlock hero in the game, and adjusts it to the enemy team of each match.

<a href="https://github.com/1kookieh/hexed/releases/download/v2.0.0/Hexed-2.0.0-setup.exe"><img src="docs/images/readme/installer.svg" alt="Download the installer for Windows" height="56"></a>
<a href="https://github.com/1kookieh/hexed/releases/download/v2.0.0/Hexed-2.0.0-portable.exe"><img src="docs/images/readme/portable.svg" alt="Download the portable version" height="56"></a>
<a href="CHANGELOG.md"><img src="docs/images/readme/whats-new.svg" alt="What's new" height="56"></a>

[Player Guide](docs/GUIDE.md)
·
[Report Bug](https://github.com/1kookieh/hexed/issues/new?template=bug.yml)
·
[Request Feature](https://github.com/1kookieh/hexed/issues/new?template=idea.yml)

<img src="docs/images/match.webp" alt="The build of Seven for a match, with the items changed for the enemy team" width="820">

</div>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li><a href="#features">Features</a></li>
    <li><a href="#screenshots">Screenshots</a></li>
    <li><a href="#installation">Installation</a></li>
    <li><a href="#usage">Usage</a></li>
    <li><a href="#safety-and-privacy">Safety and Privacy</a></li>
    <li><a href="#development">Development</a></li>
    <li><a href="#translation">Translation</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

## Features

- **Base builds** - A build for every hero in **My Builds**, updated every day from high-rank matches, with buying order, imbue targets, ability points and sell order.
- **Match builds** - A copy of your build with the items that answer the six enemies, made once at the start of the match.
- **Planner** - Prepare a hero against any team before you queue.
- **Top builds** - The builds that took off this week and the ones that win most, marked on the hero and ready to copy.
- **Tier lists** - Heroes and items by patch and rank.
- **Lobby** - The rank, hero and Steam friends of the 12 players in your match.
- **Match history** - The scoreboard, the items of every player and the soul lead over time.
- **Broker** - Pick rate, win rate and grade of the Broker items during the Christmas event, in the app and in the game.
- **Discord Rich Presence** - Your hero, party size and elapsed time on your Discord profile.

The [player guide](docs/GUIDE.md#how-the-base-build-is-made) explains how the builds are made.

## Screenshots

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
</table>

<details>
  <summary>More screenshots</summary>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/lobby.webp" alt="Both teams of a match, with ranks"><br>Lobby, with both teams during a match. Steam friends have an icon of the same color.</td>
    <td valign="top"><img src="docs/images/broker.webp" alt="Broker items by grade"><br>Broker items of the Christmas event.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/heroes.webp" alt="The heroes, sorted by matches"><br>Heroes. Each page has the builds, matchups and most played community builds.</td>
    <td valign="top"><img src="docs/images/items.webp" alt="An item and the heroes that use it"><br>Items, with the heroes that build them and the phase.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/hero.webp" alt="The page of Lash, with the gun build in 4th place by win rate"><br>Hero page. The builds with the best win rates, and the ones that took off this week, have a mark.</td>
    <td valign="top"><img src="docs/images/settings.webp" alt="The settings, in a panel over the screen"><br>Settings, in a panel over the screen.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/profile.webp" alt="Rank, recent matches and statistics of a player"><br>Profile, with statistics by season, mode and hero.</td>
    <td valign="top"><img src="docs/images/search.webp" alt="Players in the search, sorted by rank"><br>Search of players by Steam name, account number or profile address.</td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/build.webp" alt="The gun build of Haze, from the early game to Hyper Late"><br>A base build, with the options and the sell order of each phase.</td>
    <td valign="top"><img src="docs/images/christmas.webp" alt="The match screen with the Christmas theme"><br>Christmas theme, from December 1 to January 6. Settings has the classic one.</td>
  </tr>
</table>

</details>

## Installation

You need Windows 10 or 11, and Deadlock on Steam. Get one of these files from [GitHub Releases][latest-url]:

- **`Hexed-<version>-setup.exe`** - Installer, recommended. Installs new versions by itself while Deadlock is closed.
- **`Hexed-<version>-portable.exe`** - Single file, no installation. Tells you when a new version is out and can install it.

The other files there are for the updates of the app. The optional shop mod also needs [Deadlock Mod Manager](https://deadlockmods.app).

> [!NOTE]
> The installer has no Windows code-signing certificate, so SmartScreen may stop the first launch. Choose **More info**, then **Run anyway**. [SECURITY.md](SECURITY.md#how-to-check-a-download) explains how to verify a download.

## Usage

1. Close Deadlock and open Hexed.
2. Choose what Hexed may change, and click **Make these changes**.
3. Start the game. The builds are in **My Builds**.

For help and support:

- [Player Guide](docs/GUIDE.md)
- [Troubleshooting](docs/GUIDE.md#troubleshooting)
- [Changelog](CHANGELOG.md)
- [Report Issues](https://github.com/1kookieh/hexed/issues)

> [!IMPORTANT]
> Some parts were tested outside the game, and not yet in a live match. The [changelog](CHANGELOG.md) names them in each version.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Safety and Privacy

- Hexed does not read or change the memory of the game, inject code, or send keyboard and mouse input.
- It keeps a backup of each game file that it changes, and only changes or removes builds that it created.
- There is no account and no tracking. The [player guide](docs/GUIDE.md#safety-and-privacy) lists what it asks from each service.
- A new version is installed only with a valid signature of the project.

See the [privacy policy](PRIVACY.md) ([português](PRIVACY.pt-BR.md)), the [terms](TERMS.md) and the [security policy](SECURITY.md).

> [!WARNING]
> **Shop mod**
>
> The shop mod is optional and off by default. Valve has no published rules about mods, so using it is at the risk of your account. Hexed works without it.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Development

You need [Node.js](https://nodejs.org/) 22.15 or later.

```bash
git clone https://github.com/1kookieh/hexed.git
cd hexed
npm ci
npm run dev:ui   # interface with sample data
npm run dev      # full app, with a temporary folder in place of Steam
npm run check    # types, lint and tests
npm run dist     # installer and portable, in release/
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
- [Releases](docs/RELEASE.md)

## Translation

<details>
  <summary>Supported languages</summary>

| Language                | Native name             |
| ----------------------- | ----------------------- |
| English (default)       | English                 |
| Portuguese (Brazil)     | Português (Brasil)      |
| Spanish (Latin America) | Español (Latinoamérica) |
| Spanish (Spain)         | Español (España)        |
| French                  | Français                |
| German                  | Deutsch                 |
| Polish                  | Polski                  |
| Turkish                 | Türkçe                  |
| Russian                 | Русский                 |
| Chinese (Simplified)    | 简体中文                |
| Korean                  | 한국어                  |
| Japanese                | 日本語                  |

</details>

The texts are in `src/core/words/`, one file for each language. To correct one, open a pull request or [an issue](https://github.com/1kookieh/hexed/issues/new/choose).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the setup and the rules of a pull request.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## License

This project is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE). Code from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).

**Disclaimer:** Hexed is a fan project and is not affiliated with Valve Corporation. Deadlock, Steam and the hero art belong to Valve Corporation.

## Acknowledgments

- **[deadlock-api](https://deadlock-api.com)** - Match data, statistics and images. Hexed would not exist without it.
- **[deadlock-build-sync](https://github.com/sxndmxn/deadlock-build-sync)**, **[Deadlock Stats](https://github.com/PharellJay/deadlock-stats)** and **[Grimoire](https://github.com/Slush97/grimoire)** - Parts of Hexed are based on them.
- **[Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager)** - Loads the shop mod. The structure of this page follows theirs.

<details>
  <summary>Open source libraries</summary>

- [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/) and [electron-vite](https://electron-vite.org/)
- [React](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vite.dev/) and [Vitest](https://vitest.dev/)
- [Zod](https://zod.dev/)
- [Fontsource](https://fontsource.org/), with Big Shoulders Display and Outfit

</details>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

[downloads-status]: https://img.shields.io/endpoint?url=https%3A%2F%2F1kookieh.github.io%2Fhexed%2Fdata%2Fdownloads.json
[releases-url]: https://github.com/1kookieh/hexed/releases
[release-status]: https://img.shields.io/github/v/release/1kookieh/hexed
[latest-url]: https://github.com/1kookieh/hexed/releases/latest
[checks-status]: https://img.shields.io/github/actions/workflow/status/1kookieh/hexed/check.yml?branch=main&label=checks
[checks-url]: https://github.com/1kookieh/hexed/actions/workflows/check.yml
[issues-status]: https://img.shields.io/github/issues/1kookieh/hexed
[issues-url]: https://github.com/1kookieh/hexed/issues
[license-status]: https://img.shields.io/github/license/1kookieh/hexed
[electron-status]: https://img.shields.io/badge/built_with-Electron-47848F?logo=electron&logoColor=white
[electron-url]: https://www.electronjs.org/
[windows-status]: https://img.shields.io/badge/Windows-10_and_11-0078D6
