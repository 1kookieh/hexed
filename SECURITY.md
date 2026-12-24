# Security

Only the [latest release](https://github.com/1kookieh/hexed/releases/latest) gets fixes.

Found a way to make Hexed run code, read files it should not, or damage a Steam or game file? Please do not open a public issue. Use **Report a vulnerability** in the Security tab of this repository, and say which version you used and how to repeat it. If that button is not there, open an issue that only says you have a security report, with no details.

## What Hexed touches

- It reads `console.log` and `gameinfo.gi` of Deadlock, and the Steam files that say where the game is and which account is in use.
- It writes the builds file of your account, and, with the shop mod, one add-on file and the lines of `gameinfo.gi` that load it. Each file gets a backup first. Settings, Advanced puts it back.
- It asks deadlock-api for statistics, players and pictures, Steam for the pictures of players, and GitHub for new versions. There is no tracking.
- It never reads or writes the memory of the game, injects code, or presses keys.

The files are not signed yet. `latest.yml` in each release has the SHA-512 of the installer.
