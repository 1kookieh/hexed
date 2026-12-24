# Security

## Supported version

Only the [latest release](https://github.com/1kookieh/hexed/releases/latest) gets fixes.

## Report a problem

Please do not open a public issue for a security problem. Use **Report a vulnerability** in the Security tab of this repository. Say which version you used and how to repeat the problem.

If that button does not work, write to [E-MAIL DE CONTATO] and say only that you have a security report. Do not send details by e-mail until the owner answers.

## What to expect

[NOME DO RESPONSÁVEL] reads each report and answers it in the same place. No response time is promised. When a fix is ready, it goes into a new release, and the release notes say what changed.

## How to check a download

Every release is made by the workflow in `.github/workflows/release.yml`. The files of a release are:

- `Hexed-<version>-setup.exe` (installer), `Hexed-<version>-portable.exe` and `Hexed-<version>.zip`
- `latest.yml` (the update file: SHA-512 of the installer, in base64)
- `SHA256SUMS.txt` (SHA-256 of the files above and of the software list `hexed-sbom.cdx.json`)
- `hexed-sbom.cdx.json` (the list of the packages inside the app)
- `hexed-release.txt` (the signature file; see below)

**Hashes.** In the folder with the downloaded files, run this in Git Bash:

```bash
sha256sum --check --ignore-missing SHA256SUMS.txt
```

Every line must say `OK`.

**Attestation.** The workflow makes a GitHub attestation for the installer, the zip and `latest.yml`. To check it with the GitHub CLI:

```bash
gh attestation verify "Hexed-<version>-setup.exe" --repo 1kookieh/hexed
```

**Signature file.** From 1.6.0 on, each release also has `hexed-release.txt`. It is an Ed25519 signature of the list of files. The app checks it, from 1.6.0 on, before it installs an update, and does not install one without a valid signature. Version 1.5.1 and older only compare the checksum in `latest.yml`.

## Windows signature

The installer has no Windows code-signing certificate. Windows SmartScreen may show a warning when you run it. The checks above show that the file is the one the workflow built. They do not replace a publisher signature.

## What Hexed never does

- It never reads or writes the memory of the game.
- It never injects a DLL or other code into the game.
- It never presses keys or moves the mouse.

What Hexed does touch, and what leaves your computer, is written in the app, in Settings, Privacy.
