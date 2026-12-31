# Incidents

Steps for the owner when something goes wrong. Each case has four steps: **contain**, **check**, **fix**, **tell**. Keep a short written record of each step, with the date.

Contact: 1kookieh, through a private report: https://github.com/1kookieh/hexed/security/advisories/new.

Related: how releases are made and signed is in [RELEASE.md](RELEASE.md). How users check a download is in [SECURITY.md](../SECURITY.md).

## (a) A bad or tampered release

Examples: a file that does not match the workflow build, a release with a bug that breaks the game files, a release that does not start.

- **Contain.** Edit the release on GitHub and set it back to a draft, or delete its files. Do not move or delete a tag that users may already have. Publish the fix as the next version.
- **Check.** Download the files of the tag into an empty folder. Compare their SHA-256 with the one that GitHub shows on the release. Compare the files with the run of `release.yml` for the same commit. Check the attestation with `gh attestation verify` (see [SECURITY.md](../SECURITY.md)).
- **Fix.** Make a new version with the normal steps in [RELEASE.md](RELEASE.md). The workflow builds it again. Do not sign a file that does not match the build.
- **Tell.** Write in the release notes what is wrong and what to do. Answer the people who reported it.

## (b) A leaked signing key

One key can be a secret of the environment `release` on GitHub. The other stays offline (see [RELEASE.md](RELEASE.md)). This case is a private half that someone else could have read or used.

- **Contain.** Stop signing with that key at once. If it is the one on GitHub, delete the secret `RELEASE_KEY` of the environment `release`, and reject the runs of `publish.yml` that wait. Keep the other key, which is still trusted, for the next signed release.
- **Check.** List the releases signed with the leaked key, and the date of each signature. Check the files of each one against the tag build, as in (a).
- **Fix.** Make a new pair with `npm run release:key`, outside the project folder. Publish a version that adds the new public key to `RELEASE_KEYS` in `src/main/updateKeys.ts`. Sign that version with the key that is still trusted. Then remove the leaked public key in a later version.
- **Tell.** Say which versions are affected. Say that copies that have not updated still trust the leaked key, and that they should update. If both keys leaked, copies cannot update by themselves. Then tell people to download the new installer from the release page and check its hashes by hand.

## (c) A leaked token or GitHub account

The workflows use only the token that GitHub gives each run (`github.token`). `builds.yml` can use two keys of the deadlock-api (`DEADLOCK_API_KEY`, `DEADLOCK_API_KEY_2`): a leak of one only spends its limit, and the owner asks the API for a new one. Once the key is on GitHub, `publish.yml` signs with it after the owner approves, and the account of the owner can approve. So an account or a token in the hands of someone else is also case (b).

- **Contain.** Revoke the token in GitHub settings. If the account is involved, change the password, end the other sessions and check that two-factor sign-in is on. Remove any token from the repository settings that is not needed.
- **Check.** Look at the recent releases, tags, workflow runs and Pages deployments. Look at the settings and the list of people with access. Look at the security log of the account.
- **Fix.** Delete what the attacker made, as in (a). Look at the runs of `publish.yml`: each approval is there. If one was not yours, follow (b), and sign the next version with the offline key. Version 1.5.1 and older only compare the checksum in `latest.yml`, so they do accept it: publish a signed release as soon as you have the repository back. A file that a user installs by hand is not checked by the app.
- **Tell.** Say what was touched and when. If a release was affected, follow (a).

## (d) Personal data exposed

The data of a player stays on that player's computer. The app sends requests to deadlock-api, Steam and GitHub. A message to the author goes from the app to a private Discord channel. So most cases do not involve data that the author holds.

When the author does hold data, the cases are: a message in the private Discord channel, an issue or a comment that someone wrote, a report file that someone sent, text pasted into a pull request, or something committed by mistake.

- **Contain.** Edit or delete the message, issue, comment or file. If the address of the webhook leaked, delete the webhook (`ARCHITECTURE.md`, "Messages to the author"). Lock the issue if needed. If data was committed, removing it from the history needs a backup first and the owner's decision.
- **Check.** Write down what data it is, whose it is, how many people, and since when. Decide if there is a relevant risk to the people.
- **Fix.** Remove the data where it was kept. Change any key or token that was exposed, as in (c).
- **Tell.** When there is relevant risk, the law asks for a report to the ANPD and to the people, as described below.

### Brazilian law (draft, not legal advice)

This part is a draft and is not legal advice. Check it with a lawyer before you rely on it.

- Law 13.709/2018, art. 48: the person in charge must tell the ANPD and the holder of the data about a security incident that may cause relevant risk or damage. Source: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
- Resolution CD/ANPD 15/2024, arts. 5, 6 and 9: the report must be made within 3 business days when there is relevant risk. Source: https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html
- Resolution CD/ANPD 2/2022: a natural person who processes data can be a small processing agent (art. 2, I). A small agent has doubled time limits (art. 14, II). It may give a contact channel instead of a data protection officer (art. 11).

Sources checked on 2026-12-24.
