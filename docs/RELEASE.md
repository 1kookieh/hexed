# Release

Steps for the owner. The workflow `.github/workflows/release.yml` builds the files. The owner signs them on the owner's computer. `builds.yml` is a different job: it calculates the daily builds and does not make releases.

`release.yml` stops while `RELEASE_KEYS` in `src/main/updateKeys.ts` has fewer than two keys. The signature starts with the first release made with them. Do steps 4 to 10 on the same day.

## One time: the keys

1. Make two key pairs. Run `npm run release:key` twice. It writes `hexed-key-1.pem` and `hexed-key-2.pem` in your user folder. To choose another place, run `npm run release:key -- "<path>"`. The path must be outside the project folder, or the script refuses. Type a passphrase of 12 characters or more, twice. The script never shows the passphrase.
2. Each run prints a public key line. Keep the private file offline, for example on an encrypted disk, and keep a copy in a second safe place. Never put it in the repository, in a cloud folder that syncs with the project, or in a chat.
3. Paste both public key lines into `RELEASE_KEYS` in `src/main/updateKeys.ts`. One is in use, and one is the spare. Commit that change before the next tag. `release:sign` refuses a key that is not in this list.

## Each release

1. **Version.** `npm version <x.y.z> --no-git-tag-version` changes `package.json` and `package-lock.json`.
2. **Changelog.** Add the entry in `CHANGELOG.md`.
3. **Commit and merge** to `main`, with `npm run check` passing.
4. **Tag.** Create the tag `v<version>` on that commit and push it. The workflow stops if the tag does not match `package.json`.
5. **Build.** `release.yml` runs `npm audit`, `npm run check` and `npm run dist`. It makes `SHA256SUMS.txt` and `hexed-sbom.cdx.json`, makes the attestation of the installer, the zip and `latest.yml`, and creates a **draft** release with the files. Check that the run is green.
6. **Download.** From the draft, download the files into an empty folder: the setup `.exe`, the zip, `latest.yml`, and `SHA256SUMS.txt`.
7. **Check.** Look at the changes of `package-lock.json` since the last release: the attestation says who built the files, and not that every package is good. In that folder, run `sha256sum --check --ignore-missing SHA256SUMS.txt`. Every line must say `OK`. Run `gh attestation verify "Hexed-<version>-setup.exe" --repo 1kookieh/hexed`.
8. **Sign.** Run `npm run release:sign -- "<private key file>" "<folder>"`, and type the passphrase. The script checks that the folder has `latest.yml` and the installer, that the hash of the installer is in `latest.yml`, that GitHub attests each file as built by `release.yml` from the commit of the tag, and that the key is in `RELEASE_KEYS`. It needs `git`, the tag on this computer and `gh` with a login. It writes `hexed-release.txt` into the folder.
9. **Add the proof.** Upload `hexed-release.txt` to the draft release, on the GitHub page. Check that it is there.
10. **Publish.** Publish the draft. The app looks at the latest published release only.
11. **Test.** Install the previous version in a test folder and check that it finds the new one. Not tested yet: no test of this flow is in the repository.

If something is wrong before step 10, delete the draft and fix the cause. Do not move a tag that may already exist elsewhere: use a new version number. See [INCIDENTS.md](INCIDENTS.md).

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
