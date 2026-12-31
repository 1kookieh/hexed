# Visual direction

The tokens live in `src/renderer/design/tokens.css`. The Christmas colors live in `src/renderer/design/christmas.css`. This document describes the intent.

## Idea
A black wall with the hero on it. The art of the game brings the color, and the interface stays out of its way. It evokes Deadlock without copying its logos or its shop.

## Principles
1. **One second.** The main information of a screen is read at a glance.
2. **The swap is the star.** What changed because of the enemies gets the most emphasis.
3. **Honest.** Sample, rank and period appear next to the numbers. Weak data looks weak.
4. **Quiet.** Motion answers an action or shows a change, such as the hero that moves from the grid to its page. Nothing moves on its own, except the snow and the lights of the Christmas theme, the opening (see "Opening"), the empty places while a team or a build is being read, which stop when the window has no focus, and the drawings of the builds that stand out, which change frame by frame, like cut paper, and stop when the window has no focus. With reduced motion in Windows, or without hardware acceleration, the snow, the lights and the opening stand still.

## Base
| Aspect | Direction |
|---|---|
| Theme | flat black background, with no glow behind the page, neutral surfaces with a trace of violet, one level lighter each. Christmas theme below |
| Accent | the red of the mask (`--red`), on every screen. The color of a hero stays on what belongs to that hero: its page (`main` in `App.tsx`), cards, strips, portraits. Each screen has an icon of its own color in the rail |
| Builds that stand out | the button of a style keeps its size and place, and gets a drawing inside (`Marks.tsx`, `marks.css`): fire for "Trending", bolts for "New build", rays and the place for "Top win rate". In the lists, the plate of "Trending" has a flame over its start. Flat colors in facets, no glow, no outline, nothing outside of the button. Only for these builds: anywhere else, the drawings would mean nothing |
| Tags and choices | a tag (`.mark-tag`) is a slanted plate in capitals of the display font, black on a flat color (`--ink`): the mark of a build, the phase of a changed item, "Your lane", the place in the profile. The chosen one of a `Choice` is the same plate in bone |
| Categories | weapon, vitality and spirit in the colors players already know, always with a text or label |
| Headings and numbers | Big Shoulders Display |
| Text | Outfit |
| Icons | one family, drawn in code. See "Icons" below |
| Smallest window | 980x640. The first launch is 540x820 (see `INTERFACE.md`, "First launch") |

The fonts have the SIL Open Font License and come inside the app.
## Christmas theme
On from December 1 to January 6, unless the player chooses Classic. Settings, Appearance, "Theme" chooses between Seasonal, Christmas and Classic, and "Snow and lights" turns off what moves in the Christmas theme (`snow`). The choice is in `settings.json` (`src/renderer/look.ts`, `themeOf`). Not tested in the game.

- **Colors.** A clear winter night in place of the violet: dark blue walls and panels, and a pale blue line. At the top of the page, a night sky fades from `#0f1c40` to transparent over 420 px (`christmas.css`). This is the intended look. The warm colors come from the lights. "High contrast" brightens the text and the line again. The theme has no pine green. Not tested in the game.
- **Lights.** Two strings of colored lights along the top of the page. They scroll with the page and blink slowly. They stand still without hardware acceleration or the Windows setting (`christmas.css`, `[data-calm]` and reduced motion). Not tested in the game.
- **Snow.** One canvas over the window (`src/renderer/design/Snow.tsx`), about 30 frames a second. The number of flakes depends on the window size. It stops when the window has no focus, when it is hidden, and without hardware acceleration or the Windows setting. A flake is soft, so it does not read as a dot beside a number.
- **Season.** The theme is read again when the window gets the focus (`src/renderer/main.tsx`), so the season can end while the app is open. Not tested in the game.
- **Snow caps.** A white cap of snow sits on the main button and on the current screen in the rail. It is one drift: its middle stretches, and its ends do not. Not tested in the game.
- **Hat.** A red hat sits on the logo.
- **Measured on 2026-12-24 in the development app.** About 20 ms of script in 3 s with focus, and no frame without focus. Not tested in the game.

## Opening
A window of its own, 320 x 360 px, before the main one (`src/renderer/design/Opening.tsx`, `opening.css`, `createOpening` in `src/main/windows.ts`). The pieces of the mask fly together, the eyes light up and the name rises. Under them is one line of text with a bar: "Checking for updates", "Downloading version 1.8.0" with how much is here and "Open now", or "Installing version 1.8.0". The main window loads behind it and takes its place after at least 1.5 s. GitHub has 6 s to answer: after that the app opens and the check goes on behind it. It also leaves when Deadlock opens during the download. After "Open now", the new version goes in when the window closes. There is no opening for an app that starts in the tray. The text size of Settings does not change it.

