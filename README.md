<a id="readme-top"></a>

<div align="center">

<p><img src="docs/images/cover.webp" alt="Hexed. High-rank Deadlock builds, adjusted to every match"></p>

**Hexed is a Windows app that puts a high-rank build for every Deadlock hero in the game, and adjusts it to the enemy team of each match.**

<a href="https://github.com/1kookieh/hexed/releases/download/v2.2.6/Hexed-2.2.6-installer.exe"><img src="docs/images/readme/installer.svg" alt="Download the installer for Windows" height="56"></a>
<a href="https://apps.microsoft.com/detail/9PNDDV7C6XH5"><img src="docs/images/readme/store.svg" alt="Get Hexed Companion on Microsoft Store" height="56"></a>
<a href="https://github.com/1kookieh/hexed/releases/download/v2.2.6/Hexed-2.2.6-portable.exe"><img src="docs/images/readme/portable.svg" alt="Download the portable version" height="56"></a>

<a href="https://hexedcompanion.vercel.app"><img src="docs/images/readme/website.svg" alt="Website of Hexed" height="40"></a>
<a href="docs/GUIDE.md"><img src="docs/images/readme/guide.svg" alt="Player guide" height="40"></a>
<a href="docs/GUIDE.md#troubleshooting"><img src="docs/images/readme/troubleshooting.svg" alt="Troubleshooting" height="40"></a>
<a href="CHANGELOG.md"><img src="docs/images/readme/whats-new.svg" alt="What's new in each version" height="40"></a>
<a href="https://github.com/1kookieh/hexed/issues/new?template=bug.yml"><img src="docs/images/readme/bug.svg" alt="Report a bug" height="40"></a>
<a href="https://github.com/1kookieh/hexed/issues/new?template=idea.yml"><img src="docs/images/readme/idea.svg" alt="Suggest an idea" height="40"></a>

[![Release][release-status]][latest-url]
[![Downloads][downloads-status]][releases-url]
[![Checks][checks-status]][checks-url]
[![License][license-status]](LICENSE)

<img src="docs/images/match.webp" alt="The match screen: the build of Seven, with the six enemies at the top and the items changed for them" width="820">

</div>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li><a href="#features">Features</a></li>
    <li><a href="#installation">Installation</a></li>
    <li><a href="#shop-mod">Shop Mod</a></li>
    <li><a href="#help">Help</a></li>
    <li><a href="#safety-and-privacy">Safety and Privacy</a></li>
    <li><a href="#development">Development</a></li>
    <li><a href="#translation">Translation</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

## Features

When a match starts, Hexed reads the enemy team and makes a copy of your build with the items that answer those six heroes. With the shop mod, it also adjusts for your lane and when an enemy gets far ahead in souls, without moving what you already bought.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/hero.webp" alt="The page of Lash, with the gun build in 4th place by win rate"><br><strong>Base builds</strong><br>A build for every hero in My Builds, updated every day from high-rank matches. The ones that win most, or took off this week, have a mark.</td>
    <td width="50%" valign="top"><img src="docs/images/planner.webp" alt="The planner, with Seven against six enemies"><br><strong>Planner</strong><br>Prepare a hero against any team before you queue, with the heroes and items that do well against it.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/lobby.webp" alt="Both teams of a match, with ranks"><br><strong>Lobby</strong><br>The rank, hero and Steam friends of the 12 players in your match.</td>
    <td width="50%" valign="top"><img src="docs/images/tiers.webp" alt="The tier list of the heroes"><br><strong>Tier lists</strong><br>Heroes and items by patch and rank.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/board.webp" alt="Scoreboard of a match, with both teams"><br><strong>Match history</strong><br>The scoreboard and the soul lead over time of each match.</td>
    <td width="50%" valign="top"><img src="docs/images/board-builds.webp" alt="Items and abilities of a player in a match"><br><strong>Builds of every player</strong><br>Items with the time of purchase, and the order of the abilities.</td>
  </tr>
</table>

Hexed also has:

