<h1 align="center"><img src="docs/images/banner.svg" alt="Hexed" width="560"></h1>
<p align="center">High-rank Deadlock builds in your account, changed for the team you play against.</p>
<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases/latest"><b>Download</b></a> &nbsp;
  <a href="#install">Install</a> &nbsp;
  <a href="#screens">Screens</a> &nbsp;
  <a href="CHANGELOG.md">What is new</a> &nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

![A tour of Hexed: the match, the lobby, the heroes, a build, the items and the profile](docs/images/tour.gif)

Hexed puts builds in **My Builds** inside Deadlock, so you never copy a list of items by hand.

- **Two builds for every hero that has two styles.** They come from high-rank players, with weight for the ones who main the hero. They are updated once a day.
- **The same builds again, changed for your match.** When a match starts, Hexed reads the six enemies and puts the right answers inside the build, at the point where you can pay for them.
- **Ready for auto-buy.** Items are in purchase order, components come before upgrades, and imbues are already chosen.
- **A reason for each change.** Every number shows how many matches it comes from.

## Screens

### Match

Your hero, the six enemies, and what changed in the build because of them.

![Calico against six enemies, with the items that changed](docs/images/match.jpg)

### Planner

Choose any six enemies. Hexed shows which heroes do well against them, what everybody buys, and your build for that team.

![Choosing six enemies and a hero in the planner](docs/images/planner.gif)

### Lobby

Your party in the Hideout, and both teams during a match: rank, hero, and who plays with friends.

![Both teams with their heroes, names and ranks](docs/images/lobby.jpg)

### And the rest

|                                             |                                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| ![Heroes](docs/images/heroes.jpg)           | ![A build, phase by phase](docs/images/build.jpg)                           |
| **Heroes.** Win rate, pick rate and styles. | **Build.** Early, mid, late and hyper late, with options beside each phase. |
| ![Items](docs/images/items.jpg)             | ![Your profile](docs/images/profile.jpg)                                    |
| **Items.** Who buys each item, and when.    | **Profile.** Your rank, your heroes and your last matches.                  |
| ![Settings](docs/images/settings.jpg)       | ![The Christmas theme](docs/images/christmas.jpg)                           |
| **Settings.** Everything on one page.       | **Christmas.** It snows until January 6. You can change to Classic.         |

The names in these pictures are made up.

## Install

Windows 10 or 11, with Steam and Deadlock.

| File                       | For                                |
| -------------------------- | ---------------------------------- |
| `Hexed-x.y.z-setup.exe`    | Most people. It updates itself.    |
| `Hexed-x.y.z-portable.exe` | One file, nothing to install.      |
| `Hexed-x.y.z.zip`          | A folder to unpack where you want. |

1. Close Deadlock and Steam.
2. Open Hexed and click **Set up everything**. It finds the game, adds `-condebug` to the launch options, installs a small shop mod and puts the builds in your account. You can choose the game folder yourself.
3. Play. The builds of each match show up by themselves in the shop.

Windows may warn that the app has no known publisher, because the files are not signed.

Without the mod everything else works, and the match build goes to the clipboard: in the shop, edit a build, paste and save.

### Updates

The installed app looks for a new version when it opens and downloads it in the background, never during a match. A button then offers to restart. The portable and zip copies open the download page. You can turn this off in Settings, App.

## What it touches

- It reads `console.log`, which the game writes. It does not read or change the memory of the game, and does not press keys for you.
- Before each write to a Steam or game file it makes a backup, which you can restore in Settings, Backups.
- It asks deadlock-api for statistics. For your profile it sends the ID of your Steam account. For the lobby it sends the IDs of the players in your match or party, to read their names, pictures and ranks. Nothing else about you.
- It only changes builds with its own name and marker. Yours stay as they are.
- The mod takes a file name that no other mod uses. Valve does not support mods, so use it at your own risk.

## Develop

Node.js 22.15 or later.

```bash
npm install
npm run dev:ui   # the screens, with sample data
npm run dev      # the whole app, on a test copy of Steam in the temporary folder
npm run check    # types, lint and tests
npm run dist     # installer, portable and zip in release/
```

[Architecture](docs/ARCHITECTURE.md), [how a build is calculated](docs/CALCULATION.md), [the mod](docs/MOD.md).

To publish a version: change `version` in `package.json`, push a tag such as `v1.1.1`, wait for the draft release, then publish it. Installed copies find it in a few hours.

## Credits and license

Statistics and images come from [deadlock-api](https://deadlock-api.com), a community project. Code under [GPL-3.0-only](LICENSE); other parts in [THIRD_PARTY.md](THIRD_PARTY.md).

Hexed is made by a fan. It is not affiliated with or endorsed by Valve. Deadlock and its art belong to Valve Corporation.
