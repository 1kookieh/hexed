/** Runs inside the package (scripts/store-test.ps1): starts a program as a child, and then as the app does it. */
import { spawnSync } from "node:child_process";
import { openFromDesktop } from "../src/game/steam.ts";

const [, , program = ""] = process.argv;
spawnSync(program, ["child"]);
openFromDesktop(program);
