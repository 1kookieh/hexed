import type { CSSProperties } from "react";
import type { Grade } from "../../core/tiers.ts";
import { t } from "../../core/text.ts";

/** Icons and the name. All come from the mask of the logo: cut in facets, lit from the left, with an eye that glows. */

/** How much light a facet takes, and its shape. An eye is always lit. */
type Facets = readonly (readonly [light: number | "eye", path: string])[];

/** The mask of the app icon, on its grid of 512. */
const MASK_EDGE =
  "M256 100L310 130C365 133 414 80 442 24C470 122 452 198 397 246L376 344L320 435L256 488L192 435L136 344L115 246C60 198 42 122 70 24C98 80 147 133 202 130Z";
const MASK: Facets = [
  [
    1,
    "M70 24L20 60L20 220L115 250L158 214L108 160L86 90ZM238 180L256 256L256 372L228 360L222 292ZM115 246L144 252L163 318L192 435L136 344Z",
  ],
  [0.74, "M70 24L86 90L108 160L158 214L202 130L190 90L100 50ZM228 360L256 372L256 488L192 435Z"],
  [0.62, "M158 214L202 130L256 100L256 138L238 180L222 292L144 252L115 246ZM163 318L228 360L192 435Z"],
  [0.52, "M442 24L492 60L492 220L397 250L354 214L404 160L426 90ZM397 246L368 252L349 318L320 435L376 344Z"],
  [0.4, "M284 360L256 372L256 488L320 435Z"],
  [0.34, "M442 24L426 90L404 160L354 214L310 130L322 90L412 50ZM274 180L256 256L256 372L284 360L290 292Z"],
  [0.3, "M349 318L284 360L320 435Z"],
  [0.28, "M354 214L310 130L256 100L256 138L274 180L290 292L368 252L397 246Z"],
  ["eye", "M256 138L238 180L256 256L274 180ZM144 252L163 318L228 360L222 292ZM368 252L290 292L284 360L349 318Z"],
];
/** HEXED. The horns are on the first and the last letter, and the bars of the two E are the eyes. */
const NAME: Facets = [
  [
    1,
    "M0 -20L14 2L26 8L26 92L13 100L0 88ZM87 0L111 0L111 100L87 100ZM168 0L195 0L209 31L209 50L197 50ZM268 0L292 0L292 100L268 100ZM349 0L373 0L373 100L349 100Z",
  ],
  [
    0.74,
    "M48 0L74 0L74 88L61 100L48 92ZM111 0L153 0L144 22L111 22ZM168 100L195 100L209 69L209 50L197 50ZM250 0L223 0L209 31L209 50L221 50ZM292 0L334 0L325 22L292 22ZM373 0L399 2L425 -20L425 30L400 36L392 24L373 24Z",
  ],
  [
    0.52,
    "M26 38L37 46L48 38L48 60L37 68L26 60ZM111 78L144 78L153 100L111 100ZM250 100L223 100L209 69L209 50L221 50ZM292 78L325 78L334 100L292 100ZM425 30L425 66L400 64L400 36Z",
  ],
  [0.34, "M425 66L395 100L373 100L373 76L391 76L400 64Z"],
  ["eye", "M117 34L149 46L142 64L117 56ZM330 34L298 46L298 68L323 56Z"],
];
const EMBLEMS = {
  // Two swords.
  match: [
    [
      1,
      "M31.8 31.8L28.2 35.3L20.9 35.6L21.8 39.6L29.3 42L35.7 35.7ZM44.5 3.5L35.8 5.4L12.8 28.4L16.2 31.8ZM16.2 31.8L12.7 28.2L12.4 20.9L8.4 21.8L6 29.3L12.3 35.7Z",
    ],
    [
      0.74,
      "M3.5 3.5L5.4 12.2L15.8 22.6L19.2 19.2ZM25.4 32.2L28.8 28.8L31.8 31.8L28.4 35.2ZM35.7 35.7L33.8 37.5L37.7 41.4L38.7 44.6L44.5 44.5ZM12.3 35.7L10.5 33.8L6.6 37.7L3.4 38.7L3.5 44.5Z",
    ],
    [
      0.52,
      "M31.8 31.8L35.3 28.2L35.6 20.9L39.6 21.8L42 29.3L35.7 35.7ZM44.5 3.5L42.6 12.2L19.6 35.2L16.2 31.8ZM16.2 31.8L19.8 35.3L27.1 35.6L26.2 39.6L18.7 42L12.3 35.7Z",
    ],
    [
      0.34,
      "M3.5 3.5L12.2 5.4L22.6 15.8L19.2 19.2ZM32.2 25.4L28.8 28.8L31.8 31.8L35.2 28.4ZM35.7 35.7L37.5 33.8L41.4 37.7L44.6 38.7L44.5 44.5ZM12.3 35.7L14.2 37.5L10.3 41.4L9.3 44.6L3.5 44.5Z",
    ],
    ["eye", "M24 18.8L27.2 24L24 29.2L20.8 24Z"],
  ],
  // A crystal ball: the match before it happens.
  planner: [
    [
      1,
      "M13 30L8.5 19L15.4 19L17.9 25.1ZM8.5 19L13 8L17.9 12.9L15.4 19ZM13 8L24 3.5L24 10.4L17.9 12.9ZM24 39L17 38L7 28.5L7 37L13 46L24 46Z",
    ],
    [0.74, "M24 34.5L13 30L17.9 25.1L24 27.6ZM24 27.6L17.9 25.1L15.4 19L17.9 12.9L24 10.4Z"],
    [
      0.52,
      "M24 3.5L35 8L30.1 12.9L24 10.4ZM35 30L24 34.5L24 27.6L30.1 25.1ZM24 10.4L30.1 12.9L32.6 19L30.1 25.1L24 27.6ZM24 39L31 38L41 28.5L41 37L35 46L24 46Z",
    ],
    [0.34, "M35 8L39.5 19L32.6 19L30.1 12.9ZM39.5 19L35 30L30.1 25.1L32.6 19Z"],
    ["eye", "M24 10.8L25.6 17.4L32.2 19L25.6 20.6L24 27.2L22.4 20.6L15.8 19L22.4 17.4Z"],
  ],
  heroes: [
    [1, "M24 7.5L16.5 3L14 15.5L24 15.5ZM13.5 30L4 35.5L2.5 46L22 46L15.5 36.5Z"],
    [0.74, "M24 15.5L14 15.5L1.5 13.5L12 24.5L24 24.5Z"],
    [0.52, "M24 7.5L31.5 3L34 15.5L24 15.5ZM15.5 26.5L24 26.5L24 42L17 34.5ZM34.5 30L44 35.5L45.5 46L26 46L32.5 36.5Z"],
    [0.34, "M24 15.5L34 15.5L46.5 13.5L36 24.5L24 24.5ZM32.5 26.5L24 26.5L24 42L31 34.5Z"],
    ["eye", "M17.4 27.4L22.8 30L22.2 33.4L18.6 31.4ZM30.6 27.4L25.2 30L25.8 33.4L29.4 31.4Z"],
  ],
  items: [
    [1, "M24 5L31 17L17 17ZM3 17L17 17L24 45Z"],
    [0.74, "M13 5L24 5L17 17L3 17ZM17 17L24 17L24 45Z"],
    [0.52, "M24 5L35 5L45 17L31 17ZM24 17L31 17L24 45Z"],
    [0.34, "M31 17L45 17L24 45Z"],
    ["eye", "M24 8.5L28.6 17L24 33L19.4 17Z"],
  ],
  // A screen with a list in its corner: what the mod shows over the game.
  overlay: [
    [1, "M3 7L24 7L24 21L3 21Z"],
    [0.74, "M24 7L45 7L45 21L24 21ZM17 38L31 38L35 43L13 43Z"],
    [0.52, "M3 21L24 21L24 35L3 35Z"],
    [0.34, "M24 21L45 21L45 35L24 35Z"],
    ["eye", "M29 12L41 12L39 16L27 16ZM26 19L38 19L36 23L24 23Z"],
  ],
  settings: [
    [
      1,
      "M10.3 29.7L9.1 27.8L2.7 27.2L2.7 20.8L9.1 20.2L10.3 18.3L15.3 20.4L15.3 27.6ZM10.3 18.3L10.8 16.1L6.7 11.2L11.2 6.7L16.1 10.8L18.3 10.3L20.4 15.3L15.3 20.4Z",
    ],
    [
      0.74,
      "M18.3 10.3L20.2 9.1L20.8 2.7L27.2 2.7L27.8 9.1L29.7 10.3L27.6 15.3L20.4 15.3ZM18.3 37.7L16.1 37.2L11.2 41.3L6.7 36.8L10.8 31.9L10.3 29.7L15.3 27.6L20.4 32.7Z",
    ],
    [
      0.52,
      "M29.7 10.3L31.9 10.8L36.8 6.7L41.3 11.2L37.2 16.1L37.7 18.3L32.7 20.4L27.6 15.3ZM29.7 37.7L27.8 38.9L27.2 45.3L20.8 45.3L20.2 38.9L18.3 37.7L20.4 32.7L27.6 32.7Z",
    ],
    [
      0.34,
      "M37.7 18.3L38.9 20.2L45.3 20.8L45.3 27.2L38.9 27.8L37.7 29.7L32.7 27.6L32.7 20.4ZM37.7 29.7L37.2 31.9L41.3 36.8L36.8 41.3L31.9 37.2L29.7 37.7L27.6 32.7L32.7 27.6Z",
    ],
    ["eye", "M24 16.6L28 24L24 31.4L20 24Z"],
  ],
  // Two players side by side.
  lobby: [
    [1, "M17 13L9.8 16.6L9 23.8L17 21.4ZM17 37.4L9.8 34.2L3 37.8L1 47.8L17 47.8Z"],
    [0.74, "M17 21.4L9 23.8L11.8 30.6L17 33.8Z"],
    [
      0.52,
      "M17 13L24.2 16.6L25 23.8L17 21.4ZM17 37.4L24.2 34.2L31 37.8L33 47.8L17 47.8ZM34.5 1L28 4.2L27.3 10.7L34.5 8.6ZM34.5 8.6L41.7 10.7L39.2 16.8L34.5 19.7ZM34.5 23L41 20L47 23.3L48 33L36 33L33.5 27Z",
    ],
    [
      0.34,
      "M17 21.4L25 23.8L22.2 30.6L17 33.8ZM34.5 1L41 4.2L41.7 10.7L34.5 8.6ZM34.5 8.6L27.3 10.7L29.8 16.8L34.5 19.7Z",
    ],
    ["eye", "M10.9 24.3L15.7 25.9L15.2 28.3L12.2 27.2ZM23.1 24.3L18.3 25.9L18.8 28.3L21.8 27.2Z"],
  ],
  person: [
    [1, "M24 2.5L15 7L14 16L24 13ZM24 33L15 29L6.5 33.5L4 46L24 46Z"],
    [0.74, "M24 13L14 16L17.5 24.5L24 28.5Z"],
    [0.52, "M24 2.5L33 7L34 16L24 13ZM24 33L33 29L41.5 33.5L44 46L24 46Z"],
    [0.34, "M24 13L34 16L30.5 24.5L24 28.5Z"],
    ["eye", "M16.4 16.6L22.4 18.6L21.8 21.6L18 20.2ZM31.6 16.6L25.6 18.6L26.2 21.6L30 20.2Z"],
  ],
  // A book of spells.
  builds: [
    [1, "M23 12L12 6.5L2 8L2 30L23 34Z"],
    [0.74, "M2 30L23 34L23 43.5L12 38L2 39.5Z"],
    [0.52, "M25 12L36 6.5L46 8L46 30L25 34Z"],
    [0.34, "M46 30L25 34L25 43.5L36 38L46 39.5Z"],
    ["eye", "M24 13L29.4 23.5L24 34L18.6 23.5Z"],
  ],
  look: [
    [1, "M1.5 24L13 12.5L24 9L24 14.5L16 24Z"],
    [0.74, "M1.5 24L13 35.5L24 39L24 33.5L16 24Z"],
    [0.52, "M46.5 24L35 12.5L24 9L24 14.5L32 24Z"],
    [0.34, "M46.5 24L35 35.5L24 39L24 33.5L32 24Z"],
    ["eye", "M24 16L28.6 24L24 32L19.4 24Z"],
  ],
  shield: [
    [1, "M24 8L13 8.5L6 2.5L5.5 21L24 21Z"],
    [0.74, "M5.5 21L24 21L24 46L11 36Z"],
    [0.52, "M24 8L35 8.5L42 2.5L42.5 21L24 21Z"],
    [0.34, "M42.5 21L24 21L24 46L37 36Z"],
    ["eye", "M24 12.5L28.6 21.5L24 30.5L19.4 21.5Z"],
  ],
  folder: [
    [1, "M1.5 22L24 22L24 41L6.5 41Z"],
    [0.74, "M24 22L46.5 22L41.5 41L24 41Z"],
    [0.52, "M4 8L18 8L22.5 13.5L41 13.5L41 19.5L4 19.5Z"],
  ],
  play: [
    [1, "M10 4L43 24L20 24Z"],
    [0.74, "M10 4L20 24L10 44Z"],
    [0.52, "M10 44L43 24L20 24Z"],
  ],
  copy: [
    [1, "M16 16L38 16L16 43Z"],
    [0.74, "M38 16L43 21L43 43L16 43Z"],
    [0.34, "M5 5L27 5L32 10L32 13.5L13.5 13.5L13.5 32L5 32Z"],
  ],
  cards: [
    [1, "M5 5L22 5L5 22Z"],
    [0.74, "M22 5L22 22L5 22ZM26 5L43 5L26 22ZM5 26L22 26L5 43Z"],
    [0.52, "M43 5L43 22L26 22ZM22 26L22 43L5 43ZM26 26L43 26L26 43Z"],
    [0.34, "M43 26L43 43L26 43Z"],
  ],
  search: [
    [
      1,
      "M20 35.5L9 31L13.2 26.8L20 29.6ZM9 31L4.5 20L10.4 20L13.2 26.8ZM4.5 20L9 9L13.2 13.2L10.4 20ZM9 9L20 4.5L20 10.4L13.2 13.2ZM30 34.5L32.2 32.2L43.5 43.5L40 45Z",
    ],
    [0.74, "M20 4.5L31 9L26.8 13.2L20 10.4ZM31 31L20 35.5L20 29.6L26.8 26.8Z"],
    [0.52, "M31 9L35.5 20L29.6 20L26.8 13.2ZM35.5 20L31 31L26.8 26.8L29.6 20ZM34.5 30L32.2 32.2L43.5 43.5L45 40Z"],
    ["eye", "M13.5 19L19 13.5L17.5 17.5Z"],
  ],
  bug: [
    [
      1,
      "M24 6L17 10L14.5 17L24 17ZM12.5 22L4 16L1.5 19L11 27ZM10.5 29.5L1 30.5L1 34.5L11 33.5ZM12 37L5 43.5L8.5 46L15 41ZM18 8.5L12 1.5L9 3.5L15.5 11.5Z",
    ],
    [0.74, "M24 19.5L13.5 19.5L12 30L16.5 40.5L24 45.5Z"],
    [
      0.52,
      "M24 6L31 10L33.5 17L24 17ZM35.5 22L44 16L46.5 19L37 27ZM37.5 29.5L47 30.5L47 34.5L37 33.5ZM36 37L43 43.5L39.5 46L33 41ZM30 8.5L36 1.5L39 3.5L32.5 11.5Z",
    ],
    [0.34, "M24 19.5L34.5 19.5L36 30L31.5 40.5L24 45.5Z"],
    ["eye", "M24 22L28.6 31L24 40L19.4 31Z"],
  ],
  // A sheet with news.
  notes: [
    [1, "M24 3L8 3L8 24L24 24Z"],
    [0.74, "M8 24L24 24L24 45L16 41L8 45Z"],
    [0.52, "M24 3L31 3L31 12L40 12L40 24L24 24Z"],
    [0.34, "M40 24L24 24L24 45L32 41L40 45ZM33 3L40 10L33 10Z"],
    ["eye", "M24 13L29 23.5L24 34L19 23.5Z"],
  ],
  // The mask speaks.
  talk: [
    [1, "M24 4L9 4L2 11L2 20L24 20Z"],
    [0.74, "M2 20L24 20L24 35L19 35L9 45L9 35L2 28Z"],
    [0.52, "M24 4L39 4L46 11L46 20L24 20Z"],
    [0.34, "M46 20L24 20L24 35L39 35L46 28Z"],
    ["eye", "M10.5 13.5L21 18.5L20 25L12.5 21.5ZM37.5 13.5L27 18.5L28 25L35.5 21.5Z"],
  ],
  // The window: a blade, a cut frame, two frames, and four blades that meet.
  minimize: [
    [1, "M3 19L24 19L24 29L12 29Z"],
    [0.62, "M24 19L45 19L36 29L24 29Z"],
  ],
  maximize: [
    [1, "M5 5L43 5L34 14L14 14L14 34L5 43Z"],
    [0.62, "M43 5L43 43L5 43L14 34L34 34L34 14Z"],
  ],
  restore: [
    [1, "M3 14L34 14L27 21L10 21L10 38L3 45Z"],
    [0.62, "M34 14L34 45L3 45L10 38L27 38L27 21Z"],
    [0.5, "M14 3L45 3L45 34L39 34L39 9L14 9Z"],
  ],
  shut: [
    [1, "M2 2L28 20L20 28Z"],
    [0.78, "M46 2L28 28L20 20ZM2 46L20 20L28 28Z"],
    [0.56, "M46 46L20 28L28 20Z"],
  ],
  // A window with its bar.
  window: [
    [1, "M4 6L44 6L36 15L4 15Z"],
    [0.74, "M4 18L36 18L4 42Z"],
    [0.52, "M44 6L44 42L4 42L36 18L36 15Z"],
  ],
  pause: [
    [1, "M10 5L20 5L10 43Z"],
    [0.62, "M20 5L20 43L10 43Z"],
    [0.9, "M28 5L38 5L28 43Z"],
    [0.52, "M38 5L38 43L28 43Z"],
  ],
  // An open door and the way out.
  quit: [
    [1, "M5 4L24 10L24 38L5 44Z"],
    [0.52, "M24 10L30 10L30 16L24 16ZM24 32L30 32L30 38L24 38Z"],
    [0.74, "M29 21L36 21L36 14L46 24L36 34L36 27L29 27Z"],
  ],
} as const satisfies Record<string, Facets>;
const SIGNS = {
  check: "M4 13l5 5L20 6",
  back: "M9 5L4 10l5 5M4 10h10a5 5 0 010 10h-3",
  down: "M5 9l7 7 7-7",
  globe: "M12 3a9 9 0 100 18 9 9 0 000-18M3.5 9.5h17M3.5 14.5h17M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18",
  up: "M5 15l7-7 7 7",
  table: "M4 6h16M4 12h16M4 18h16",
  close: "M5 5l14 14M19 5L5 19",
  refresh: "M20 11a8 8 0 00-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0014.5 3.5L20 15M20 20v-5h-5",
} as const;
/** The mark of Discord as Discord draws it, on its grid of 24. It is theirs, so it is not cut in facets. */
const DISCORD =
  "M19.73 4.87a18.2 18.2 0 0 0-4.6-1.44c-.21.4-.4.8-.58 1.21-1.69-.25-3.4-.25-5.1 0-.18-.41-.37-.82-.59-1.2-1.6.27-3.14.75-4.6 1.43A19.04 19.04 0 0 0 .96 17.7a18.43 18.43 0 0 0 5.63 2.87c.46-.62.86-1.28 1.2-1.98-.65-.25-1.29-.55-1.9-.92.17-.12.32-.24.47-.37 3.58 1.7 7.7 1.7 11.28 0l.46.37c-.6.36-1.25.67-1.9.92.35.7.75 1.35 1.2 1.98 2.03-.63 3.94-1.6 5.64-2.87.47-4.87-.78-9.09-3.3-12.83ZM8.3 15.12c-1.1 0-2-1.02-2-2.27 0-1.24.88-2.26 2-2.26s2.02 1.02 2 2.26c0 1.25-.89 2.27-2 2.27Zm7.4 0c-1.1 0-2-1.02-2-2.27 0-1.24.88-2.26 2-2.26s2.02 1.02 2 2.26c0 1.25-.88 2.27-2 2.27Z";

