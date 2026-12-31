# Interface

Nothing here was tested in the real game unless a line says so.

## Navigation
The rail is fixed at 92 px wide. It has three groups, in the order of use: Match and Lobby (the match), Heroes, Planner and Items (to look things up), and Profile (the player). Patch notes opens from the footer, beside the version. Each one has an icon and a label. The Profile icon is the player's Steam picture, when it has loaded. The rail has no button to collapse it. A dot on Match shows that a match is running. Below the screens, the rail shows the last four heroes the player used. Settings is not in the rail. It opens from the gear at the top right as a panel over the screen, and the same gear closes it. The app opens on the screen of "Start screen" (`startScreen`, Match by default).

Keys: Ctrl+1 to Ctrl+6 open the six screens in the order of the rail, Ctrl+K finds a hero, an item or a player, and Ctrl+, opens Settings. Hero pages open from Heroes, from the search (Ctrl+K) and from the rail. An item found by the search opens in Items, at the address `#items-<id>`.

If one screen fails, it shows "This screen did not open" with "Reload". The rest of the app keeps working, and the message goes away when another screen opens. The setup screen has the same guard.

The Play button shows in the header on every screen while the game is closed, Match included. On the Match screen, it is also the main button of the waiting panel. It waits for the builds to be written, then opens the game through `steam://` (`play` action). Nothing is drawn over the game.

## First launch
A list with a check box for each change, in this order: the log of the game (`-condebug`), the shop mod, the Base builds and the start with Windows. Each one says what it writes and where. All of them start checked, the mod too, which has "Requires Deadlock Mod Manager" and a link beside it. Under the Base builds, while they are checked, is "Select Hexed builds by default" from Settings, off at first. It is saved with **Make these changes**. The first row chooses the language: the app saves it and starts again, and the setup comes back. Finding the game and the account changes nothing, so it has no box. Below, one paragraph says what leaves the computer, with a link to the policy. **Make these changes** does only what is checked (`runSetup` in `setup.ts`), and nothing is written before it. Each step shows its result. What is left open can still be made after a run, and only that runs again. A step that the player takes out later, in Settings, is open again. With nothing chosen, the button is "Go to the app". The account is the one signed in to Steam, and is not asked. The bases do not need the log or the mod, so they go in even when one of those steps fails.

The step "Find the game" also holds the choice of the game folder. If Deadlock is not found, the setup and the window offer "Choose" or "Change" for the game folder. The player picks the folder in the Windows dialog. The app accepts the Deadlock folder, any folder inside it, or the Steam library that holds it. Any other folder is refused. The path comes only from the dialog, never from the screen.

The first launch opens a small window, 540 x 820, like the last step of the installer. It cannot be maximized. When the setup ends, or the player chooses "Later", the window grows to 1280 x 820 and is centered.

How the app finds Steam and the game: `ARCHITECTURE.md`, "Finding Steam and the game".

Launch options are stored in `userdata/<account>/config/localconfig.vdf`, which Steam rewrites on exit: change it with Steam closed, with a backup, preserving existing options.

The search lists at most 6 heroes and items, then every player found, the best rank first. A player opens a page like the Profile, without the refresh and without builds. The own account opens the Profile.

The header holds the logo, the drawn name (see `DESIGN.md`, "Icons"), the search (Ctrl+K), the state in one sentence (with a green light while Deadlock is open and Hexed is not paused) and the gear. The Play button is described above. On Match, during a match, the state is on the page, next to the actions. When a new version waits in a narrow window, its button takes the place of the state.

A problem that waits for the player, such as builds that Steam Cloud removed, has a row of its own under the page, so it never covers it. Other notices show in the corner until they are read.

## Match
- When no match runs, the screen shows a summary of the Profile: form, KDA and the last matches.
- Status in one sentence, for example "Reading the enemy team.", "Calculating the build for this match.", "Build ready. Open the shop to install it." (with the mod) or "Build ready to copy." (without it), "Build copied. In the shop, edit ..., paste and save." and "The build is in the game."
- My hero, the 6 enemies and my lane when known. This, the state, the actions and the first swaps fit in one window, also at 980x640. The state and the actions stay at the top while the page scrolls. "Copy to game" has the color of the hero only when the build does not get to the game by itself.
- When the hero has more than one base, "Your match build" has one button per style, above "Changed for this team". A press changes the build of this match, and of the next ones ("One match build").
- Build by phase. Swapped items are highlighted, with the original item and the reason. An answer that found no place is the first option of its phase.
- "Changed for this team" lists the swaps. When nothing changed, it says so.
- Actions: Copy to game, Calculate again.
- The page that waits for a match never scrolls. It shows less when the window is lower (container queries in `match.css`).
- A Windows notification at the start of the match build, if the setting is on. Click opens the window. It is not sent when the build is ready more than 10 minutes after the match was found.
- The players of both teams are on Lobby. The enemy team is a row of strips here too, with a cut of 15 px (`DESIGN.md`, "Strips").

