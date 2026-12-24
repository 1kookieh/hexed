![Hexed. Deadlock builds that know who you are up against](docs/images/cover.jpg)

<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases/latest"><img src="docs/images/download.svg" alt="Download for Windows" height="44"></a>
  <a href="CHANGELOG.md"><img src="docs/images/whats-new.svg" alt="What's new in 1.2" height="44"></a>
</p>
<p align="center">
  Windows 10 and 11, free, <a href="LICENSE">GPL-3.0</a><br>
  <a href="#install">Install</a> | <a href="#how-a-build-is-made">How a build is made</a> | <a href="#how-hexed-picks-items-for-your-match">Items for your match</a> | <a href="#questions">Questions</a> | <a href="#when-something-goes-wrong">Help</a>
</p>

Hexed keeps a good build for every Deadlock hero in your **My Builds** tab. When a match starts, it looks at the six heroes on the other side and gives you a second copy with the items that this team calls for. You open the shop and it is there, in buying order, ready for auto-buy.

![A tour of the app](docs/images/tour.gif)

## A match with Hexed

You pick Calico. The other team has Mirage and Silver in your lane, then Haze, McGinnis, Venator and Kelvin. That is a lot of bullets, so by the time you open the shop the spirit build has five changes:

![Calico against six enemies, with five items changed for this team](docs/images/match.jpg)

Metal Skin and Juggernaut join the late game. Bullet Resilience takes the place of Spirit Resilience, which does little against this team. Battle Vest goes into the lane, and Plated Armor waits in Hyper Late in case the match gets there. The gun build of Calico gets its own four changes. After that the build stays still until the match ends, so nothing moves while you are shopping.

## How a build is made

Every hero has a base build, and a hero that people play in two ways, such as Calico with spirit or with guns, has two. Hexed makes them again every day at 04:00, or when you open it later that day.

![The whole spirit build of Calico, from the lane to Hyper Late](docs/images/build.jpg)

1. Find the people who know the hero. Up to 500 players at Oracle or above, or the rank you choose, with at least 20 matches on the hero in the last 30 days.
2. Choose a starting build. Hexed takes the published builds that those players use the most, and leaves out the ones that clearly win less. Of the others, it picks the one closest to what those players buy since the last patch, because many builds were written before it.
3. Keep what they buy. Authors list more than anybody has time to buy. An item stays when both the players of that build and the rest of those players buy it, and items that help more than others of the same price come first.
4. Put it in order. Items follow the time when players buy them. Hexed then plays the queue against the souls and the slots that you have at each minute, so auto-buy does not get stuck. Components come before upgrades, and imbues already have their ability. The ability points follow the order that most players of the build take.
5. Split it into phases. Early is the lane, mid goes to minute 25, and late fills your slots. Hyper Late is for long matches and replaces weaker items. Next to each phase are a few options that auto-buy leaves alone, and Late and Hyper Late each list what to sell, in order.

Matches count from the last big balance patch, so an item that was nerfed does not live off its old numbers. If a hero has too few matches since then, Hexed looks one rank lower before it looks at older matches. The app always shows the rank, the dates and the number of matches.

## How Hexed picks items for your match

Hexed looks for the items that people buy more than usual against these heroes.

Say that players buy Metal Skin in 2 of every 100 matches, but in 4 of every 100 when Haze is on the other side. Haze doubles it. Hexed has that number for each item against each enemy, and puts the six enemies together. One hero alone rarely has enough matches for the rarer items, so purchases of all heroes fill the gap.

This is what came out for the match above:

| Item              | Against this team    | What Hexed did             |
| ----------------- | -------------------- | -------------------------- |
| Metal Skin        | bought 2.0x as often | added to the late game     |
| Plated Armor      | 1.9x                 | first item of Hyper Late   |
| Bullet Resilience | 1.7x                 | replaced Spirit Resilience |
| Juggernaut        | 1.6x                 | moved up from Hyper Late   |
| Battle Vest       | 1.2x                 | added to the lane          |

An item needs about 1.2x to get in, and a match changes at most six. Then it has to fit:

- If you have the souls and a slot for it, it is one more item and nothing leaves.
- If not, it takes the place of an item of the same phase and price that this team makes less useful. That item becomes an option.
- In the late game, an item that does nothing special against this team can wait in Hyper Late.
- The items that define the hero never leave.

New items go where you can pay for them, in the middle of the phase and not in a pile at the end. In the lane, the two heroes in front of you count double when the items are ranked.

On 352 enemy teams, drawn the way heroes show up in real matches, 93% changed the build, with about three items for each team. For the rest the base was already right, and the app tells you so.

These numbers show what good players buy. They do not prove that an item wins games. The formulas and every threshold are in [docs/CALCULATION.md](docs/CALCULATION.md).

## Around the app

### Planner

Put any six heroes on the other side, with no match running. You get the heroes that do well against them, what everybody buys, and your own build for that team.

![Choosing six enemies in the planner](docs/images/planner.gif)

### Lobby

Your party while you wait in the Hideout, then both teams with rank and hero once the match is on. Players who are friends on Steam have an icon of the same color.

![Both teams of a match](docs/images/lobby.jpg)

### Heroes, items and your profile

