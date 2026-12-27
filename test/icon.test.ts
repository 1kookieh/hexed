import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const PNG = "89504e47";

it("keeps the small sizes of the icon as bitmaps, or Brave shows no icon for the installer in its downloads", () => {
  const icon = readFileSync("resources/icon.ico");
  const images = Array.from({ length: icon.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + 16 * i;
    const start = icon.readUInt32LE(entry + 12);
    return { size: icon[entry] || 256, isPng: icon.toString("hex", start, start + 4) === PNG };
  });
  expect(images.map(({ size }) => size)).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  expect(images.filter(({ isPng }) => isPng).map(({ size }) => size)).toEqual([256]);
});
