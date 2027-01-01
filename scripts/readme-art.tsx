/**
 * Draws the buttons of the README: npm run readme-art
 * They name no version, so a release does not change them.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Icon, type IconName } from "../src/renderer/design/icons.tsx";

const OUT = "docs/images/readme";
const FONT = 'font-family="Segoe UI, system-ui, -apple-system, Helvetica, Arial, sans-serif"';

interface Look {
  icon: IconName;
  title: string;
  /** A second line makes the button large. */
  detail?: string;
  fill?: string;
  ink: string;
}

/** Close enough for Segoe UI and its stand-ins. */
const widthOf = (text: string, size: number): number => {
  const units = [...text].reduce((sum, letter) => {
    if ("ijl.,|' 1".includes(letter)) return sum + 0.36;
    if ("mwMW".includes(letter)) return sum + 0.88;
    return sum + (/[A-Z]/.test(letter) ? 0.67 : 0.57);
  }, 0);
  return Math.round(units * size);
};

/** An icon of the app inside another drawing. The page of the app is not there, so the eyes get their color here. */
const emblem = (name: IconName, color: string, size: number, x: number, y: number): string =>
  renderToStaticMarkup(<Icon name={name} size={size} />)
    .replace("<svg ", `<svg x="${x}" y="${y}" color="${color}" `)
    .replaceAll('class="eye"', 'fill="#fff"');

async function button(name: string, { icon, title, detail, fill = "#26232f", ink }: Look): Promise<void> {
  const [height, icons, start, size] = detail ? [56, 28, 58, 17] : [40, 20, 42, 14];
  const width = start + Math.max(widthOf(title, size), widthOf(detail ?? "", 12)) + (detail ? 20 : 14);
  const label = detail ? `${title}. ${detail}` : title;
  const lines = detail
    ? `<text x="${start}" y="26" font-size="${size}" font-weight="700">${title}</text>
    <text x="${start}" y="43" font-size="12" opacity=".92">${detail}</text>`
    : `<text x="${start}" y="25" font-size="${size}" font-weight="600">${title}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">
  <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="${detail ? 16 : 12}" fill="${fill}" stroke="#fff" stroke-opacity=".16"/>
  ${emblem(icon, ink, icons, detail ? 17 : 13, (height - icons) / 2)}
  <g fill="#fff" ${FONT}>
    ${lines}
  </g>
</svg>`;
  await writeFile(join(OUT, `${name}.svg`), `${svg}\n`);
}

await mkdir(OUT, { recursive: true });
await Promise.all([
  button("installer", {
    ...{ icon: "logo", title: "Download for Windows", detail: "Installer, recommended", fill: "#d3122b", ink: "#fff" },
  }),
  button("store", { icon: "shield", title: "Microsoft Store", detail: "Signed, no SmartScreen", ink: "#4fb3ff" }),
  button("portable", { icon: "window", title: "Portable", detail: "One file, no setup", ink: "#ff8a3d" }),
  button("mod-manager", {
    icon: "cards",
    title: "Deadlock Mod Manager",
    detail: "Required by the shop mod",
    ink: "#3ddc97",
  }),
  button("website", { icon: "heroes", title: "Website", ink: "#ff5a36" }),
  button("guide", { icon: "builds", title: "Player guide", ink: "#ffb52e" }),
  button("troubleshooting", { icon: "shield", title: "Troubleshooting", ink: "#4fb3ff" }),
  button("whats-new", { icon: "items", title: "What's new", ink: "#b66dff" }),
  button("bug", { icon: "search", title: "Report a bug", ink: "#ff6b6b" }),
  button("idea", { icon: "planner", title: "Suggest an idea", ink: "#3ddc97" }),
]);
