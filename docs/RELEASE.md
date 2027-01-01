# Release

## When to make one

Not every change needs a version. Changes gather on `main`, under "Next version" in `CHANGELOG.md`, and go out together.

| Change | How it reaches the players |
|---|---|
| Builds, win rates, tier lists, new heroes and items | By itself (`builds.yml` and the API) |
| README, guide, pictures, docs | With the push to `main` |
| Code of the app: screens, texts, fixes | Only with a signed release |

Make a release when Hexed breaks, for example after an update of Deadlock, or when "Next version" has enough to be worth an update. A draft that was not signed is replaced by the next version.

To use the newest code on your own computer without a release, close Hexed in the tray, run `npm run dist` and open the `setup.exe` in `release/`. It installs over the copy that is there. Not tested yet over an installed copy.

## How it works

1. `release.yml` starts with the tag. It builds the files, attests where they come from and makes a **draft**.
2. Someone looks at the draft and opens its portable version.
3. `publish.yml` is started by hand on the same tag. It checks the files of the draft, and then waits for the owner.
4. The owner approves on GitHub. The workflow signs, publishes, and points the README and the site to the new files.

`publish.yml` has not run on a real release yet. Until it has, and when it cannot sign, the owner can still sign on their own computer: see "The spare way". `builds.yml` is a different job: it calculates the daily builds and does not make releases.

`release.yml` stops while `RELEASE_KEYS` in `src/main/updateKeys.ts` has fewer than two keys. The signature starts with the first release made with them. Publish on the same day as the check of the packages.

## One time: the keys

1. Make two key pairs. Run `npm run release:key` twice. It writes `hexed-key-1.pem` and `hexed-key-2.pem` in your user folder. To choose another place, run `npm run release:key -- "<path>"`. The path must be outside the project folder, or the script refuses. Type a passphrase of 12 characters or more, twice. The script never shows the passphrase.
2. Each run prints a public key line. Keep the private file offline, for example on an encrypted disk, and keep a copy in a second safe place. Never put it in the repository, in a cloud folder that syncs with the project, or in a chat.
3. Paste both public key lines into `RELEASE_KEYS` in `src/main/updateKeys.ts`. One is in use, and one is the spare. Commit that change before the next tag. `release:sign` refuses a key that is not in this list.

## One time: the messages of the players
"Report a bug" in the app writes to a webhook of Discord (`ARCHITECTURE.md`, "Messages to the author"). In Discord, copy the address of the webhook: the channel of the messages, "Edit Channel", "Integrations", "Webhooks". On GitHub, open "Settings", "Secrets and variables", "Actions", "New repository secret", with the name `FEEDBACK_WEBHOOK` and that address as the value. `release.yml` stops when the built app does not have it.

The usage data (`ARCHITECTURE.md`, "Usage data") goes to a webhook of another channel, so that it does not hide the messages. Make it the same way, with the name `USAGE_WEBHOOK`. It is optional: without it the app does not offer the option.

The daily summary (`usage.yml`) also needs `USAGE_BOT_TOKEN`: a bot of the Discord Developer Portal with "Message Content Intent" on, in the server with only "View Channel" and "Read Message History" for that channel. Without it the run ends without a summary.

## Each release

1. **Version.** `npm version <x.y.z> --no-git-tag-version` changes `package.json` and `package-lock.json`. A fix is a patch version, such as 1.8.1. See "Small versions" below.
2. **Changelog.** "Next version" in `CHANGELOG.md` becomes `<x.y.z> - <date>`, with Major, Minor and Patch Changes. It becomes the text of the release. Each line starts with a verb and says what the player notices. The up to three most important ones also go to `src/renderer/notes.ts`, with the day, and to the words of each language (`test/notes.test.ts` stops a version without them). The number follows the highest list that is there: 3.0.0, 2.1.0 or 2.0.1.
3. **Commit** on `main`, with `npm run check` passing. Look at the changes of `package-lock.json` since the last release: the signature says who built the files, and not that every package is good.
4. **Draft.** Push `main` and wait for `check.yml`. Make the tag `v<version>`, push only that tag, and wait for `release.yml`.
5. **Look at the draft.** Download it to an empty folder and open the portable version: after the approval the update installs itself on every computer. Check that all three `.exe` files (`Hexed-<version>-installer.exe`, `Hexed-<version>-portable.exe`, and `Hexed-<version>-setup.exe` for automatic updates) and `latest.yml` are present, and that `installer.exe` and `setup.exe` match `latest.yml`.
6. **Publish.** `gh workflow run publish.yml --ref v<version>`. The job `sign` waits for the owner: open the run on GitHub, "Review deployments", "Approve and deploy". Approve only a release that you asked for. A run without an approval publishes nothing.
7. **Look at it online.** The signature, both downloads, the README and the 12 pages of the site. The commit with the new links is made by GitHub, and does not start `check.yml`.
8. **Microsoft Store (`.appx`).** Pushing the tag `v<version>` also starts `store.yml` automatically (builds `Hexed-<version>-store.appx` with both webhooks and runs `scripts/store-test.ps1` on Windows). Download the `store-package` artifact into `release/store/`, confirm `<Identity ... Version="<version>.0" />` in `AppxManifest.xml`, and submit the `.appx` in Partner Center (**Hexed Companion**, `9PNDDV7C6XH5`; details in [STORE.md](STORE.md)). Automated API submission requires a Company Partner Center account with Microsoft Entra ID.
9. **Test.** Install or open the previous version in a temporary test folder and check that it finds, verifies, and downloads the new one without incrementing the manual installer download count.

