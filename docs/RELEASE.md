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

Recommendation (a decision of the owner): the Store, beside the downloads of GitHub. The Store build needs three changes, none of them made or tested yet:

1. No updater of our own. The Store updates the app.
2. "Start with Windows" through a startup task of the package, not through the registry, which is private to a package.
3. Windows removes a package without running our uninstaller, so the app has to say to use "Undo all game changes" first.
