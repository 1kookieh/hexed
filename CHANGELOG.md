# Changelog

One entry per completed phase or visible app change, the most recent at the top.

## 1.0.0 - 2026-12-24
- An error in one screen no longer blanks the whole window: the rest of the app keeps working.
- Dates of the statistics are short, such as "Nov 26 to Dec 24".
- Profile screen, opened from the player's picture in the header: name, Steam picture, rank, the form of the last 20 matches, KDA, souls per minute, the heroes played and the last 50 matches. The Match screen shows a summary of it while no match runs. Not tested in the game.
- History rows show how the match ended, and the K/D/A when the API knows the match. Not tested in the game.
- The Play button is in the header on every screen while the game is closed. Not tested in the game.
- The Planner asks for your hero after the sixth enemy. When both teams are complete, the answers take the place of the picker. Not tested in the game.
- Settings: the lowest rank is chosen from tiles with each emblem, and a button confirms the change. Not tested in the game.
- A match restored between its two builds keeps the time of its first import, and replayed answers from before it are ignored.
- Updates are refused during a match, wait for a write to the game files to end, and say so when the install does not start.
- The release workflow refuses a tag that differs from the version in `package.json`.
- Updates through GitHub Releases. The installed copy downloads new versions by itself, and the portable copy opens the release page. Not tested against a real release.
- Options "Update by itself" and "Keep running when the window closes", both on by default.
- Settings is one page with six parts, opened from the gear at the top right. The screen rail is fixed at 92 px. Not tested in the game.
- A hero played in two ways gets one match build for each way. The mod selects the second build after the first one, and then the first again. Not tested in the game.
- The team note covers all six enemies together. Answers go inside their phase, and in the late game between the items of the base. Not tested in the game.
- A match build is removed only when its hero loses the base of that style.
- The built page has a Content Security Policy.
- The project is licensed GPL-3.0-only (`LICENSE`).
- The bases of all heroes update once a day, at 04:00, and stay saved. Opening the app asks for nothing again.
- A hero played in two ways, such as gun and spirit, gets a base for each way in "My Builds". Not tested in the game.
- The app keeps its use of the API inside the limit on each computer. When the limit runs out, the daily calculation of the bases continues later, and each hero keeps its previous bases until then.
- Builds follow the high-rank players who main each hero: which build, which items and in what order.
- The purchase path fits the hero's souls and slots, with components before upgrades, ready for auto-buy. Hyper Late holds what only a long match pays for.
- Options beside each phase and for the whole match, which auto-buy ignores.
- Imbue targets on every imbue item, a useful note on each item and the sell order in the Late Game category.
- Two fixed builds per hero: Base and Match.
- Match build: swaps and situational items based on what players buy more against each enemy, with the reason in the item note.
- Reads the match from the game log, including reconnections and an incomplete enemy team.
- Base builds can be installed, removed and restored in the build cache, with backup.
- Hero build message, build code and binary KV3 file format.
- Base build for every playable hero from the deadlock-api, and a command line to inspect it.
- Project setup.
- Documentation.
