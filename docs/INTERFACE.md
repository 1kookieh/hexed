# Interface

Nothing here was tested in the real game unless a line says so.

## Navigation
The rail is fixed at 92 px wide. It has three groups, in the order of use: Match, Lobby and Planner (to play), Heroes and Items (to look things up), and Profile (the player). Each one has an icon and a label. The Profile icon is the player's Steam picture, when it has loaded. The rail has no button to collapse it. A dot on Match shows that a match is running. Below the screens, the rail shows the last four heroes the player used. Settings is not in the rail. It opens from the gear at the top right, on every screen, and the same gear goes back to the screen the player came from.

Keys: Ctrl+1 to Ctrl+6 open the six screens in the order of the rail, Ctrl+K finds a hero, an item or a player, and Ctrl+, opens Settings. Hero pages open from Heroes, from the search (Ctrl+K) and from the rail. An item found by the search opens in Items, at the address `#items-<id>`.

If one screen fails, it shows "This screen did not open" with "Reload". The rest of the app keeps working, and the message goes away when another screen opens. The setup screen has the same guard.

The Play button shows in the header on every screen while the game is closed, Match included. On the Match screen, it is also the main button of the waiting panel. It waits for the builds to be written, then opens the game through `steam://` (`play` action). Nothing is drawn over the game.

## First launch
One button, **Set up everything**, with the list of what will be done, in this order: find the game and the account, add `-condebug` to the launch options, install the mod, install the Base builds and start with Windows. It warns that Steam will be closed and reopened and that the mod carries risk. Each step shows its result and can be redone. The bases do not need the log or the mod, so they go in even when one of those steps fails (`setup.ts`).

The step "Find the game" also holds the choice of the game folder. If Deadlock is not found, the setup and the window offer "Choose" or "Change" for the game folder. The player picks the folder in the Windows dialog. The app accepts the Deadlock folder, any folder inside it, or the Steam library that holds it. Any other folder is refused. The path comes only from the dialog, never from the screen.

The first launch opens a small window, 480 x 650, like the last step of the installer. It cannot be maximized. When the setup ends, or the player chooses "Later", the window grows to 1280 x 820 and is centered.

How the app finds Steam and the game: `ARCHITECTURE.md`, "Finding Steam and the game".

Launch options are stored in `userdata/<account>/config/localconfig.vdf`, which Steam rewrites on exit: change it with Steam closed, with a backup, preserving existing options.

The search lists at most 6 heroes and items, then every player found, the best rank first. A player opens a page like the Profile, without the refresh and without builds. The own account opens the Profile.

The header holds the logo, the drawn name (see `DESIGN.md`, "Icons"), the search (Ctrl+K) and the gear. The Play button is described above.

## Match
- When no match runs, the screen shows a summary of the Profile: form, KDA and the last matches.
- Status in one sentence, for example "Reading the enemy team.", "Calculating the build for this match.", "Build ready. It goes in when you open the shop." (with the mod) or "Build ready. Copy it, and paste it in the shop." (without it), "Build copied. In the shop, edit ..., paste and save." and "The build for this match is in the game."
- My hero, the 6 enemies and my lane when known.
- When the hero is played in two ways, two buttons next to "Changed for this team" show each style with its number of changes. They only switch the view. "Copy to game" copies the style that is shown.
- Build by phase. Swapped items are highlighted, with the original item and the reason. An answer that found no place is the first option of its phase.
- "Changed for this team" lists the swaps. When nothing changed, it says so.
- Actions: Copy to game, Calculate again.
- A Windows notification at the start of the match build, if the setting is on. Click opens the window. It is not sent when the build is ready more than 10 minutes after the match was found.
- The players of both teams are on Lobby. The enemy team is a row of strips here too, with a cut of 15 px (`DESIGN.md`, "Strips").

## Lobby
The second screen of the rail (Ctrl+2). It shows who plays. The players are strips (`DESIGN.md`, "Strips").
- **In a match**: two teams, "Your team" and "Enemy team", in two rows of six strips. Each strip shows the hero's card, the Steam name with a small picture, and the rank. Your own strip has a plate in the hero's color. Each team header shows the mean rank, with the number of players that have a rank in its title. The heading of the screen is only for screen readers in a match.
- Players who are friends on Steam have an icon of the same color. Friends of friends count as one group. The icon has the title "Friends on Steam".
- A bot shows "Bot" and no rank. An account that the API does not know shows "Private profile". A player with no rank shows "Unranked".
- **Outside a match**: "Your party", with up to 6 strips. Each strip has the large Steam picture, the name and the rank. Only players who join after you show up. The note on the screen says so. The party panel of the game has no ID, so the players who were already there are unknown (see `ARCHITECTURE.md`, "Lobby flow"). When the game is closed, the party is empty.
- During a match, the players are only shown while the match is active.
- When the names or the ranks do not load, the heroes still show, without them.
- Empty states, with the text they show: "No party" (the game is open, no party), "Deadlock is closed", and "Reading the players" in a match, with "Names and ranks show up about a minute into the match.". While the players load, 12 empty places show.
- The sources and the privacy rules are in `API.md`, "Live roster", and `ARCHITECTURE.md`, "Lobby flow".

## Planner
Pick your hero and up to 6 enemies. The enemies come first. After the sixth enemy, the Planner asks for your hero. When both teams are complete, the picker is hidden and the answers take its place. A click on a hero in the team removes it, and the picker comes back. The Planner shows:
- the heroes that win more than usual against this team, with the change in points and the sample;
- the items that all heroes buy more often against this team;
- the build of your hero against this team, with a button that copies it (`copy-plan`).