## Lobby
The second screen of the rail (Ctrl+2). It shows who plays. The players are strips (`DESIGN.md`, "Strips").
- **In a match**: two teams, "Your team" and "Enemy team", in two rows of six strips. Each strip shows the hero's card, the Steam name and the rank, and "Your lane" at the top of the enemies of the lane. The teams share the height of the window, so the page never scrolls, and the empty places use the same grid. Your own strip has a plate in the hero's color. Each team header shows the mean rank, with the number of players that have a rank in its title. The heading of the screen is only for screen readers in a match.
- Players who are friends on Steam have an icon of the same color. Friends of friends count as one group. The icon has the title "Friends on Steam".
- A click on a strip opens the profile of that player, and your own strip opens the Profile. A bot opens nothing.
- A bot shows "Bot" and no rank. An account that the API does not know shows "Private profile". A player with no rank shows "Unranked".
- **Outside a match**: "Your party", with up to 6 strips. Each strip has the large Steam picture, the name and the rank. The picture shows whole at its real size (184 px at most) over a blurred copy of itself. Players who join after you show up at once. The game does not tell who was there before, so those show up after the first match together, when they are Steam friends of somebody in the party (see `ARCHITECTURE.md`, "Lobby flow"). While there are free places, a note says so. When the game is closed, the party is empty.
- During a match, the players are only shown while the match is active.
- When the names or the ranks do not load, the heroes still show, and the missing text stays blank: "Private profile" and "Unranked" are only said when they are known.
- Empty states, with the text they show: "No party" (the game is open, no party), "Deadlock is closed", and "Reading the players" in a match, with "Names and ranks show up about a minute into the match.". While the players load, 12 empty places show. After 10 minutes without them, "No data for this team yet.".
- The sources and the privacy rules are in `API.md`, "Live roster", and `ARCHITECTURE.md`, "Lobby flow".

## Planner
Pick your hero and up to 6 enemies. The enemies come first. After the sixth enemy, the Planner asks for your hero. When both teams are complete, the picker is hidden and the answers take its place. A click on a hero in the team removes it, and the picker comes back. The enemies that are already chosen stay marked while you pick your hero. The Planner shows, in this order:
- the build of your hero against this team, with a button that copies it (`copy-plan`), once both teams are complete;
- the heroes that win more than usual against this team, with the change in points and the sample. The bar is full at 3 points, so a small gain looks small;
- the items that all heroes buy more often against this team.

The two teams are shown as a board of strips (`DESIGN.md`, "Strips"). The button "Use the current match" fills the boxes from the match on screen, when a match is on. The numbers come from the daily run, so the Planner makes no new API call.

## Item descriptions
The pointer or the keyboard focus on an item, on any screen, opens a tip with its name, price, what it does and the note of that place. What it does has the parts of the shop of the game: the fixed bonuses, then each passive or active effect with its text, its main numbers large and the others small, and the cooldown. The panel of an item on Items shows the same. While the texts are missing, the tip has the name, the price and the note. The items of the Broker have no texts in the API, so they come from the files of the game, in the language of the app or in English. The tip opens above the item, below it, or beside it when it is too tall, and in two columns when it is taller than the window.

## Items
Every item, with a search, a filter by kind (All, Weapon, Vitality, Spirit) and an order (most used, name, price). Each item shows the bases that use it, and how often players of any hero buy it against each enemy, compared with the usual. The numbers come from `src/core/insights.ts`. The address `#items-<id>` opens one item directly, as the header search does.

## Toolbars of Heroes and Items
Every view has the same two rows: the title, the views and the search, then the filters with the period and the rank at the right. They stay at the same height when the view changes. In a window too narrow for one line, the prices of the tier list of items go to a line of their own.

## Rank
A box with the emblem and the name of each rank from Oracle up, with the look of the box of heroes (`RankSelect` in `ui.tsx`). It is on Match while there is no match, Planner, Heroes, the page of a hero, Items and Settings. It is one choice for the whole app, the "Minimum rank" of Settings (`minBadge`), so it also changes the builds in the game. The days of the numbers are beside it (`Source`). The name of the rank is written there only when the numbers come from another one, which happens when the chosen rank has too few matches. The views of the Broker have a rank of their own.

