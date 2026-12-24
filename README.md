<p align="center"><img src="resources/icon.svg" width="112" alt=""></p>
<h1 align="center">Hexed</h1>
<p align="center">High-rank Deadlock builds in your account, changed for the team you play against.</p>
<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases/latest"><b>Download</b></a> &nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

![The Match screen: Calico against six enemies, with the items that changed](docs/images/match.jpg)

Hexed puts builds in **My Builds** inside Deadlock, so you never copy a list of items by hand.

- **Two builds for every hero that has two styles.** They come from high-rank players, with weight for the ones who main the hero. They are updated once a day.
- **The same builds again, changed for your match.** When a match starts, Hexed reads the six enemies and puts the right answers inside the build, at the point where you can pay for them.
- **Ready for auto-buy.** Items are in purchase order, components come before upgrades, and imbues are already chosen.
- **A reason for each change.** Every number shows how many matches it comes from.

| | |
|---|---|
| ![A build, phase by phase](docs/images/build.jpg) | ![The planner](docs/images/planner.jpg) |
| **Build.** Early, mid, late and hyper late, with options beside each phase. | **Planner.** Choose any six enemies and see who and what does well against them. |
| ![Heroes](docs/images/heroes.jpg) | ![Items](docs/images/items.jpg) |
| **Heroes.** Win rate, pick rate and styles. | **Items.** Who buys each item, and when. |
| ![Your profile](docs/images/profile.jpg) | ![Settings](docs/images/settings.jpg) |
| **Profile.** Your rank, your last matches and your heroes. | **Settings.** Everything on one page. |

## Install

Windows 10 or 11, with Steam and Deadlock.

| File | For |
|---|---|
| `Hexed-x.y.z-setup.exe` | Most people. It updates itself. |
| `Hexed-x.y.z-portable.exe` | One file, nothing to install. |
| `Hexed-x.y.z.zip` | A folder to unpack where you want. |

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
- It asks deadlock-api for statistics. For your profile it sends the ID of your Steam account, and nothing else about you.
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

To publish a version: change `version` in `package.json`, push a tag such as `v1.0.1`, wait for the draft release, then publish it. Installed copies find it in a few hours.

## Credits and license

Statistics and images come from [deadlock-api](https://deadlock-api.com), a community project. Code under [GPL-3.0-only](LICENSE); other parts in [THIRD_PARTY.md](THIRD_PARTY.md).

Hexed is made by a fan. It is not affiliated with or endorsed by Valve. Deadlock and its art belong to Valve Corporation.