The two teams are shown as a board of strips (`DESIGN.md`, "Strips"). The button "Use the current match" fills the boxes from the match on screen, when a match is on. The numbers come from the daily run, so the Planner makes no new API call.

## Items
Every item, with a search, a filter by kind (All, Weapon, Vitality, Spirit) and an order (most used, name, price). Each item shows the bases that use it, and how often players of any hero buy it against each enemy, compared with the usual. The numbers come from `src/core/insights.ts`. The address `#items-<id>` opens one item directly, as the header search does.

## Heroes
Grid with all heroes, search, order, and the numbers of each hero. A hero page has its win rate and pick rate, the base for each style, the order of the abilities, and the builds that players publish: name, author, photo of the author on Steam and a button that copies the build. The hero page also sets the style that the match starts from (`style` action). The items of a community build are drawn only when its row is opened, so a closed row draws no items. Not tested in the game for the copy button.

## Profile
Opened from the rail (Ctrl+6). The Profile is the one place for the player and for the matches. It shows:
- name, Steam picture, rank, and the points inside the division ("960 / 1,000"). Pointing at the picture, or giving it the keyboard focus, shows Refresh. It asks for new data and says how many matches are new. The page also loads again when the window gets the focus after 5 minutes;
- the form of the last 20 matches. A win stands above the line and a loss hangs below it;
- three filters: season (only the ones the player was in), mode and hero. They change everything below them;
- the statistics of the matches that the filters leave: won, KDA with its means, souls per minute, average match, time, ranked won, current and best streak, most kills and most souls;
- the 6 most played heroes, with wins and matches for each. Hidden when one hero is chosen;
- the matches, newest first, 10 per page, with Newer and Older. Each row shows the hero's picture with a slanted edge, how the match ended (won, lost or not counted), the KDA ratio, the souls and the souls per minute, and the rank change of ranked matches. A lost match is dimmed, so a row of wins shows from far. A match with a Hexed build opens that build in place: its enemies, how many items changed, and how Hexed gave it to the game. A match that the API does not know yet shows "The result comes some minutes later".
- a choice above the list, "All" or "With a Hexed build". It shows only when some matches have a build and some do not.

The numbers are in `CALCULATION.md`, "Profile numbers". The data comes from `API.md`, "Player profile". The merge of the two lists is in `ARCHITECTURE.md`, "Profile flow".

## Settings
One page with six parts, in this order: Matches, Builds, Game and mods, Look, App and Backups. The list on the left goes to a part, and follows the scroll as the page scrolls. Each part has its own address (`#settings-<part>`). Opening the address jumps straight to that part.
- **Matches**: "Notify me when a build is ready" (a Windows notification at the start of each match, on by default); "Copy match builds automatically" (`autoCopy`, on by default, matters only without the mod); "Select the Hexed build" (`keepSelected`); "Pause Hexed" (stops reading matches and touches nothing in the game until it is turned off).
- **Builds**: Minimum rank, daily update (update now), and "Remove the Hexed builds". Your own builds stay. The minimum rank is a row of tiles, one per rank with its emblem, in the order of the API. The names read "Oracle+", "Phantom+" and so on. The name "All ranks" is for tier 0, if the API lists it. The new rank takes effect with the button "Use <rank>", because it means new builds for every hero.
- **Game and mods**: the game folder (choose, change or open), the mod (install or remove), the list of every package in `citadel/addons` with what it changes and its state (ours, on, off or in conflict, see `MOD.md`), and the Steam account when there is more than one.
- **Look**: "Theme" (Christmas or Classic, see `DESIGN.md`, "Christmas theme"), text size, stronger contrast, less motion (the Windows setting counts too, and it stops the snow, the lights and the opening), and the keyboard keys.
- **App**: the version and the update (see below), "Start with Windows", "Close to tray" (`closeToTray`, on by default), "Hardware acceleration" (`hardwareAcceleration`, on by default), the API key (optional), and the setup again.
- **Backups**: a copy of each game file from before Hexed changed it. Open the folder, or restore one.

The "Remove" and "Restore" actions need the game closed.

Hardware acceleration: "The graphics card draws the window." It counts after a restart. When the choice differs from the running app, "Restart now" appears. The restart is refused during a match, and it waits for a write to the game files to end. The app opens its window after the restart, even when it started hidden.

Updates: "Automatic updates" (`autoUpdate`, on by default) downloads new versions in the background, never during a match, and they go in when the app restarts. The install waits for a write to the game files to end, and it is refused during a match. If the install does not start, the app says so and asks to look again. "Check for updates" checks at any time. The button says "Get the new version" when the copy cannot replace itself, and it opens the release page. See `ARCHITECTURE.md`, "Updates and releases". Not tested against a real release.

## Tray
The app lives in the tray. With "Close to tray" on (the default), closing the window keeps the app running. Without it, closing the window quits the app, and the builds of your matches stop. A right click on the icon opens the menu of the app, a small window near the pointer that closes when it loses the focus. It has the state, Open Hexed, Play Deadlock (while the game is closed), Copy the match build (when there is one), Restart to update (when one is ready), Settings, Pause and Quit.

## Window buttons
Minimize, maximize and close are drawn by the app, as three rounded buttons. Close turns red under the pointer. Windows does not show its snap layouts on them: use Win+Z or drag the window to an edge.
