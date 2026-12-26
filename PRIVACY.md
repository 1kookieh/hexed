# Privacy policy of Hexed

Draft. Not reviewed by a lawyer.

Last change: see the history of this file and the CHANGELOG.md.

## 1. Who is responsible

Hexed is a free program for Windows. The person responsible is 1kookieh, on GitHub: https://github.com/1kookieh
Contact: a private report at https://github.com/1kookieh/hexed/security/advisories/new. Only you and the person responsible can read it.

Hexed has no server, no accounts, no ads and no telemetry. The author receives nothing from the program.

## 2. What leaves your computer, and to whom

Hexed sends data only to the services below. Each service also sees your IP address, as any website does.

| Service                                 | What is sent                                                                                                                             | Why                                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| deadlock-api.com                        | Your Steam account number. The match you are in, with its players. What you search for. Your API key, only if you typed one in Settings. | To get statistics, builds, your profile, the Lobby and the teams of a match.                                                                              |
| deadlock-api.com (images)               | The address of each picture of a hero, item or rank.                                                                                     | To show them.                                                                                                                                             |
| GitHub                                  | A request for the newest version of Hexed. The daily builds are read from GitHub Pages.                                                  | To check for updates and to get the builds of the day. Nothing about you is sent. The copy from the Microsoft Store does not check: the Store updates it. |
| Steam (avatar host)                     | The address of each picture that Hexed shows.                                                                                            | To show the pictures of the players.                                                                                                                      |
| Discord, if it is open on this computer | What you do in Deadlock while it runs: your hero, the kind of match, how many are in your party and since when.                          | To show it on your Discord profile, with the icon of Hexed.                                                                                               |

Notes:

- The search text and the account numbers go only to deadlock-api.com. They are not written to the log.
- The app reads daily builds that the project publishes on GitHub Pages. When these files are missing or old, the app asks deadlock-api.com itself.
- Discord shows that activity to other people, as your privacy settings there say. It has no name, account number or match number. Turn it off in Settings, Matches. Versions up to 1.9.4 do not have it.
- Hexed does not send your files, your settings or your log to anyone.
- These services can process the data outside your country. The author did not confirm where their servers are.

## 3. What stays on your computer

Hexed keeps its files in this folder: `%APPDATA%\Hexed`. The copy from the Microsoft Store uses `%LOCALAPPDATA%\Packages`, in the folder of Hexed there.

| What                                                               | Kept for                                                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Settings (`settings.json`), including your Steam account number    | Until you change or delete it.                                                                                             |
| Bases (`bases.json`)                                               | Replaced by the next daily run.                                                                                            |
| Statistics for matches and the Broker (`pool.json`, `broker.json`) | Replaced by the next daily run.                                                                                            |
| Statistics from the API (`cache` folder)                           | Files older than 14 days are deleted. The app checks at start and then every 24 hours.                                     |
| Answers about other players (search, profiles, Lobby)              | Only in memory, while the app runs. They are not written to disk.                                                          |
| Your own match history (`history` folder)                          | Until you delete your data. Hexed does not delete it by itself.                                                            |
| Copies of game files (`backups` folder)                            | At most 5 copies for each kind. Copies older than 30 days are deleted. The oldest copy of each kind is kept up to 90 days. |
| Log (`logs\hexed.log`)                                             | 30 days, and at most 512 KB. Names, paths and long numbers are masked before they are written.                             |

More details:

- Your API key, if you gave one, is encrypted by Windows for your user account. It is stored only if Windows can encrypt it.
- The pictures of other players are removed from the internal browser when the app starts and when it closes.
- A report for support is shown on screen. It contains the last 200 lines of the log, masked. The app never sends it.

## 4. Other people's data

Hexed shows public match data of other players. This data comes from deadlock-api.com, which shows the matches of every account.

If you want your matches taken out of that site, ask there: https://deadlock-api.com/data-privacy. You log in with Steam. The site says the change takes 24 to 48 hours. When the site answers that an account is protected, Hexed shows no name, picture or match of it to other people.

## 5. Your controls

In Settings, open "Backups and data":

- Open the data folder.
- See the support report, and save it as a file if you want. The app never sends it.
- Undo everything that Hexed changed in the game.
- Delete my data. This deletes what Hexed keeps on this computer, including the backups of game files, and closes the app. Undo the game changes first.

The uninstaller, also from Settings, App, asks the same two questions: undo the changes in the game, and delete the data. The copy from the Microsoft Store is different: Windows removes it with its data and its backups, and does not undo the changes in the game. Undo them in Settings first.

## 6. Your rights (LGPD)

Law 13.709/2018 (LGPD), articles 9 and 18: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm

You can ask for:

- information about the data and how it is used (art. 9);
- confirmation, access, correction, deletion, portability, and information about sharing (art. 18).

Most of this you do in the app: open the folder, undo the game changes, and delete your data. For the rest, use the contact of section 1.

For matches on deadlock-api.com, use that site (section 4).

## 7. Legal basis

The author receives no personal data. The services receive data only when you use a feature that needs it. This section was not reviewed by a lawyer.

## 8. Children

Hexed does not collect data from children in a special way. It has no accounts.

## 9. Changes to this policy

Changes are listed in the history of this file and in CHANGELOG.md. The history has the date of each one.
