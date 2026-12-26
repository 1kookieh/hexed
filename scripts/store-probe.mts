/** Runs inside the package (scripts/store-test.ps1): writes next to Steam, and starts it as a child and as the app does. */
import { spawnSync } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { openFromDesktop } from "../src/game/steam.ts";

const [, , program = ""] = process.argv;
// The app replaces a file in the same way: a new one takes its name.
const file = join(dirname(program), "written.txt");
writeFileSync(`${file}.new`, "from the package");
renameSync(`${file}.new`, file);
spawnSync(program, ["child"]);
openFromDesktop(program);
openFromDesktop("steam://rungameid/1422450");
openFromDesktop(join(dirname(program), "close-steam.lnk"));