## The key on GitHub

The key is a secret of the environment `release`. GitHub gives it only to a job of that environment, only for a tag `v*`, and only after the owner approves. The job that has it can write nowhere and runs no package: only Node, `scripts/release-ci.ts` and the files that it imports. A test checks both.

To put it there once: `npm run release:github -- "<private key file>"`. The command stops when the environment does not ask for an approval, lets administrators skip it, or accepts more than the tags `v*`. The passphrase opens the key in memory, and the key goes to GitHub without touching the disk. Nobody can read a secret back from GitHub, so keep the file.

Use a key that is already in `RELEASE_KEYS`. A new key would only be known to the copies that got the version that adds it: a copy that missed that version would refuse every later one.

What this gives up: whoever controls the GitHub account of the owner, or a token of it with write access, can also approve. Before, they could not sign. Two-step verification protects the account, and not a token that was stolen. The other key stays off GitHub, and signs the version that removes a leaked one.

## The spare way

`npm run release -- "<private key file>"` does the same from the computer of the owner. It needs `git` and `gh` with a login. It pushes `main`, waits for the checks, makes the tag, waits for the draft, checks the hash of the installer and the attestation of each file, asks for the passphrase, publishes and points the downloads to the new files. Started again after an error, it goes on from the draft that is already there.

The parts also work alone: `gh release download`, `npm run release:sign -- "<private key file>" "<folder>"`, and the upload and "Publish" on the GitHub page.

## Small versions

Fixes do not need a large release. The app looks for a new version when it opens and every 2 minutes, and installs it while Deadlock is closed. It downloads only the blocks that changed: from the block lists of the published installers, 1.5.1 to 1.6.0 was 2.2 of 122.6 MB, and 1.6.0 to 1.7.0 was 1.4 MB. A patch version is as small as that.

Every change of code needs the approval of the owner, also a small one. A second channel for code, without it, would let anyone who can write to the repository run a program on every computer with Hexed. The builds and numbers of each day are data, not code, and arrive without a release (`builds.yml`).

If something is wrong before the release is public, delete the draft and fix the cause. Do not move a tag that may already exist elsewhere: use a new version number. See [INCIDENTS.md](INCIDENTS.md).

## GitHub settings

Each item is a decision of the owner. The state below was read with the GitHub API on 2026-12-24.

| Setting | State on 2026-12-24 | Decision of the owner |
|---|---|---|
| Private vulnerability reporting | Enabled | Keep it on (used by [SECURITY.md](../SECURITY.md)) |
| Immutable releases | Disabled | Turn on, so a published release cannot change |
| Protected environment `release` | On since 2026-12-26 | The owner as required reviewer, no bypass for administrators, only the tags `v*` |
| Required review for tags `v*` | Not checked | Add a tag rule that needs approval |
| Two-factor sign-in with a passkey | Not checked | Turn on for the account |

## Windows signature for an individual in Brazil

Hexed has no Windows signature, so SmartScreen stops the first launch of a file that was downloaded in a browser. The updates that the app installs by itself are not stopped. Read again from the sources on 2026-12-26.

| Option | Cost | Warning | Points to check | Source |
|---|---|---|---|---|
| Microsoft Store, MSIX | Free, also the account of an individual. Asks for an ID and a selfie | None, from the first download. Microsoft signs the package | The policies do not name an app that changes the files of a game, so only the review tells. `EXE` in the Store needs a certificate of our own | [options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options), [account](https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account), [policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) |
| Certum Open Source, in the cloud | EUR 49 in the shop, before the tax | Stays until the reputation grows. Shows a publisher | Only for individuals. The certificate has the legal name of the owner after "Open Source Developer". No country list was found | [shop](https://shop.certum.eu/open-source-code-signing-on-simplysign.html), [documents](https://support.certum.eu/en/code-signing-required-documents/) |
| OV certificate | US$150 to 300 a year. The key is in hardware or in the cloud of the seller | Same as above | Price to confirm with the seller | [options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) |
| EV certificate | US$400 or more a year | Same as OV since 2024 | Not worth it for this | [options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) |
| Azure Artifact Signing | US$9.99 a month | Same as OV | Individuals only in the USA and Canada | [options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) |
| SignPath Foundation | Free for open source | Same as OV. The publisher is SignPath Foundation | Asks for a "verifiable reputation" of the project, which a new repository does not have. No proprietary part: a file of Valve is in the history up to 1.5.0 | [terms](https://signpath.org/terms) |

Reputation takes "several weeks and hundreds of clean installs", says [Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). Without a signature it starts from zero with each version. There is no form to ask for it for the computers of consumers.

The owner chose the Store on 2026-12-26, beside the downloads of GitHub. The package, its differences and the steps are in [STORE.md](STORE.md). The downloads of GitHub keep the warning.
