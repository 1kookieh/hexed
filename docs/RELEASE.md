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

Steps for the owner. The workflow `.github/workflows/release.yml` builds the files. The owner signs them on the owner's computer. `builds.yml` is a different job: it calculates the daily builds and does not make releases.

`release.yml` stops while `RELEASE_KEYS` in `src/main/updateKeys.ts` has fewer than two keys. The signature starts with the first release made with them. Do step 4 on the same day as the check of the packages.

## One time: the keys

1. Make two key pairs. Run `npm run release:key` twice. It writes `hexed-key-1.pem` and `hexed-key-2.pem` in your user folder. To choose another place, run `npm run release:key -- "<path>"`. The path must be outside the project folder, or the script refuses. Type a passphrase of 12 characters or more, twice. The script never shows the passphrase.
2. Each run prints a public key line. Keep the private file offline, for example on an encrypted disk, and keep a copy in a second safe place. Never put it in the repository, in a cloud folder that syncs with the project, or in a chat.
3. Paste both public key lines into `RELEASE_KEYS` in `src/main/updateKeys.ts`. One is in use, and one is the spare. Commit that change before the next tag. `release:sign` refuses a key that is not in this list.

## Each release

1. **Version.** `npm version <x.y.z> --no-git-tag-version` changes `package.json` and `package-lock.json`. A fix is a patch version, such as 1.8.1. See "Small versions" below.
2. **Changelog.** "Next version" in `CHANGELOG.md` becomes `<x.y.z> - <date>`, with Major, Minor and Patch Changes. It becomes the text of the release. Each line starts with a verb and says what the player notices. The number follows the highest list that is there: 3.0.0, 2.1.0 or 2.0.1.
3. **Commit** on `main`, with `npm run check` passing. Look at the changes of `package-lock.json` since the last release: the signature says who built the files, and not that every package is good.
4. **Publish.** Run `npm run release -- "<private key file>"`. It needs `git` and `gh` with a login. It does the rest:
   - pushes `main` and waits for `check.yml`
   - makes the tag `v<version>`, pushes it and waits for `release.yml`, which makes a **draft** with the files and attests who built them
   - downloads the draft and runs `release:sign`, which checks the hash of the installer and the attestation of each file, and then asks for the passphrase. Before you type it, open the portable version from the folder that the command names: after the signature the update installs itself on every computer
   - uploads `hexed-release.txt` and publishes the draft as "Release <version>". Then it points the download buttons of the README to the new files, with a commit on `main`.

   Started again after an error, it runs a failed build again, or goes on from the draft that is already there. The whole command has not run on a real release yet: only its first checks did.
5. **Test.** Install the previous version in a test folder and check that it finds the new one. Not tested yet: no test of this flow is in the repository.

The parts also work alone: `gh release download`, `npm run release:sign -- "<private key file>" "<folder>"`, and the upload and "Publish" on the GitHub page.

## Small versions

Fixes do not need a large release. The app looks for a new version when it opens and every 2 minutes, and installs it while Deadlock is closed. It downloads only the blocks that changed: from the block lists of the published installers, 1.5.1 to 1.6.0 was 2.2 of 122.6 MB, and 1.6.0 to 1.7.0 was 1.4 MB. A patch version is as small as that.

Every change of code needs the signature of the owner, also a small one. There is no way around it on purpose: a second channel for code would let anyone who gets into the repository run a program on every computer with Hexed. The builds and numbers of each day are data, not code, and arrive without a release (`builds.yml`).

If something is wrong before the release is public, delete the draft and fix the cause. Do not move a tag that may already exist elsewhere: use a new version number. See [INCIDENTS.md](INCIDENTS.md).

## GitHub settings

Each item is a decision of the owner. The state below was read with the GitHub API on 2026-12-24.

| Setting | State on 2026-12-24 | Decision of the owner |
|---|---|---|
| Private vulnerability reporting | Enabled | Keep it on (used by [SECURITY.md](../SECURITY.md)) |
| Immutable releases | Disabled | Turn on, so a published release cannot change |
| Protected environment for the release job | Not used by `release.yml` | Create one, with the owner as required reviewer |
| Required review for tags `v*` | Not checked | Add a tag rule that needs approval |
| Two-factor sign-in with a passkey | Not checked | Turn on for the account |

## Windows signature for an individual in Brazil

Hexed has no Windows signature. This table lists the options. It was prepared on 2026-12-24 from the sources in the last column. Re-check each source before you act: the availability in Brazil was not verified.

| Option | What it says | Points to check | Source |
|---|---|---|---|
| Microsoft Store | Microsoft signs an MSIX again, free. An individual account has no fee | Availability in Brazil not verified. Policies 10.2.2, 10.2.8 and 10.2.9 need review: Hexed changes files of Steam, and no clause found names it | https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options |
| OV certificate | About US$150 to 300 a year. The key is in hardware | SmartScreen reputation still has to grow. EV no longer skips it | Price and rules to confirm with the seller |
| Azure Artifact Signing | For individuals only in the USA and Canada | Brazil is not on the list | Microsoft documentation, to re-check |
| SignPath Foundation | Free for open source | The terms say the project "may not contain any proprietary, non open-source component". Since the mod is made from the game of the player, the project has no file of Valve any more. The old one is still in the history up to 1.5.0, so ask SignPath first | https://signpath.org/terms |
| Certum Open Source | Terms not checked for this text | Availability in Brazil not verified | Seller's page, to re-check |

Recommendation (a decision of the owner): keep the Ed25519 signature now. Later, buy an OV certificate or publish in the Store.
