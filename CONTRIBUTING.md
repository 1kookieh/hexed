# Contributing to Hexed

Thanks for looking at the project. Hexed is a Windows app, and it is licensed under GPL-3.0-only (see `LICENSE`).

## Setup

- Node.js 22 (22.18 or later) and Git
- Windows 10 or 11

```bash
npm ci
npm run dev:ui
npm run check
```

`npm run dev:ui` starts the app with sample data, so you can work on the interface without Steam or Deadlock.

## Before you open a pull request

- Run `npm run check` (typecheck, lint and tests). It must pass.
- Keep one subject per commit, with small commits.
- Write code, interface text, docs and commit messages in English.
- Put thresholds and weights in `src/core/config.ts`.

## Bug reports

- For a bug, use "Report a bug" in the app and turn on the support report, or open an issue. For an issue, the report is a file: it is in Settings, Backups and data (Privacy in older versions). Show it, then save it as a file. Do not paste raw logs, account numbers or keys.
- For a security problem, do not open an issue. Use the private report described in [SECURITY.md](SECURITY.md).

## Limits

These are part of the design and are not up for debate in a pull request:

- Never read or write game process memory, inject code into the game, or simulate keyboard or mouse input.
- Never write to Steam or game files without a restorable backup.
- Tests use copies in temporary folders, never the real Steam or game folders.
- Builds that Hexed did not create are never changed or deleted.

## Code origin

If you adapt code from another project, add its origin and license to `THIRD_PARTY.md` in the same commit. Code adapted from GPL-3.0 projects keeps the project under GPL-3.0.