- **Street Brawl** - Hero and item tier lists, ability upgrade orders, and in-game grades on the draft cards.
- **In-game overlay** - Optional objective timers beside the minimap, ultimate timers under portraits, and next-ability marks in Street Brawl.
- **Discord Rich Presence** - Your hero, party size and elapsed time on your Discord profile.
- **12 languages** - The [full list](#translation) is below.

The player guide explains [how the builds are made](docs/GUIDE.md#how-the-base-build-is-made).

<details>
  <summary>More screenshots</summary>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/build.webp" alt="The gun build of Haze, from the early game to Hyper Late"><br>A base build, with the options and the sell order of each phase.</td>
    <td width="50%" valign="top"><img src="docs/images/item-tiers.webp" alt="The tier list of the items"><br>Items by grade, for all heroes or for one.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/heroes.webp" alt="The heroes, sorted by matches"><br>Heroes. Each page has the builds, matchups and most played community builds.</td>
    <td width="50%" valign="top"><img src="docs/images/items.webp" alt="An item and the heroes that use it"><br>Items, with the heroes that build them and the phase.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/profile.webp" alt="Rank, recent matches and statistics of a player"><br>Profile, with statistics by season, mode and hero.</td>
    <td width="50%" valign="top"><img src="docs/images/search.webp" alt="Players in the search, sorted by rank"><br>Search of players by Steam name, account number or profile address.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/christmas.webp" alt="The match screen with the Christmas theme"><br>Christmas theme, from December 1 to January 6. Settings has the classic one.</td>
    <td width="50%" valign="top"><img src="docs/images/settings.webp" alt="The settings, in a panel over the screen"><br>Settings, in a panel over the screen.</td>
  </tr>
</table>

</details>

Player names in the pictures are invented.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Installation

You need Windows 10 or 11, and Deadlock on Steam.

<a href="https://github.com/1kookieh/hexed/releases/download/v2.2.6/Hexed-2.2.6-installer.exe"><img src="docs/images/readme/installer.svg" alt="Download the installer for Windows" height="56"></a>
<a href="https://apps.microsoft.com/detail/9PNDDV7C6XH5"><img src="docs/images/readme/store.svg" alt="Get Hexed Companion on Microsoft Store" height="56"></a>
<a href="https://github.com/1kookieh/hexed/releases/download/v2.2.6/Hexed-2.2.6-portable.exe"><img src="docs/images/readme/portable.svg" alt="Download the portable version" height="56"></a>

- **Installer** - Installs new versions by itself while Deadlock is closed.
- **Portable** - Tells you when a new version is out and can install it.
- **[Microsoft Store](https://apps.microsoft.com/detail/9PNDDV7C6XH5)** - Signed by Microsoft (no SmartScreen warning) and updated through the Store as **Hexed Companion**.

1. Close Deadlock and open Hexed.
2. Choose what Hexed may change, and click **Make these changes**.
3. Start the game. The builds are in **My Builds**.

> [!NOTE]
> The installer has no Windows code-signing certificate, so SmartScreen may stop the first launch. Choose **More info**, then **Run anyway**. [SECURITY.md](SECURITY.md#how-to-check-a-download) explains how to verify a download.

Older versions are in [GitHub Releases][releases-url].

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Shop Mod

With the shop mod, the build of the match arrives when you open the shop. Without it, Hexed copies the build and you paste it in the shop.

The mod is optional. Hexed installs it in the first setup, unless you uncheck it, or later in **Settings, Game**. It leaves the files of other mods as they are.

> [!WARNING]
> Valve has no published rules about mods, so using one is at the risk of your account. Hexed works without it.

The shop mod requires Deadlock Mod Manager, a separate project that installs and manages mods.

<a href="https://deadlockmods.app"><img src="docs/images/readme/mod-manager.svg" alt="Open the site of Deadlock Mod Manager" height="56"></a>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Help

| You want to                     | Go to                                                                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Learn how to use Hexed          | [Player guide](docs/GUIDE.md)                                                                                     |
| Fix something that fails        | [Troubleshooting](docs/GUIDE.md#troubleshooting)                                                                  |
| Know what changed               | [Changelog](CHANGELOG.md)                                                                                         |
| Report a bug or suggest an idea | [New issue](https://github.com/1kookieh/hexed/issues/new/choose), or "Report a bug" in the app, no account needed |
| Report a security problem       | [Private report](https://github.com/1kookieh/hexed/security/advisories/new)                                       |

> [!IMPORTANT]
> Some parts were tested outside the game, and not yet in a live match. The [changelog](CHANGELOG.md) names them in each version.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Safety and Privacy

- Hexed does not read or change the memory of the game, inject code, or send keyboard and mouse input.
- It keeps a backup of each game file that it changes, and only changes or removes builds that it created.
- There is no account and no ads. Hexed asks once whether to share anonymous usage data once a day (version, Windows, language, minimum rank, options in use, and basic app performance such as memory, startup time and coarse RAM/CPU tier; never your name, Steam account or matches), and Settings turns it off. The [player guide](docs/GUIDE.md#safety-and-privacy) lists what it sends to each service.
- A new version is installed only with a valid signature of the project.

See the [privacy policy](PRIVACY.md) ([português](PRIVACY.pt-BR.md)), the [terms](TERMS.md) and the [security policy](SECURITY.md).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Development

You need [Node.js](https://nodejs.org/) 22.18 or later.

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
- **[Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager)** - The structure of this page follows theirs.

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

[release-status]: https://img.shields.io/github/v/release/1kookieh/hexed?style=for-the-badge&labelColor=26232f&color=c8102e
[latest-url]: https://github.com/1kookieh/hexed/releases/latest
[downloads-status]: https://img.shields.io/endpoint?url=https%3A%2F%2F1kookieh.github.io%2Fhexed%2Fdata%2Fdownloads.json&style=for-the-badge&labelColor=26232f&color=c8102e
[releases-url]: https://github.com/1kookieh/hexed/releases
[checks-status]: https://img.shields.io/github/actions/workflow/status/1kookieh/hexed/check.yml?branch=main&label=checks&style=for-the-badge&labelColor=26232f
[checks-url]: https://github.com/1kookieh/hexed/actions/workflows/check.yml
[license-status]: https://img.shields.io/github/license/1kookieh/hexed?style=for-the-badge&labelColor=26232f&color=6b4fa0