## Heroes
Grid with all heroes, search, order, and the numbers of each hero. A tag shows that a build of the hero stands out (`CALCULATION.md`, "What stands out among the bases"), one of each kind at most. A hero page has its win rate and pick rate, the base for each style, the order of the abilities, and the builds that players publish: name, author, photo of the author on Steam and a button that copies the build. The hero page also sets the style that the match starts from (`style` action). "Top builds right now" comes before the numbers: up to three builds that took off in the last days (`CALCULATION.md`, "Builds that took off"), with their place, how much they grew, and the same copy button. A button in the banner goes to them. A hero without one shows neither. The button of a style that stands out has a drawing inside and a tag: "New build", "Trending" or "Top win rate" with its place (`CALCULATION.md`, "What stands out among the bases"). The items of a community build are drawn only when its row is opened, so a closed row draws no items. Not tested in the game for the copy button.

## Street Brawl
Heroes has two tabs beside the title, **Ranked** and **Street Brawl** (`Modes.tsx`), and the page of a hero has the same two under the banner. It is one choice for both, so a hero that opens from Street Brawl opens there. In Heroes, Street Brawl has the same cards, table and tier list, with the win rate, the picks and the matches of that mode. It has no rank box, patch, builds or marks: these belong to Ranked, whose numbers are of the normal mode, ranked and unranked together. On the page of a hero, the banner has the numbers of the tab. The Street Brawl tab of a hero is `Brawl.tsx`. It is the tier list of the items for that hero: tiers 1 to 4 and Legendary, rows from S to F, with the share of the picks and the win rate. **Normal** and **Enhanced** are two lists, because an enhanced item competes only with other enhanced ones. Under the list are the ability points in that mode. The numbers are of all ranks and 7 days, and the line under the title says so: the box of ranks does not change them. The tab stays chosen from one hero to the next. Drawn first in Claude Design (https://claude.ai/artifact/GbrnyqVaz6jFv4LZryTfxu).

## One match build
A hero with more than one base has the choice on its page and on Match ("Your match build"), also during a match. Selecting the base of a style in the store during a match is the same choice. The answer says when the change reaches the game. A notice, "One match build per hero", tells it to who comes from 2.2.2 or older and leads to the patch notes. It stays until it is dismissed (`knowsOneBuild`), and a new installation never shows it.

## Tier lists
A way to look at Heroes and at Items, next to the cards, the table and the list. One row for each grade from S to F, the better ones larger. Heroes are strips that open the hero. Items choose all heroes or one, with their pictures, and all prices or one. The patch is chosen by its name, or by its date when Valve gave it none ("Update of {date}"). During an event, Items has a third view, **Broker**: any rank from Oracle, and all tiers or one, with the share of the picks and the win rate. The search and the kind of item of the screen work in all of them. A letter that nobody got does not show, and items with too few picks are counted under the rows. Except for the Broker, the lists use the rank of the builds, so they cost no request after the daily run. A sentence under the rows says what the grade compares. How a grade is made: `CALCULATION.md`, "Grades".

## Broker
Hidden while `BROKER_IS_OPEN` (`src/core/config.ts`) is false, as since 2026-12-26. Only during an event. The page of a hero and the match show what players take from the Broker with that hero: the first five of each tier, by picks or by results, with the share, the win rate and the grade. The rank starts as the one of the builds and any other can be chosen. In the game, the mod writes the grade and the share under each card of his window (`MOD.md`, "Broker labels").

## Latest changes of a hero
On the page of a hero, after the build: up to four patches that changed the hero, newest first, with the day, the name when Valve gave one and the lines grouped by skill, with its icon. The newest is open; the older ones show the icons of the skills that they touched. A button in the banner says the day of the last change and goes there. In non-English languages, the lines and patch names come from Valve's localized Steam announcements, falling back to English when a patch has no translation. Only lines about the hero are included: general changes are behind "Full patch notes". The data is in `API.md`, the reading in `src/data/patches.ts` (`heroPatches`, `localizedHeroPatches`).

## Profile
Opened from the rail (Ctrl+6). The Profile is the one place for the player and for the matches. The order is the player, the filters, the statistics, the heroes and the matches. It shows:
- name, Steam picture, rank, and the points inside the division ("960 / 1,000"). Pointing at the picture, or giving it the keyboard focus, shows Refresh. It asks for new data and says how many matches are new. The page also loads again when the window gets the focus after 5 minutes;
- the form of the last 20 matches, with how many were won. A win stands above the line and a loss hangs below it;
- a match, in a pop-up over the screen, after a click on it. Nothing in it scrolls, from 980 x 640 up and with the largest text. The tabs are Scoreboard (both teams as strips, with rank of today, souls, kills, deaths, assists, damage and objectives, the best of each number in green), Builds (what a player bought and when, what was sold, the healing too, and the order of the abilities; the items have the tip of the app, and a click on a strip opens that player), Souls (which team had more, during the match) and, when Hexed made one, the Hexed build. The X, Esc and a click outside close it;
- three filters: season (only the ones the player was in), mode and hero. They change everything below them. "All matches" has unranked and ranked. Street Brawl is only in its own choice, without the comparison with other players, and the page starts there when the player has nothing else;
- the statistics of the matches that the filters leave, in two rows: the six that have a place among the players (won, KDA, souls per minute, kills, deaths and assists per match), and below them the average match, the time, ranked won (only when it differs from won), current and best streak, most kills and most souls;
- the 6 most played heroes, with wins and matches for each. Hidden when one hero is chosen;
- the matches, newest first, 10 per page, with Newer and Older, under a header for each day: the day, wins and losses, KDA and the heroes. The numbers are of the whole day, also when a page cuts it, and only of the matches that the filters leave. Each row shows the time, the hero's picture with a slanted edge, how the match ended (won, lost or not counted), the KDA ratio, the souls and the souls per minute, and the rank change of ranked matches. A lost match is dimmed, so a row of wins shows from far. A match with a Hexed build opens that build in place: its enemies, how many items changed, and how Hexed gave it to the game. A match that the API does not know yet shows "The result comes some minutes later".
- a choice above the list, "All" or "With a Hexed build". It shows only when some matches have a build and some do not.

The numbers are in `CALCULATION.md`, "Profile numbers". The data comes from `API.md`, "Player profile". The merge of the two lists is in `ARCHITECTURE.md`, "Profile flow".

## Patch notes
Opened from the footer, beside the version. Each version is a row, the newest first and larger, with its number, its day and up to three points: only what a player notices most. "See every change" opens the changelog in the browser. The list is in `src/renderer/notes.ts`. A click anywhere on a row opens everything that changed in that version, over the screen: major changes, minor changes and bug fixes, read from `CHANGELOG.md`. The version of the app has its list in the 12 languages (a test asks for it), and an older one can be in English only, which the window says. The app shows the versions up to its own, so the notes of the next one can wait there.

At the end is a word from who made it, with the texts of the website and one button: LivePix in Portuguese, Ko-fi in the other languages (`support`). It is here and in "Community" of Settings, so nobody passes by it on the way to a match, and one notice asks too, see below.

**The notice for a donation** (`src/core/support.ts`, decision 162): it shows inside the window when the app opens, never as a notification of Windows and without a sound. It is small, 330 px wide, with the three answers in one row. Never during a match nor in the first setup. "Donate" opens the page and "No, thanks" closes it: both until the app starts again. "Remind me later" brings it back when the next match ends. Nothing is saved.

**The usage data** (decision 176): a box at the end of the first setup, which starts checked, a dialog in the middle of the window for who updates ("Share", "Do not share", "Privacy policy"; Esc is a no), shown until it is answered once and never during a match, and a switch in Settings, App. The dialog comes before the notice for a donation, never together. A copy without the address shows none of them.

## Overlay menu
The button "Overlay" in the bar, beside the gear, opens a small panel under it on every screen (`Overlay.tsx`). Below 1180 px it is only the icon. It is a popover of the browser, so Esc and a click outside close it. It has a switch for each thing that the shop mod shows in the game: "Street Brawl ratings", "Next ability in Street Brawl", "Objective timers" and "Ultimate timers". The first two are on by default. The last line says that a change applies once Deadlock is closed. Without the mod it has one sentence and a button to the group Game of Settings.

## Settings
A panel at the right, over the screen that is open, which stays as it was. The bar above still answers: the gear, the search and the window buttons. It closes with X, Esc, a click outside, the gear, or a move to another screen. One list with six groups, and a closed one at the end for what is not an option. `#settings-<group>` opens it at a group. An option only has a description when its effect is not clear from its name.

- **Builds** (`builds`): "Minimum rank" (the same box as on the other screens, see "Rank") and "Select Hexed builds by default" (`keepSelected`).
- **Matches** (`match`): "Notify when the build is ready" (`notify`), with "Notification sound" (`notifySound`, on by default), "Show Hexed when the build is ready" (`showOnMatch`, off by default: the window comes up, also from the tray, and does not take the focus), "Discord Rich Presence" (`discord`, on by default, see `ARCHITECTURE.md`, "Discord"), "Copy match builds automatically" (`autoCopy`, only shown without the shop mod) and "Pause Hexed" (`paused`).
- **Game** (`game`): the game folder and the shop mod. The mods of the folder appear only when one conflicts (see `MOD.md`). What the mod shows in the game is in the Overlay menu.
- **Appearance** (`look`): the theme (Seasonal, Christmas or Classic, see `DESIGN.md`), "Snow and lights" (`snow`, only while the Christmas theme shows), the language, the text size and "High contrast".
- **App** (`app`): "Start screen" (`startScreen`), automatic updates, "Start with Windows", "Close to the system tray" (`closeToTray`), "Hardware acceleration" and "Uninstall Hexed" (`uninstall`): the app closes and opens the uninstaller of the installed copy. The portable version says what to do by hand.
- **Community** (`community`): the invite of the Discord of Hexed and the way to support it, each one a button (`open-link` `discord` and `support`).
- **Backups and data** (`care`, closed): the API key, "Initial setup", "Remove Hexed builds", the backups, the privacy policy, the page of deadlock-api to take matches out, the folder with the data, the support report (shown before it can be saved), "Undo all game changes" and "Delete my data", which waits until nothing of Hexed is in the game.

At the bottom left of every screen are the version and the link to Patch notes. The daily calculation, a missing build and heroes that wait for data show beside it. At the bottom right of every screen, a "Discord" button in the color of Discord opens the invite of the server of Hexed (`open-link` `discord`), and the screen of patch notes has a card with the same invite above the support card. Settings has both again, in "Community". "Report a bug" and "Suggest an idea" open the window for a message to the author (`src/renderer/Feedback.tsx`): bug, idea or opinion, the text, a contact and a switch that adds the support report, which can be read first. The versions of Hexed and Windows go along, and the window says so. The app sends only at "Send" (`feedback`). When it fails, the text stays, also after the window closes. How it travels is in `ARCHITECTURE.md`, "Messages to the author".

The version and "Check for updates" are always in sight at the foot of the panel.

**Saving.** Every choice saves itself, without a button and without a message. The control moves at the click, and the app sends its new state right after each action instead of in the next round of the engine, which can be 2 seconds away. Everything is in `settings.json`, the look too: versions up to 1.3.0 kept the look in the window, and an update from them starts with the default look. When Windows does not let the file change, the choice counts, the app tries again every 5 seconds and once more when it closes, and the log says so.

**A new rank** saves at the click. Outside a match the app takes the published builds of that rank at the click, then its numbers, in 0.3 to 0.7 seconds, and the builds go to the game when Deadlock is closed. Nothing says that it loads: the numbers of the last rank stay until the new ones are here (`shownRank`). After one second (`RANK_QUIET_MS`), or a download that failed, the days name the rank of the numbers on the screen. After a failure the app tries again in 30 minutes or at the next choice. During a match it waits for the end, and a line says so. When the project has no builds of that rank, this computer calculates them in the next daily run, because each run reads every hero again, and the line says so. A run that has started keeps the rank that it started with.

**No errors.** What cannot work now is off or hidden, and its description says why: with the game open, without a game folder, or during a match. The answer of a button takes the place of its description for a few seconds, in the same color whatever it says.

**Hardware acceleration** (`hardwareAcceleration`, on by default) counts after a restart, and "Restart to apply" appears when the choice differs from the running app. Not during a match. Without it the processor draws the window, so the snow, the opening and every animation stop too. This replaces "Less motion". The Windows setting for fewer animations still counts.

**Updates.** With "Automatic updates" (`autoUpdate`, on by default) new versions download in the background. They install while Deadlock is closed, and Hexed opens again. A window that was closed stays closed. The app never starts to look for one during a match. The install waits for a write to the game files to end. "Download update" opens the release page, for a copy that cannot replace itself. While the releases answer 404, as those of a private repository do, only the version is shown (`reachable`). See `ARCHITECTURE.md`, "Updates and releases".

## Tray
The app lives in the tray. With "Close to the system tray" on (the default), closing the window keeps the app running. Without it, closing the window quits the app, and the builds of your matches stop. A right click on the icon opens the menu of the app, a small window near the pointer that closes when it loses the focus or after a choice. Pause keeps it open, so that its switch is seen to move. It has the state, Open Hexed, Play Deadlock (while the game is closed), Copy the match build (when there is one), Restart to update (when one is ready), Settings, Pause and Quit.

## Window buttons
Minimize, maximize and close are drawn by the app, as three rounded buttons. Close turns red under the pointer. Windows does not show its snap layouts on them: use Win+Z or drag the window to an edge.
