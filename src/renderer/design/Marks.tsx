import type { ReactNode } from "react";
import type { Mark } from "../../core/rising.ts";
import { t } from "../../core/text.ts";
import type { Rise } from "../../core/types.ts";
import { percent } from "../format.ts";
import "./marks.css";

/**
 * The drawings inside the button of a build that stands out: cut paper in flat colors, like the emblems of the app.
 * Each one has four frames, and "marks.css" shows them one after the other. The colors are "--a0" (dark) to "--a6".
 */
type Point = readonly [x: number, y: number];
const WIDTH = 138;
const HEIGHT = 84;
const cut = (key: string, color: number, points: readonly Point[]) => (
  <path
    key={key}
    d={`M${points.map((at) => at.map((n) => n.toFixed(1)).join(" ")).join("L")}Z`}
    fill={`var(--a${color})`}
  />
);

/** A tongue of fire that bends: a lit side and a shaded side, in parts of its width and height. */
const LIT: readonly Point[] = [[0, 0], [-0.1, 0.2], [0, 0.42], [0.3, 0.66], [0.36, 1]]; // prettier-ignore
const SHADED: readonly Point[] = [[0.36, 1], [0.6, 0.74], [0.56, 0.6], [0.86, 0.5], [1.06, 0.24], [1, 0]]; // prettier-ignore
const SPINE: readonly Point[] = [[0.5, 0], [0.42, 0.34], [0.46, 0.58]]; // prettier-ignore
type Tongue = readonly [x: number, width: number, height: number, flipped: boolean];
const BACK: readonly Tongue[] = [[18, 40, 46, false], [44, 46, 76, true], [82, 46, 84, false], [116, 34, 60, true]]; // prettier-ignore
const FRONT: readonly Tongue[] = [[6, 28, 20, true], [28, 34, 42, false], [58, 36, 56, false], [88, 34, 40, true], [112, 34, 48, false]]; // prettier-ignore
const CORE: readonly Tongue[] = [[34, 20, 18, true], [62, 24, 30, true], [92, 20, 17, false], [116, 22, 26, true]]; // prettier-ignore
const EMBERS = [[[34, 26, 3], [74, 8, 2]], [[36, 18, 2.5], [112, 16, 3]], [[39, 11, 2], [115, 8, 2]], [[30, 34, 3], [76, 14, 3]]] as const; // prettier-ignore
const FRAMES = [0, 1, 2, 3] as const;
const SWAY = [0, 1, 0, -1] as const;
const GROW = [0.94, 1.08, 1, 0.84] as const;

const flames = (row: readonly Tongue[], frame: number, step: number, light: number) =>
  row.map(([x, width, height, flipped], index) => {
    const beat = ((frame + index * step) % 4) as 0 | 1 | 2 | 3;
    const turned = beat === 3 ? !flipped : flipped;
    const at = ([a, b]: Point): Point => [
      x + SWAY[beat] + (turned ? 1 - a : a) * width,
      HEIGHT - b * height * GROW[beat],
    ];
    const key = `${light} ${x}`;
    return [
      cut(`${key} lit`, turned ? light - 1 : light, [...LIT, ...SPINE.toReversed()].map(at)),
      cut(`${key} shaded`, turned ? light : light - 1, [...SHADED, ...SPINE].map(at)),
    ];
  });
const fire = FRAMES.map((frame) => [
  flames(BACK, frame, 1, 2),
  flames(FRONT, frame, 3, 4),
  flames(CORE, frame, 2, 6),
  EMBERS[frame].map(([x, y, r]) => cut(`ember ${x}`, 4, [[x, y - r * 1.4], [x + r, y], [x, y + r * 1.4], [x - r, y]])), // prettier-ignore
]);

