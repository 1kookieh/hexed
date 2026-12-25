<a id="top"></a>

<p align="center"><img src="docs/images/cover.webp" alt="Hexed. Deadlock builds that know who you are up against"></p>

<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases/download/v1.8.0/Hexed-1.8.0-setup.exe"><img src="docs/images/readme/installer.svg" alt="Download the installer for Windows" height="56"></a>
  <a href="https://github.com/1kookieh/hexed/releases/download/v1.8.0/Hexed-1.8.0-portable.exe"><img src="docs/images/readme/portable.svg" alt="Download the portable version" height="56"></a>
  <a href="CHANGELOG.md"><img src="docs/images/readme/whats-new.svg" alt="What's new" height="56"></a>
</p>

<p align="center">
  <a href="https://github.com/1kookieh/hexed/releases"><img src="docs/images/readme/version.svg" alt="Version 1.8.0"></a>
  <a href="#install"><img src="docs/images/readme/windows.svg" alt="Windows 10 and 11"></a>
  <a href="https://github.com/1kookieh/hexed/actions/workflows/check.yml"><img src="https://github.com/1kookieh/hexed/actions/workflows/check.yml/badge.svg?branch=main" alt="Checks" height="28"></a>
  <a href="LICENSE"><img src="docs/images/readme/license.svg" alt="License GPL-3.0"></a>
  <a href="https://deadlock-api.com"><img src="docs/images/readme/data.svg" alt="Data from deadlock-api"></a>
  <br>
  <a href="#build-it-yourself"><img src="docs/images/readme/electron.svg" alt="Electron 45"></a>
  <a href="#build-it-yourself"><img src="docs/images/readme/react.svg" alt="React 19"></a>
  <a href="#build-it-yourself"><img src="docs/images/readme/typescript.svg" alt="TypeScript 6"></a>
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp;|&nbsp;
  <a href="#how-hexed-picks-items-for-your-match">Items for your match</a> &nbsp;|&nbsp;
  <a href="#how-a-build-is-made">How a build is made</a> &nbsp;|&nbsp;
  <a href="#around-the-app">Screens</a> &nbsp;|&nbsp;
  <a href="#questions">Questions</a> &nbsp;|&nbsp;
  <a href="#when-something-goes-wrong">Help</a>
</p>

Hexed keeps a good build for every Deadlock hero in your **My Builds** tab. When a match starts, it looks at the six heroes on the other side and gives you a second copy with the items that this team calls for. You open the shop and it is there, in buying order, ready for auto-buy.

<p align="center"><img src="docs/images/tour.webp" alt="A tour of the app"></p>

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-match.svg" alt="" height="48"><br><b>A build for the match</b><br>Up to six items change for the six heroes on the other side, once, when the match starts.</td>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-heroes.svg" alt="" height="48"><br><b>A base for every hero</b><br>Made every morning from what high rank mains of the hero buy since the last big patch.</td>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-items.svg" alt="" height="48"><br><b>Ready for auto-buy</b><br>Items in buying order, imbues with their ability, ability points, and what to sell.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-planner.svg" alt="" height="48"><br><b>Planner and tier lists</b><br>Try any hero against any team before you queue, and see heroes and items from S to F.</td>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-lobby.svg" alt="" height="48"><br><b>Lobby</b><br>Rank, hero and friends of the 12 players.</td>
    <td width="33%" valign="top"><img src="docs/images/readme/icon-person.svg" alt="" height="48"><br><b>Players</b><br>Your statistics by season, mode and hero. Search any other player by name.</td>
  </tr>
</table>

## A match with Hexed

You pick Seven. The other team has Vindicta and Infernus in your lane, then Lash, Venator, Drifter and Graves. By the time you open the shop, the build has five changes:

<p align="center"><img src="docs/images/match.webp" alt="Seven against six enemies, with five items changed for this team"></p>

Trophy Collector goes into the lane. Dispel Magic and Counterspell come in the mid game, for Infernus, Drifter and the ultimate of Lash. Plated Armor and Bullet Resilience open Hyper Late, in case the match gets there. After that the build stays still until the match ends, so nothing moves while you are shopping.

## How Hexed picks items for your match

Hexed looks for the items that people buy more than usual against these heroes.

Say that players buy Metal Skin in 2 of every 100 matches, but in 4 of every 100 when Haze is on the other side. Haze doubles it. Hexed has that number for each item against each enemy, and puts the six enemies together. One hero alone rarely has enough matches for the rarer items, so purchases of all heroes fill the gap.

This is what came out for the match above:

| Item              | Against this team    | What Hexed did        |
| ----------------- | -------------------- | --------------------- |
| Dispel Magic      | bought 1.9x as often | added to the mid game |
| Plated Armor      | 1.6x                 | added to Hyper Late   |
| Counterspell      | 1.4x                 | added to the mid game |
| Trophy Collector  | 1.3x                 | added to the lane     |
| Bullet Resilience | 1.3x                 | added to Hyper Late   |

