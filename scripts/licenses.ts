/** Writes the license of every package that goes inside the app to .cache/licenses.txt, which the installer carries. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Package {
  name: string;
  version: string;
  license?: string;
  dependencies?: Record<string, string>;
}
const read = (folder: string): Package => JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Package;

// The packages are all at the first level: "npm ls" would show it, and a missing folder stops the build.
const found = new Map<string, string>();
const wanted = Object.keys(read(".").dependencies ?? {});
for (let name = wanted.pop(); name; name = wanted.pop()) {
  if (found.has(name)) continue;
  const folder = join("node_modules", name);
  const { version, license = "", dependencies = {} } = read(folder);
  if (!license) throw new Error(`${name} does not name its license`);
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|notice)/i.test(file));
  const text = files.map((file) => readFileSync(join(folder, file), "utf8").trim()).join("\n\n");
  found.set(
    name,
    `${name} ${version}\nLicense: ${license}\n\n${text || "The package has no license text of its own."}`,
  );
  wanted.push(...Object.keys(dependencies));
}
const line = `\n\n${"-".repeat(80)}\n\n`;
const intro = "Hexed includes the packages below. The licenses of Electron and Chromium are in files of their own.";
mkdirSync(".cache", { recursive: true });
writeFileSync(
  join(".cache", "licenses.txt"),
  [intro, ...[...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, text]) => text)].join(line),
);
console.log(`Licenses of ${found.size} packages`);