/** A bolt that falls from the upper edge: where it starts, where it ends, its width and its height. */
const bolt = (x: number, end: number, w: number, h: number, dark = 2, light = 4) => {
  const m = x + (end - x) * 0.45;
  const middle: Point[] = [[m - w * 0.02, h * 0.52], [end, h]]; // prettier-ignore
  return [
    cut(`${x} dark`, dark, [[x, 0], [m - w * 0.75, h * 0.56], ...middle, [m - w * 0.1, h * 0.42], [x + w * 0.5, 0]]), // prettier-ignore
    cut(`${x} light`, light, [[x + w * 0.5, 0], [m - w * 0.1, h * 0.42], ...middle, [m + w * 0.95, h * 0.38], [m + w * 0.3, h * 0.4], [x + w * 1.05, 0]]), // prettier-ignore
  ];
};
const storm = [
  [bolt(30, 22, 14, 52, 0, 1), bolt(122, 108, 16, 60, 0, 1), bolt(84, 62, 26, 80)],
  [bolt(34, 20, 14, 60, 0, 1), bolt(124, 112, 16, 46, 0, 1), bolt(82, 66, 26, 84)],
  [bolt(52, 40, 14, 44, 0, 1), bolt(120, 104, 16, 66, 0, 1), bolt(90, 66, 26, 76)],
  [bolt(30, 24, 14, 40, 0, 1), bolt(118, 110, 16, 58, 0, 1), bolt(84, 58, 26, 84)],
];

/** Rays behind the place of a build. They turn a quarter of the way to the next ray in each frame. */
const rays = FRAMES.map((frame) =>
  Array.from({ length: 9 }, (_, index) => {
    const edge = (degrees: number): Point => {
      const angle = Math.PI + ((index * 20 + frame * 5 + degrees) * Math.PI) / 180;
      return [92 + Math.cos(angle) * 190, 92 + Math.sin(angle) * 190];
    };
    const [from, middle, to] = [edge(0), edge(5), edge(10)];
    return [cut(`${index} lit`, 2, [[92, 92], from, middle]), cut(`${index} shaded`, 1, [[92, 92], middle, to])];
  }),
);

const DRAWINGS: Record<"new" | "fire" | "meta", readonly ReactNode[]> = { new: storm, fire, meta: rays };
export function Drawing({ of }: { of: keyof typeof DRAWINGS }) {
  return (
    <svg className="drawing" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMaxYMax slice" aria-hidden>
      {DRAWINGS[of].map((frame, index) => (
        <g key={index}>{frame}</g>
      ))}
    </svg>
  );
}

/** How much more it is played than before. */
export const share = ({ now, before, days, byItems }: Rise): string => {
  const values = { now: percent(now), before: percent(before), days };
  return byItems
    ? t("Items of this style: {now} of matches in {days} days, {before} a month earlier", values)
    : t("{now} of matches in {days} days, {before} before", values);
};

/** Names of the marks. The button of a build has the place in the meta next to the name. */
export const NAMES = { new: () => t("New build"), fire: () => t("Trending"), meta: () => t("Top win rate") };

/** Why a build stands out. */
export const why = (mark: Mark): string =>
  mark.kind === "meta" ? t("Number {place} in win rate among the builds of all heroes", mark) : share(mark.rise);

/** What a build stands out for. "of" is the build. */
export function Tag({ mark, of }: { mark: Mark; of: string }) {
  const name = mark.kind === "meta" ? t("#{place} win rate", mark) : NAMES[mark.kind]();
  const hint = `${of}. ${why(mark)}`;
  return (
    <em role="note" className={`mark-tag mark-${mark.kind}`} title={hint} aria-label={`${name}. ${hint}`}>
      {mark.kind === "fire" && <Flame size={26} />}
      {name}
    </em>
  );
}

/** The same fire as a sign next to a text. */
const FLAME: readonly (readonly [color: number, path: string])[] = [
  [2, "M27 1L31 10L30 16L34 20L40 13L43 25L42 35L36 43L24 47L12 43L6 34L6 24L10 12L14 20L17 22L20 14Z"],
  [3, "M10 12L6 24L6 34L13 30L14 20ZM27 1L25 18L31 28L34 20L30 16L31 10ZM40 13L34 20L33 29L42 35L38 24Z"],
  [4, "M27 1L20 14L17 22L18 30L25 18ZM14 20L17 22L18 30L15 37L13 30ZM25 18L24 34L33 37L31 28ZM15 37L24 45L24 34Z"],
  [1, "M42 35L36 43L24 47L33 37L33 29Z"],
  [5, "M25 18L18 29L15 37L24 34Z"],
  [3, "M24 34L24 45L33 37Z"],
  [6, "M24 28L28 36L24 43L20 36Z"],
];
export const Flame = ({ size }: { size: number }) => (
  <svg className="mark-fire" width={size} height={size} viewBox="0 0 48 48" aria-hidden>
    {FLAME.map(([color, path]) => (
      <path key={path} d={path} fill={`var(--a${color})`} />
    ))}
  </svg>
);
