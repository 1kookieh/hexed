# Player guide

How to use Hexed, how it makes the builds, and what to do when something does not work.

- [First launch](#first-launch)
- [With and without the shop mod](#with-and-without-the-shop-mod)
- [Your selected build](#your-selected-build)
- [How the base build is made](#how-the-base-build-is-made)
- [How the match build is made](#how-the-match-build-is-made)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Safety and privacy](#safety-and-privacy)
- [Troubleshooting](#troubleshooting)

## First launch

1. Close Deadlock and open Hexed.
2. Choose the language, and what Hexed may change: the builds in your account, the launch option that lets it follow your matches, the shop mod, start with Windows, and sharing anonymous usage data. Everything is checked: uncheck what you do not want.
3. Click **Make these changes** and start the game.

Hexed uses the Steam account that is signed in. When you change the account in Steam, the builds go to the new one too. The game log is an option of each account: Hexed shows a notice when it is off, with a button that turns it on.

Hexed keeps a backup of each game file that it changes. **Settings, Backups and data** restores them, and can also undo every change in the game.

## With and without the shop mod

The shop mod is optional. Hexed installs it in the first setup, unless you uncheck it. Settings, Game installs and removes it. It requires [Deadlock Mod Manager](https://deadlockmods.app). Hexed takes the number after your last mod in the addons folder, and leaves the files of other mods as they are.

|                     | With the mod                       | Without the mod                                                |
| ------------------- | ---------------------------------- | -------------------------------------------------------------- |
| Base builds         | Installed while the game is closed | Installed while the game is closed                             |
| Build for the match | Arrives when you open the shop     | Copied to the clipboard. Edit a build in the shop and paste it |

## Your selected build

Hexed does not replace a build that you chose. If the Hexed base is selected when the match starts, the game changes to its version for the enemy team. A build from another author, or one of your own, stays selected. For heroes without a selected build, Settings, Builds has a switch that selects the Hexed build, which is off by default.

## How the base build is made

The project publishes new builds every day, from matches at Oracle or higher, and the app installs them after 04:00. If they are not available, the app calculates them on your computer. Settings also offers Ritualist, Emissary, Phantom, Ascendant and Eternus.

<p align="center"><img src="images/build.webp" alt="The gun build of Haze, from the early game to Hyper Late" width="760"></p>

1. Hexed finds up to 500 players with at least 20 matches on the hero in the last 30 days.
2. It takes the published builds that these players use most and removes those with a clearly lower win rate. The one closest to what the players have bought since the last balance patch is the starting point.
3. Up to four more builds of the same style are added, so the result does not depend on one author.
4. An item stays when enough of these players buy it. Items with a larger effect than others of the same price come first.
5. Items follow the time at which players buy them. Hexed simulates the purchases with the souls and slots available at each minute, so that auto-buy does not stop.
6. The result is split into phases. Early Game is the lane, Mid Game goes to minute 25, and Late Game fills the slots. Hyper Late has the expensive items for long matches, which replace weaker ones. Each phase has optional items that auto-buy skips.

When a hero has too few matches since the last patch, Hexed uses the next rank below. If they are still too few, it uses the last 30 days, and then lower ranks. The app shows the rank, the period and the number of matches of each build.

## How the match build is made

<p align="center"><img src="images/match.webp" alt="The build of Seven for a match, with the items changed for the enemy team" width="760"></p>

For each item, Hexed compares how often players buy it against a hero with how often they buy it in general. It then combines the results of the six enemies. The part that affects every item of the same price is removed, because some heroes only make matches longer.

The picture shows Seven against Vindicta, Infernus, Lash, Venator, Drifter and Graves. These are the changes:

| Item             | Purchases against this team | Phase      |
| ---------------- | --------------------------- | ---------- |
| Counterspell     | 1.4x                        | Mid Game   |
| Lightning Scroll | 1.3x                        | Late Game  |
| Dispel Magic     | 1.9x                        | Hyper Late |
| Plated Armor     | 1.6x                        | Hyper Late |

Oracle or higher, November 26 to December 25, 2026.

- Only items that protect you from the enemies, or hinder them, can enter. Farming items and general stats cannot.
- An item needs about 1.2x to enter. A match changes at most six items, and can add two more to Hyper Late. Expensive counters that find no slot are listed beside Hyper Late, and auto-buy skips them.
- If there are souls and a slot for the item, nothing leaves the build. Otherwise it replaces an item of the same phase and price that is less useful against this team, or a late item waits in Hyper Late.
- Items that define the hero always stay.
- Without the shop mod, the build stays the same until the match ends. With the shop mod, it can also adjust for your lane and when an enemy gets far ahead in souls, without moving what you already bought.
- If the base already fits the enemy team, the app says so and changes nothing.

The numbers describe what players buy. They do not prove that an item wins matches. [CALCULATION.md](CALCULATION.md) has the formulas and thresholds.

## Keyboard shortcuts

| Keys                                         | Action                                        |
| -------------------------------------------- | --------------------------------------------- |
| <kbd>Ctrl</kbd> <kbd>K</kbd>                 | Search heroes, items and players              |
| <kbd>Ctrl</kbd> <kbd>1</kbd> to <kbd>6</kbd> | Match, Lobby, Planner, Heroes, Items, Profile |
| <kbd>Ctrl</kbd> <kbd>,</kbd>                 | Settings                                      |

## Safety and privacy

Hexed does not read or change the memory of the game, inject code, or send keyboard and mouse input. It reads `console.log`, which the game writes, and the builds file in your Steam folder. It only changes or removes builds that it created.

The shop mod puts one file in the `addons` folder and a line in `gameinfo.gi`, and leaves the files of other mods as they are. Valve has no published rules about mods, so using it is at the risk of your account. Hexed works without the mod.

There is no account and no ads. Hexed asks [deadlock-api](https://deadlock-api.com) for statistics, with your Steam account number, the players of your match, what you type in the search, and an API key if you added one. It asks Steam for profile pictures, and GitHub for new versions and the builds of the day. If you leave anonymous usage data on when Hexed asks, it sends once a day your app version, edition, Windows version, language, minimum rank, options in use, and basic app performance (memory used by Hexed, startup time, window crashes and coarse RAM/CPU tier — never your name, Steam account, hardware models or matches), and Settings turns it off. Messages sent through "Report a bug" go to the author. It shows your game on your Discord profile, without a name, an account or a match number, and Settings turns that off. A new version is installed only with a valid signature of the project.

See the [privacy policy](../PRIVACY.md) ([português](../PRIVACY.pt-BR.md)), the [terms](../TERMS.md) and the [security policy](../SECURITY.md).

## Troubleshooting

| Problem                               | Solution                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Deadlock was not found                | In Settings, Game, choose the folder that contains `game`, usually `Steam\steamapps\common\Deadlock`.                |
| The builds are not in the game        | The game reads them when it opens. Close Deadlock, wait a minute for Hexed to write them, and open it again.         |
| There is no build for the match       | Open the shop once. Without the mod, paste the build from the clipboard.                                             |
| The build is different from yesterday | The base follows what high-rank players buy, and is calculated once a day.                                           |
| The window flickers or stays black    | In Settings, App, turn off Hardware acceleration.                                                                    |
| You want the original game files back | In Settings, Backups and data, open Backups and choose Restore.                                                      |
| You want to remove Hexed              | In Settings, App, choose Uninstall. It asks whether to undo the changes in the game and to delete your data.         |

For anything else, use **Report a bug** at the bottom right of the app. It needs no account. You can also [open an issue](https://github.com/1kookieh/hexed/issues/new/choose).