export type IconName = "logo" | "discord" | keyof typeof EMBLEMS | keyof typeof SIGNS;

const facets = (list: Facets) =>
  list.map(([light, path]) =>
    light === "eye" ? <path key={path} d={path} className="eye" /> : <path key={path} d={path} opacity={light} />,
  );

/** The mask in layers, one for each step of light, for the opening. */
export function Mask() {
  return MASK.map((layer, index) => (
    <svg key={layer[1]} viewBox="32 10 448 492" fill="currentColor" style={{ "--i": index } as CSSProperties}>
      <clipPath id={`mask-${index}`}>
        <path d={MASK_EDGE} />
      </clipPath>
      <g clipPath={`url(#mask-${index})`}>{facets([layer])}</g>
    </svg>
  ));
}

/** The name of the app, drawn. */
export function Wordmark({ height }: { height: number }) {
  return (
    <svg
      height={height}
      viewBox="-2 -21 429 122"
      fill="currentColor"
      className="wordmark"
      role="img"
      aria-label="Hexed"
    >
      {facets(NAME)}
    </svg>
  );
}

/** The letters of a tier list, cut like the name. */
const LETTERS: Record<Grade, Facets> = {
  S: [
    [1, "M24 0L62 0L82 20L60 32L52 22L34 22L24 30L24 36L0 44L0 22Z"],
    [0.74, "M0 44L24 36L34 42L64 44L82 60L58 68L50 62L18 62Z"],
    [0.48, "M82 60L82 78L60 100L20 100L0 80L22 68L32 78L50 78L58 72L58 68Z"],
  ],
  A: [
    [1, "M28 0L42 0L42 24L24 100L0 100Z"],
    [0.52, "M42 0L56 0L84 100L60 100L42 24Z"],
    [0.74, "M33 62L51 62L56 80L29 80Z"],
  ],
  B: [
    [1, "M0 0L22 0L22 100L0 100Z"],
    [0.74, "M22 0L58 0L76 18L76 36L62 50L54 40L54 28L48 20L22 20Z"],
    [0.62, "M22 40L54 40L62 50L54 60L22 60Z"],
    [0.44, "M62 50L82 66L82 80L62 100L22 100L22 80L52 80L58 74L58 68L54 60Z"],
  ],
  C: [
    [1, "M26 0L60 0L82 22L62 34L52 22L36 22L24 36L0 26Z"],
    [0.7, "M0 26L24 36L24 64L0 74Z"],
    [0.46, "M0 74L24 64L36 78L52 78L62 66L82 78L60 100L26 100Z"],
  ],
  D: [
    [1, "M0 0L24 0L24 100L0 100Z"],
    [0.78, "M24 0L56 0L84 26L60 36L48 22L24 22Z"],
    [0.42, "M84 26L84 74L60 64L60 36Z"],
    [0.56, "M84 74L56 100L24 100L24 78L48 78L60 64Z"],
  ],
  F: [
    [1, "M0 0L24 0L24 100L10 100L0 88Z"],
    [0.78, "M24 0L82 0L70 22L24 22Z"],
    [0.5, "M24 40L66 40L56 61L24 61Z"],
  ],
};
/** From the best to the worst. */
export const GRADES = Object.keys(LETTERS) as Grade[];
export const GradeMark = ({ grade, height = 28 }: { grade: Grade; height?: number }) => (
  <svg
    className={`grade grade-${grade}`}
    height={height}
    width={height * 0.86}
    viewBox="-1 -1 86 102"
    fill="currentColor"
    role="img"
    aria-label={t("Grade {grade}", { grade })}
  >
    {facets(LETTERS[grade])}
  </svg>
);

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  if (name === "logo")
    return (
      <svg width={size} height={size} viewBox="32 10 448 492" fill="currentColor" aria-hidden>
        <clipPath id="mask">
          <path d={MASK_EDGE} />
        </clipPath>
        <g clipPath="url(#mask)">{facets(MASK)}</g>
      </svg>
    );
  if (name === "discord")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d={DISCORD} />
      </svg>
    );
  if (name in EMBLEMS)
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="currentColor" aria-hidden>
        {facets(EMBLEMS[name as keyof typeof EMBLEMS])}
      </svg>
    );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={SIGNS[name as keyof typeof SIGNS]} />
    </svg>
  );
}
