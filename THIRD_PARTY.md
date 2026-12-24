# Third-party work

Hexed is licensed under GPL-3.0-only (see `LICENSE`). It is a derivative of GPL-3.0 code because it adapts parts of [Deadlock Stats](https://github.com/PharellJay/deadlock-stats), which is GPL-3.0. Those parts are listed below.

| Project                                                                                                                                                                  | License                         | What Hexed uses                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [sxndmxn/deadlock-build-sync](https://github.com/sxndmxn/deadlock-build-sync)                                                                                            | MIT, Copyright (c) 2026 sxndmxn | the KV3 layout, the order of a safe cache write (`src/core/kv3.ts`, `src/core/buildCache.ts`, `src/game/files.ts`) and the idea of ranking items by adoption and effect (`src/core/base.ts`)                                                      |
| [PharellJay/deadlock-stats](https://github.com/PharellJay/deadlock-stats)                                                                                                | GPL-3.0                         | the build code layout (`src/core/buildCode.ts`), the launch option and `gameinfo.gi` edits (`src/core/gameConfig.ts`), log lines (`src/game/logTail.ts`, `src/game/steam.ts`), and the approach of the store mod (`mod/match_build.js`)           |
| [SteamDatabase/GameTracking-Deadlock](https://github.com/SteamDatabase/GameTracking-Deadlock)                                                                            | Valve content                   | field numbers of `CMsgHeroBuild` and the original store layout that the mod extends                                                                                                                                                               |
| [deadlock-api](https://deadlock-api.com)                                                                                                                                 | public API                      | all statistics, names and images                                                                                                                                                                                                                  |
| [Outfit](https://fonts.google.com/specimen/Outfit) and [Big Shoulders Display](https://fonts.google.com/specimen/Big+Shoulders+Display) (through `@fontsource-variable`) | SIL Open Font License 1.1       | interface fonts, bundled in the app. License texts: `node_modules/@fontsource-variable/outfit/LICENSE` and `node_modules/@fontsource-variable/big-shoulders-display/LICENSE`; the installers also ship them as `licenses/` next to the executable |

The need for the `Mod` and `Write` paths in `gameinfo.gi`, and the packages that write the root folder as an empty text, were learned from [Grimoire](https://github.com/Slush97/grimoire) (MIT). The copies that stay behind when a mod is turned off were learned from [Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager) (GPL-3.0). No code was copied.

## Notice for the MIT code

The MIT license requires the copyright and permission notice to be kept in all copies or substantial portions of the Software. The notice for deadlock-build-sync, as published in its repository, is:

```text
MIT License

Copyright (c) 2026 sxndmxn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Valve content: review before the repository becomes public

`mod/citadel_shop_mods_build.xml` is a layout reconstructed from Valve's game file with Source 2 Viewer. The layout belongs to Valve. The app compiles it into the mod package that it writes to the game, so the same content is in the installers. Review this file (and decide whether to keep it, replace it with an original layout, or remove it) before the repository or any release becomes public.

## Trademarks

Hexed is not affiliated with, endorsed by or sponsored by Valve Corporation. Deadlock and Steam are trademarks of Valve Corporation.