<table>
  <tr>
    <td width="50%"><img src="docs/images/heroes.jpg" alt="The heroes, sorted by matches"><br>Every hero with win rate, pick rate and ways to play. Open one for its builds, ability order, best and worst matchups, and the most played community builds.</td>
    <td width="50%"><img src="docs/images/items.jpg" alt="An item and the heroes that use it"><br>Pick an item and see which heroes build it, and when they buy it.</td>
  </tr>
  <tr>
    <td><img src="docs/images/profile.jpg" alt="Rank, recent matches and heroes of a player"><br>Your rank with its points, your statistics by season, mode and hero, and every match with the build that Hexed made for it.</td>
    <td><img src="docs/images/christmas.jpg" alt="The Christmas theme"><br>It snows until January 6. If that is not your thing, Settings has the Classic look.</td>
  </tr>
</table>

Player names in these pictures are made up.

## Install

Get a file from the [latest release](https://github.com/1kookieh/hexed/releases/latest):

| File                       |                                                                               |
| -------------------------- | ----------------------------------------------------------------------------- |
| `Hexed-1.2.0-setup.exe`    | The installer. Pick this one if you are not sure. It keeps itself up to date. |
| `Hexed-1.2.0-portable.exe` | A single file that runs from anywhere.                                        |
| `Hexed-1.2.0.zip`          | The same app in a folder.                                                     |

Close Deadlock and Steam, open Hexed and click **Set up everything**. It finds the game by itself, puts the builds in your account and adds a small shop mod. Then play as usual.

> [!NOTE]
> The files are not signed, so Windows SmartScreen may stop the first launch. Click **More info**, then **Run anyway**.

> [!IMPORTANT]
> Hexed is young. It was tested with a simulated game and copies of the game files, and not yet in live matches. Hexed saves a backup of each game file before it writes, and Settings, Backups puts it back.

### Keys

|                                              |                                               |
| -------------------------------------------- | --------------------------------------------- |
| <kbd>Ctrl</kbd> <kbd>K</kbd>                 | Find a hero or an item                        |
| <kbd>Ctrl</kbd> <kbd>1</kbd> to <kbd>6</kbd> | Match, Lobby, Planner, Heroes, Items, Profile |
| <kbd>Ctrl</kbd> <kbd>,</kbd>                 | Settings                                      |

## Questions

<details>
<summary><b>Can I get banned?</b></summary>

Hexed does not read or change the memory of the game, inject code or press keys. It reads `console.log`, which the game writes, and the builds file in your Steam folder. The shop mod is a normal add-on file, like a skin. Valve does not officially support mods and nobody can promise you what they will do, so the choice is yours. Hexed also works without the mod.
</details>

<details>
<summary><b>What do I lose without the mod?</b></summary>

Only the last step. The base builds still go in by themselves. The build of the match goes to your clipboard: in the shop, edit a build, paste and save.
</details>

<details>
<summary><b>Will it touch my own builds?</b></summary>

No. It only changes builds that it made. To take those out, go to Settings, Builds, Remove the Hexed builds.
</details>

<details>
<summary><b>I already use other mods</b></summary>

Hexed looks at the mods in the game folder and takes a file name that is free. Settings, Game and mods lists what it found.
</details>

<details>
<summary><b>What does it send, and to whom?</b></summary>

It asks [deadlock-api](https://deadlock-api.com) for statistics. Your profile needs the ID of your Steam account, and the lobby needs the IDs of the players in it, to get names, pictures and ranks. It asks GitHub for new versions. There is no account and no tracking.
</details>

<details>
<summary><b>Why is my build different from yesterday?</b></summary>

The base follows what good players do, and that moves, mostly after a patch. It changes once a day and never during a match.
</details>

<details>
<summary><b>Can I use it with a lower rank?</b></summary>

Yes. Settings, Builds has every rank, from All ranks to Eternus. Lower ranks have more matches, and higher ones are closer to how the best play.
</details>

## When something goes wrong

| What you see                       | What to do                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Deadlock was not found             | Settings, Game and mods. Choose the folder that has `game` inside, usually `Steam\steamapps\common\Deadlock`.        |
| Builds do not show up in the game  | The game only reads them when it opens. Close Deadlock, give Hexed a minute to write them, then open the game again. |
| No build for the match             | Open the shop once, because the build goes in there. Without the mod, paste it from the clipboard.                   |
| The window flickers or stays black | Settings, App, turn off Hardware acceleration.                                                                       |
| You want the old game files back   | Settings, Backups, Restore.                                                                                          |

Still stuck? [Open an issue](https://github.com/1kookieh/hexed/issues/new/choose) and say what you saw.

## Build it yourself

You need Node.js 22.15 or later.

```bash
git clone https://github.com/1kookieh/hexed.git
cd hexed
npm install
npm run dev:ui   # the screens, with sample data
npm run dev      # the whole app, on a test copy of Steam
npm run check    # types, lint and tests
npm run dist     # installer, portable and zip, in release/
```

```text
src/core/       how builds are made and written, with no network or disk
src/data/       deadlock-api, its limits and the cache
src/game/       Steam, the game log and the shop mod package
src/main/       the Electron process that runs it all
src/renderer/   the screens, in React
mod/            the shop mod
```

More in [architecture](docs/ARCHITECTURE.md), [the mod](docs/MOD.md) and [how builds get into the game](docs/IMPORT.md). Fixes and ideas are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Thanks

To [deadlock-api](https://deadlock-api.com) for the match data and images, and to [deadlock-build-sync](https://github.com/sxndmxn/deadlock-build-sync), [Deadlock Stats](https://github.com/PharellJay/deadlock-stats) and [Grimoire](https://github.com/Slush97/grimoire), which worked out parts of this first. Details in [THIRD_PARTY.md](THIRD_PARTY.md).

Hexed is a fan project under [GPL-3.0](LICENSE). It is not made or endorsed by Valve. Deadlock, Steam and the hero art belong to Valve Corporation.
