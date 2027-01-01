# Privacy policy of Hexed

Draft. Not reviewed by a lawyer.

Last change: see the history of this file and the CHANGELOG.md.

## 1. Who is responsible

Hexed is a free program for Windows. The person responsible is 1kookieh, on GitHub: https://github.com/1kookieh
Contact: a private report at https://github.com/1kookieh/hexed/security/advisories/new. Only you and the person responsible can read it. Without an account on GitHub, use "Report a bug" in the app.

Hexed has no accounts and no ads. The author receives the messages that you write and send (section 2, "Messages to the author"). From version 2.2.6 on, the author can also receive anonymous usage data, only if you leave that option on when Hexed asks (section 2, "Usage data"). Versions up to 2.2.5 have no telemetry.

## 2. What leaves your computer, and to whom

Hexed sends data only to the services below. Each service also sees your IP address, as any website does.

| Service                                 | What is sent                                                                                                                             | Why                                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| deadlock-api.com                        | Your Steam account number. The match you are in, with its players. What you search for. Your API key, only if you typed one in Settings. | To get statistics, builds, your profile, the Lobby and the teams of a match.                                                                              |
| deadlock-api.com (images)               | The address of each picture of a hero, item or rank.                                                                                     | To show them.                                                                                                                                             |
| GitHub                                  | A request for the newest version of Hexed. The daily builds are read from GitHub Pages.                                                  | To check for updates and to get the builds of the day. Nothing about you is sent. The copy from the Microsoft Store does not check: the Store updates it. |
| Steam (avatar host and Steam News)      | The address of each picture that Hexed shows, and the app language when reading Deadlock patch notes.                                    | To show the pictures of the players and Valve's patch notes in your language. Nothing about you is sent.                                                  |
| Discord, if it is open on this computer | What you do in Deadlock while it runs: your hero, the kind of match, how many are in your party and since when.                          | To show it on your Discord profile, with the icon of Hexed.                                                                                               |

Notes:

- The search text and the account numbers go only to deadlock-api.com. They are not written to the log.
- The app reads daily builds that the project publishes on GitHub Pages. When these files are missing or old, the app asks deadlock-api.com itself.
- Discord shows that activity to other people, as your privacy settings there say. It has no name, account number or match number. Turn it off in Settings, Matches. Versions up to 1.9.4 do not have it.
- Hexed does not send your files or your log to anyone by itself. Of your settings, only the options in "Usage data" go out, when that is on. The support report goes along with a message only if you turn that on.
- These services can process the data outside your country. The author did not confirm where their servers are.

### Usage data

From version 2.2.6 on. Hexed asks in the first setup, where the box starts checked, or once in the middle of the window after an update. Nothing is sent before you leave the setup or answer. Turn it off at any time in Settings, App. A copy that has nowhere to send it does not show the option.

- **What is sent, once a day:** the version of Hexed, where it was installed from (installer, portable or Store), the version number of Windows, the language of the app, the lowest rank of your builds, and which of these options are on: the shop mod, the Street Brawl ratings, the next ability, the objective timers, the ultimate timers, the notification of a match, the activity on Discord, the automatic updates, the start with Windows and hardware acceleration. It also sends basic performance numbers (memory used by Hexed rounded to 10 MB, startup time rounded to 10 ms, window crashes, and coarse ranges of PC RAM and CPU threads — never hardware models or serial numbers), and how many days ago this copy sent it the last time, up to 30, so that the author can count people without a number for each one.
- **What is never sent:** your name, your Steam account, your matches, your files, or a number that tells your computer from another.
- **The way:** the app sends one card straight to a private Discord channel of the author. Discord sees your IP address, as any service does. The card in the channel does not show it. Once a day a program of the author on GitHub reads the cards and puts a summary with totals in the same channel.
- **How long:** the card stays in that channel until the author deletes it. Nothing in it tells which one is yours, so the author cannot find and delete yours alone.

### Messages to the author

"Report a bug" and "Suggest an idea" in the app open a window to write to the author. Nothing is sent before you press "Send".

- **What is sent:** the kind of message, your text, the contact that you may write, and your language. The app also sends the version of Hexed and of Windows. If you turn it on, the support report goes along: you can read it first.
- **The way:** the app sends the message straight to a private Discord channel of the author. Discord sees your IP address, as any service does, and handles the data under its own policy. The message in the channel does not show your IP address.
- **How long:** the message stays in that channel until the author deletes it. To have yours deleted, write another one in the same window and say when you sent it.

Versions up to 2.1.0 open a form on GitHub instead, and so does the website. That text is public.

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
- A report for support is shown on screen. It contains the last 200 lines of the log, masked. It only leaves when you send it with a message.

## 4. Other people's data

Hexed shows public match data of other players. This data comes from deadlock-api.com, which shows the matches of every account.

If you want your matches taken out of that site, ask there: https://deadlock-api.com/data-privacy. You log in with Steam. The site says the change takes 24 to 48 hours. When the site answers that an account is protected, Hexed shows no name, picture or match of it to other people.

## 5. Your controls

In Settings, open "Backups and data":

- Open the data folder.
- See the support report, and save it as a file if you want.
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

The author only receives the data that you write in a message, and you decide to send it. The services receive data only when you use a feature that needs it. This section was not reviewed by a lawyer.

## 8. Children

Hexed does not collect data from children in a special way. It has no accounts.

## 9. Changes to this policy

Changes are listed in the history of this file and in CHANGELOG.md. The history has the date of each one.
