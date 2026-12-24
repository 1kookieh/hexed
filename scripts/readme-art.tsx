/**
 * Draws the buttons, badges and icons of the README, with the version of package.json: npm run readme-art
 * They are files of the repository, so they need no other service and also show while it is private.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Icon, type IconName } from "../src/renderer/design/icons.tsx";

const OUT = "docs/images/readme";
interface Package {
  version: string;
  devDependencies: Record<string, string>;
}
const { version, devDependencies } = JSON.parse(await readFile("package.json", "utf8")) as Package;
const major = (name: string): string => /\d+/.exec(devDependencies[name] ?? "")?.[0] ?? "";

const FONT = 'font-family="Segoe UI, system-ui, -apple-system, Helvetica, Arial, sans-serif"';
/** Close enough for Segoe UI and its stand-ins: the text also gets this exact length. */
const widthOf = (text: string, size: number): number => {
  const units = [...text].reduce((sum, letter) => {
    if ("ijl.,|' 1".includes(letter)) return sum + 0.36;
    if ("mwMW".includes(letter)) return sum + 0.88;
    return sum + (/[A-Z]/.test(letter) ? 0.67 : 0.57);
  }, 0);
  return Math.round(units * size);
};
const save = (name: string, svg: string): Promise<void> => writeFile(join(OUT, `${name}.svg`), `${svg}\n`);

/** An icon of the app inside another drawing. The page of the app is not there, so the eyes get their color here. */
const emblem = (name: IconName, color: string, size: number, x = 0, y = 0): string =>
  renderToStaticMarkup(<Icon name={name} size={size} />)
    .replace("<svg ", `<svg x="${x}" y="${y}" color="${color}" `)
    .replaceAll('class="eye"', 'fill="#fff"');

function button(name: string, look: { icon: IconName; title: string; detail: string; fill: string; ink: string }) {
  const { icon, title, detail, fill, ink } = look;
  const text = Math.max(widthOf(title, 17), widthOf(detail, 12));
  const width = 58 + text + 20;
  return save(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="56" viewBox="0 0 ${width} 56" role="img" aria-label="${title}, ${detail}">
  <rect width="${width}" height="56" rx="16" fill="${fill}"/>
  ${emblem(icon, ink, 28, 17, 14)}
  <g fill="#fff" ${FONT}>
    <text x="58" y="26" font-size="17" font-weight="700">${title}</text>
    <text x="58" y="43" font-size="12" opacity=".78">${detail}</text>
  </g>
</svg>`,
  );
}

function badge(name: string, label: string, value: string, color: string) {
  const [left, right] = [widthOf(label, 13) + 24, widthOf(value, 13) + 24];
  const width = left + right;
  return save(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" viewBox="0 0 ${width} 28" role="img" aria-label="${label}: ${value}">
  <clipPath id="round"><rect width="${width}" height="28" rx="9"/></clipPath>
  <g clip-path="url(#round)"><rect width="${width}" height="28" fill="#1d1b26"/><rect x="${left}" width="${right}" height="28" fill="${color}"/></g>
  <g font-size="13" font-weight="600" text-anchor="middle" ${FONT}>
    <text x="${left / 2}" y="18.5" fill="#d9d5e3">${label}</text>
    <text x="${left + right / 2}" y="18.5" fill="#fff">${value}</text>
  </g>
</svg>`,
  );
}

const icon = (name: IconName, color: string) =>
  save(
    `icon-${name}`,
    emblem(name, color, 56).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace(' x="0" y="0"', ""),
  );

await mkdir(OUT, { recursive: true });
await Promise.all([
  button("installer", {
    ...{ icon: "logo", title: "Download for Windows", detail: `Hexed ${version}, installer` },
    ...{ fill: "#d3122b", ink: "#ffffff" },
  }),
  button("portable", {
    ...{ icon: "window", title: "Portable", detail: "One file, no setup", fill: "#26232f", ink: "#ff8a3d" },
  }),
  button("whats-new", {
    ...{ icon: "items", title: "What's new", detail: `Changes in ${version}`, fill: "#26232f", ink: "#b66dff" },
  }),
  badge("version", "version", version, "#c8102e"),
  badge("windows", "Windows", "10 and 11", "#0067b8"),
  badge("license", "license", "GPL-3.0", "#3a7d1d"),
  badge("electron", "Electron", major("electron"), "#2b6777"),
  badge("react", "React", major("react"), "#0b7285"),
  badge("typescript", "TypeScript", major("typescript"), "#3178c6"),
  badge("data", "data", "deadlock-api", "#8a4fd0"),
  icon("match", "#ff4b2e"),
  icon("planner", "#17a9d0"),
  icon("lobby", "#ff8a3d"),
  icon("heroes", "#e5a50a"),
  icon("items", "#a45cf0"),
  icon("person", "#4fb51f"),
]);
console.log(`README art for ${version}`);