## Icons
Every screen and option has one emblem, on a grid of 48. All of them follow the mask of the logo: each facet takes one of four steps of light (opacity 1, 0.74, 0.52 and 0.34, lit from the left). Most emblems also have an eye (class `.eye`, `src/renderer/design/app.css`) that is always lit. Folder, play, copy and cards have none. The eye is white on the current item (`aria-current`) and on the main button. The family is in `src/renderer/design/icons.tsx`. Not tested in the game.
- **Screens:** swords for Match, two people side by side for Lobby, a crystal ball for Planner, a hat for Heroes, a gem for Items, and a person for Profile (the rail shows the player's picture when it has loaded).
- **Others:** a gear for Settings, and a folder, play, copy, cards and search.
- **Settings parts:** a spell book for Builds, an eye for Appearance, a shield for Backups.
- **Signs:** check, back, down, up, table and close are single lines on a grid of 24.
- **Logo:** a mask cut in red facets lit from the left, with light eyes and nothing behind it (`resources/icon.svg`, and `icon.ico` for the window, the installer and the tray). In `icon.ico` the sizes up to 128 px are bitmaps and only 256 px is PNG: Brave (seen on 2026-12-26), and probably every browser with the engine of Chrome, shows the general icon of Windows in its download list when the small sizes are PNG. The hat is added only in the Christmas theme. Not tested in the game.
- **Name:** HEXED is drawn, not typed (`Wordmark` in `icons.tsx`). The horns sit on the first and the last letter. The middle bars of the two E are the eyes, in the accent. It is used in the header, on the first setup screen and in the opening. The README shows it in `docs/images/cover.webp`. Not tested in the game.

The icons were drawn in code. Not tested in the game.

## Texts
- A title says what the screen is. A subtitle that only explains the title is not shown.
- Short texts. Each empty or error state says what to do next. Quotes of the texts are in `INTERFACE.md`, and the code is the source.

## Strips
Heroes and players stand side by side in one row, as strips cut on a slant (`.strips` in `src/renderer/design/ui.css`). The cut is 22 px, and 15 px in Match (`match.css`). The first strip has a straight left end, and the last one a straight right end. They replace the rounded boxes. Used in:
- Lobby: both teams, in two rows of six, and the party (`INTERFACE.md`, "Lobby").
- Match: the enemy team, and "Strongest heroes now".
- Planner: the board with both teams.
- Profile: "Your heroes", with the art of the cards.

Each strip takes the color of its hero. A free place is a panel. The text sits on a plate at the foot of the strip, inside the lean. In the Lobby, your own strip has a plate in the hero's color. Friends on Steam have an icon of the same color. Each group has one of four colors. Not tested in the game.

## Motion between screens
Elements with the same name travel to their new place when the screen changes. Only the cards that travel get a name: the clicked card of the hero grid, and the item of a build. The rule is in `tokens.css` (`data-move`). Without hardware acceleration, the change is instant, with no travel (`morph` in `src/renderer/bridge.ts`). Not tested in the game.

## Sizes
The layout follows the room that is left after the text size of Settings, which is a zoom: `body` is a size container called `window`, and the styles use `@container window (width < ...)`, `cqw` and `cqh`, never `@media` or `vh`. Two steps are enough for a screen, 1180 and 900 px. The smallest window with the largest text leaves 784x512. `--page` is the largest width of a page and `--side` its margin.

## Components
In `src/renderer/design/ui.tsx`: item icon, hero face, button, switch, notice, answer of an action, empty state. The rail is fixed at 92 px, with an icon and a label on each screen. It does not fold. See `INTERFACE.md`, "Navigation".

- **Search.** A field with an icon and rounded corners (`--r`), not a pill. Its border takes the accent when the field has focus (`.seek` in `ui.css`). Used in Heroes, Items, Planner and the header search (Ctrl+K). Not tested in the game.
- **Hero list.** A native select with its own drawing (`appearance: base-select`): the picture of each hero, and a thin scrollbar in the accent (`HeroSelect` in `ui.tsx`). Used in the tier list of items and in Profile. The list of ranks (`RankSelect`) is the same piece (`PictureSelect`), with the emblem of the rank and nothing behind it.
- **Description of an item.** Plates over the raised ground of the tip, or under the ground of the panel. Words of a kind take its color: weapon, vitality, spirit. Main numbers in the display font. (`.words` in `ui.css`)
- **Scrollbar.** A thin line in the accent, a little thicker under the pointer, and brighter on hover (`src/renderer/design/tokens.css`). Not tested in the game.