Against some heroes every expensive item sells more, only because those matches last longer. Hexed takes that part off, so an item has to stand out from the others of its price.

An item needs about 1.2x to get in, and a match changes at most six. Then it has to fit:

- If you have the souls and a slot for it, it is one more item and nothing leaves.
- If not, it takes the place of an item of the same phase and price that this team makes less useful. That item becomes an option.
- In the late game, an item that does nothing special against this team can wait in Hyper Late.
- The items that define the hero never leave.

New items go where you can pay for them, in the middle of the phase and not in a pile at the end. In the lane, the two heroes in front of you count double when the items are ranked.

On 192 random enemy teams for eight popular heroes, that made about three changes per team. When the base is already right, the app tells you so.

These numbers show what good players buy. They do not prove that an item wins games. The formulas and every threshold are in [docs/CALCULATION.md](docs/CALCULATION.md).

## How a build is made

Every hero has a base build, and a hero that people play in up to three ways, such as Drifter with guns, spirit or melee, has one for each way. Hexed makes them again every day at 04:00, or when you open it later that day.

<p align="center"><img src="docs/images/build.webp" alt="The whole gun build of Haze, from the lane to Hyper Late"></p>

1. Find the people who know the hero. Up to 500 players at Oracle or above, or the rank you choose, with at least 20 matches on the hero in the last 30 days.
2. Choose a starting build. Hexed takes the published builds that those players use the most, and leaves out the ones that clearly win less. Of the others, it picks the one closest to what those players buy since the last patch, because many builds were written before it.
3. Join the others. Up to four more good builds that play in the same way count too, so the taste of one author weighs less.
4. Keep what they buy. Authors list more than anybody has time to buy. An item stays when enough of the players of those builds and of the people who know the hero buy it, and items that help more than others of the same price come first.
5. Put it in order. Items follow the time when players buy them. Hexed then plays the queue against the souls and the slots that you have at each minute, so auto-buy does not get stuck. Components come before upgrades, and imbues already have their ability. The ability points follow the order that most players of the build take, and no point waits for an unlock.
6. Split it into phases. Early is the lane, mid goes to minute 25, and late fills your slots. Hyper Late is for long matches and replaces weaker items. Next to each phase are a few options that auto-buy leaves alone, and Late and Hyper Late each list what to sell, in order.

Matches count from the last big balance patch, so an item that was nerfed does not live off its old numbers. If a hero has too few matches since then, Hexed looks one rank lower before it looks at older matches. The app always shows the rank, the dates and the number of matches.

## Around the app

### Tier lists

Heroes and items from S to F. Heroes count their win rate and how many people play them. Items count what one purchase adds to the chance to win, against the others of the same price, for all heroes or for the one you play.

<p align="center"><img src="docs/images/tiers.webp" alt="The tier list of the heroes, with Seven, Lash, Dynamo and Baba in S"></p>

### The Broker

During the Christmas event, until January 12, he offers three items at random and you keep one. Hexed shows what players take with your hero in each tier, how often they win, and a grade, for any rank. With the shop mod, the grade, the picks and the win rate are also under each item in his window. That part was not seen in a live match yet.

<p align="center"><img src="docs/images/broker.webp" alt="Most picked Broker items for Haze in each tier, with win rate and grade"></p>

### Planner

Put any six heroes on the other side, with no match running. You get the heroes that do well against them, what everybody buys, and your own build for that team.

<p align="center"><img src="docs/images/planner.webp" alt="Choosing six enemies in the planner"></p>

### Lobby

Your party while you wait in the Hideout, then both teams with rank and hero once the match is on. Players who are friends on Steam have an icon of the same color.

<p align="center"><img src="docs/images/lobby.webp" alt="Both teams of a match"></p>

### Players

Type a Steam name in the search at the top. You get the people with that name who played lately, the best rank first. An account number, or a profile address that ends in a number, finds any player that deadlock-api knows. Each one opens a page with the rank and its points, statistics by season, mode and hero, and every match.

<p align="center"><img src="docs/images/search.webp" alt="Players in the search, sorted by rank"></p>

### Heroes, items and your profile

<table>
  <tr>
    <td width="50%"><img src="docs/images/heroes.webp" alt="The heroes, sorted by matches"><br>Every hero with win rate, pick rate and ways to play. Open one for its builds, ability order, best and worst matchups, and the most played community builds.</td>
    <td width="50%"><img src="docs/images/items.webp" alt="An item and the heroes that use it"><br>Pick an item and see which heroes build it, and when they buy it.</td>
  </tr>
  <tr>
    <td><img src="docs/images/profile.webp" alt="Rank, recent matches and heroes of a player"><br>Your rank with its points, your statistics by season, mode and hero, and every match with the build that Hexed made for it.</td>
    <td><img src="docs/images/christmas.webp" alt="The Christmas theme"><br>It snows until January 6. If that is not your thing, Settings has the Classic look.</td>
  </tr>
</table>

Player names in these pictures are made up.

## Install

What you need:

- Windows 10 or 11, and Deadlock on Steam.
- **Deadlock Mod Manager**, for the shop mod: [site](https://deadlockmods.app) | [download](https://deadlockmods.app/download) | [repository](https://github.com/deadlock-mod-manager/deadlock-mod-manager). It is free and open source. Open it once before Hexed, so that the game is ready for mods. Without the shop mod, Hexed works without it too.

Then get a file from the [latest release](https://github.com/1kookieh/hexed/releases/latest):

| File                       |                                                                               |
| -------------------------- | ----------------------------------------------------------------------------- |
| `Hexed-1.8.0-setup.exe`    | The installer. Pick this one if you are not sure. It keeps itself up to date. |
| `Hexed-1.8.0-portable.exe` | A single file that runs from anywhere.                                        |
| `Hexed-1.8.0.zip`          | The same app in a folder.                                                     |

Close Deadlock, open Hexed and choose what it may change: the builds in your account, the launch option that lets it see your match, a small shop mod and the start with Windows. Then click **Make these changes** and play as usual. The mod starts unchecked, because Valve has no published rules about mods.

> [!NOTE]
> The files are not signed, so Windows SmartScreen may stop the first launch. Click **More info**, then **Run anyway**.

> [!IMPORTANT]
> Hexed is young. It was tested with a simulated game and copies of the game files, and not yet in live matches. Hexed saves a backup of each game file before it writes, and Settings, Advanced puts it back.

### Keys

|                                              |                                               |
| -------------------------------------------- | --------------------------------------------- |
| <kbd>Ctrl</kbd> <kbd>K</kbd>                 | Find a hero, an item or a player              |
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

No. It only changes builds that it made. To take those out, go to Settings, Advanced, Remove the Hexed builds.
</details>

<details>
<summary><b>How do I take everything out?</b></summary>

Settings, Privacy, Undo everything in the game. It takes out the builds, the mod and the launch option, and leaves what you or other mods changed. The uninstaller asks the same, and if you want to delete the data of Hexed too.
</details>

<details>
<summary><b>I already use other mods</b></summary>

Hexed looks at the mods in the game folder and takes a file name that is free. Settings, Game and mods lists what it found.
</details>

<details>
<summary><b>What does it send, and to whom?</b></summary>

It asks [deadlock-api](https://deadlock-api.com) for statistics. Your profile needs the ID of your Steam account, and the lobby needs the IDs of the players in it, to get names, pictures and ranks. What you type in the search goes there too. The pictures of players come from Steam. It asks GitHub for new versions and for the builds of the day. There is no account and no tracking. More in the [privacy policy](PRIVACY.md) ([português](PRIVACY.pt-BR.md)).
</details>

<details>
<summary><b>Why is my build different from yesterday?</b></summary>

The base follows what good players do, and that moves, mostly after a patch. It changes once a day and never during a match.
</details>

<details>
<summary><b>Can I use it with a lower rank?</b></summary>

Yes. The builds come from matches of Oracle or higher, and they work at any rank. Settings, Builds also has Phantom, Ascendant and Eternus: fewer matches, and closer to how the best play.
</details>

## When something goes wrong

| What you see                       | What to do                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Deadlock was not found             | Settings, Game and mods. Choose the folder that has `game` inside, usually `Steam\steamapps\common\Deadlock`.        |
| Builds do not show up in the game  | The game only reads them when it opens. Close Deadlock, give Hexed a minute to write them, then open the game again. |
| No build for the match             | Open the shop once, because the build goes in there. Without the mod, paste it from the clipboard.                   |
| The window flickers or stays black | Settings, App, turn off Hardware acceleration.                                                                       |
| You want the old game files back   | Settings, Advanced, Backups, Restore.                                                                                |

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

```mermaid
flowchart LR
  api[(deadlock-api)] --> data
  data["src/data<br>requests, limits, cache"] --> core["src/core<br>how builds are made"]
  game["src/game<br>Steam, game log, shop mod"] --> main
  core --> main["src/main<br>runs it all"]
  main <--> renderer["src/renderer<br>the screens"]
  main --> builds[(My Builds)]
```

More in [architecture](docs/ARCHITECTURE.md), [the mod](docs/MOD.md) and [how builds get into the game](docs/IMPORT.md). Fixes and ideas are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Thanks

To [deadlock-api](https://deadlock-api.com) for the match data and images, and to [deadlock-build-sync](https://github.com/sxndmxn/deadlock-build-sync), [Deadlock Stats](https://github.com/PharellJay/deadlock-stats) and [Grimoire](https://github.com/Slush97/grimoire), which worked out parts of this first. Details in [THIRD_PARTY.md](THIRD_PARTY.md).

Hexed is a fan project under [GPL-3.0](LICENSE). [Terms](TERMS.md), [privacy](PRIVACY.md) and [security](SECURITY.md), with how to check a download. It is not made or endorsed by Valve. Deadlock, Steam and the hero art belong to Valve Corporation.

<p align="right"><a href="#top">Back to the top</a></p>
