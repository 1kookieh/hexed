/** Changes to cached_hero_builds.kv3: only builds with the Hexed marker, of the local account. */
import { MAX_LOCAL_ID } from "./config.ts";
import { decodeHeroBuild, encodeHeroBuild, type HeroBuild, unwrapBuild, wrapBuild } from "./heroBuild.ts";
import { type Kv3Document, type Kv3Value, TAG } from "./kv3.ts";
import { CODE_ID, EMPTY_MATCH, markerOf, NAME_SUFFIX, readMarker } from "./present.ts";

const UNPUBLISHED = "Unpublished";
const LAST_USED = "LastUsedBuilds";
const SECTIONS = [LAST_USED, "Favorites", UNPUBLISHED, "SavedLastUsed"] as const;

export interface CachePlan {
  document: Kv3Document;
  created: number;
  updated: number;
  removed: number;
  /** Local ID of the installed bases, by hero and style. */
  ids: Map<string, number>;
  /** Some hero points to another build now. */
  selection: boolean;
}

/** Heroes that start on their base while they have no build selected: hero ID -> class name, the key of the game. */
export type Selection = ReadonlyMap<number, string>;

/** Valve's built-in default build IDs per hero class name, from cfg/valve_builds.kv3 inside pak01_dir.vpk. */
export type DefaultBuilds = ReadonlyMap<string, ReadonlySet<number>>;

/** Reads Valve's default build IDs per hero from cfg/valve_builds.kv3. */
export function parseDefaultBuilds(text: string): Map<string, Set<number>> {
  const builds = new Map<string, Set<number>>();
  const heroes = [...text.matchAll(/^\s*(hero_\w+)\s*=\s*\[/gm)];
  for (let index = 0; index < heroes.length; index++) {
    const hero = heroes[index]?.[1];
    const start = heroes[index]?.index;
    if (!hero || start === undefined) continue;
    const end = heroes[index + 1]?.index ?? text.length;
    const ids = new Set<number>();
    for (const [, id] of text.slice(start, end).matchAll(/"[^"]+"\s*,\s*(\d+)\s*,\s*#\[/g)) ids.add(Number(id));
    if (ids.size > 0) builds.set(hero, ids);
  }
  return builds;
}

function section(document: Kv3Document, name: string): Kv3Value {
  const members = document.root.tag === TAG.object ? (document.root.value as [string, Kv3Value][]) : [];
  const found = members.find(([key]) => key === name)?.[1];
  if (!found) throw new Error(`The build cache has no ${name} section`);
  return found;
}

function readBuild(value: Kv3Value): HeroBuild | null {
  if (!Buffer.isBuffer(value.value)) return null;
  try {
    return decodeHeroBuild(unwrapBuild(value.value));
  } catch {
    return null; // Not understood: it belongs to someone else and stays as it is.
  }
}

/**
 * Build made by Hexed for this account, also when the mod pasted it. A copy made in the game (another "originId"), a
 * renamed build and a published one belong to the user, even with the marker still in the description.
 */
function ownBuild(value: Kv3Value, accountId: number): HeroBuild | null {
  const build = readBuild(value);
  if (!build || build.authorId !== accountId || build.publishedAt) return null;
  if (build.originId && build.originId !== CODE_ID) return null;
  return build.name.endsWith(NAME_SUFFIX) && markerOf(build) ? build : null;
}

const unpublished = (document: Kv3Document): Kv3Value[] => section(document, UNPUBLISHED).value as Kv3Value[];

/** Bases that the mod may have pasted since the last installation: hero and style, "13:gun". */
export type Pasted = ReadonlySet<string>;
export const pastedKey = (heroId: number, style: string): string => `${heroId}:${style}`;

/**
 * The builds of Hexed in the file. A base that came from a code can also be a copy that the player pasted and changed.
 * It is ours only when the mod had it to paste. The mod writes over the installed base, so that one is not there
 * anymore, and has the lowest ID of its style.
 */
function ownBuilds(document: Kv3Document, accountId: number, pasted: Pasted): Map<Kv3Value, HeroBuild> {
  const own = new Map(
    unpublished(document).flatMap((entry): [Kv3Value, HeroBuild][] => {
      const build = ownBuild(entry, accountId);
      return build ? [[entry, build]] : [];
    }),
  );
  const styleKeyOf = (build: HeroBuild): string =>
    pastedKey(build.heroId, markerOf(build)?.style.replace(/:.*/, "") ?? "");
  const first = new Map<string, HeroBuild>();
  for (const build of own.values()) {
    if (markerOf(build)?.kind !== "base") continue;
    const key = styleKeyOf(build);
    const other = first.get(key);
    const rank = (one: HeroBuild): number => (one.originId === CODE_ID ? 2 ** 40 : 0) + (one.id ?? 0);
    if (!other || rank(build) < rank(other)) first.set(key, build);
  }
  for (const [entry, build] of own) {
    if (markerOf(build)?.kind !== "base" || build.originId !== CODE_ID) continue;
    const key = styleKeyOf(build);
    if (first.get(key) !== build || !pasted.has(key)) own.delete(entry);
  }
  return own;
}

/** IDs in use anywhere in the file, including selections of builds that no longer exist. */
function usedIds(document: Kv3Document): Set<number> {
  const used = new Set<number>();
  for (const name of SECTIONS) {
    const { value } = section(document, name);
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      const node = Array.isArray(entry) ? entry[1] : entry;
      if (typeof node.value === "number" || typeof node.value === "bigint") used.add(Number(node.value));
      if (!Buffer.isBuffer(node.value)) continue;
      const build = readBuild(node);
      // Its ID could be taken without anyone noticing, so a build that cannot be read stops the write.
      if (!build) throw new Error(`The build cache has a build in ${name} that Hexed cannot read`);
      if (build.id !== undefined) used.add(build.id);
    }
  }
  return used;
}

const sameContent = (a: HeroBuild, b: HeroBuild): boolean =>
  encodeHeroBuild({ ...a, updatedAt: 0 }).equals(encodeHeroBuild({ ...b, updatedAt: 0 }));

/** The game writes an empty list as a plain array and a short one with a single type. */
function listOf(blobs: Kv3Value[]): Kv3Value {
  if (blobs.length === 0) return { tag: TAG.array, value: [] };
  const uniform = blobs.every(({ flag, extension }) => flag === undefined && extension === undefined);
  if (!uniform) return { tag: TAG.array, value: blobs };
  return { tag: blobs.length > 255 ? TAG.typedArray : TAG.shortArray, value: blobs, element: { tag: TAG.blob } };
}

function replaceSections(document: Kv3Document, changes: ReadonlyMap<string, Kv3Value>): Kv3Document {
  const members = document.root.value as [string, Kv3Value][];
  const value = members.map(([key, old]): [string, Kv3Value] => [key, changes.get(key) ?? old]);
  return { ...document, root: { ...document.root, value } };
}

/** Points the selection of the given heroes to new IDs. Zero means "nothing selected". */
function select(document: Kv3Document, ids: ReadonlyMap<string, number>): Kv3Value {
  const old = section(document, LAST_USED);
  const members = old.value as [string, Kv3Value][];
  const value = members.map(([key, node]): [string, Kv3Value] => {
    const id = ids.get(key);
    if (id === undefined || Number(node.value) === id) return [key, node];
    return [key, id === 0 ? { tag: 15, value: 0n } : { tag: 11, value: id }];
  });
  for (const [key, id] of ids) {
    if (id !== 0 && !members.some(([name]) => name === key)) value.push([key, { tag: 11, value: id }]);
  }
  return { ...old, value };
}

/** What a build of Hexed is: "base:13:gun" or "match:13:gun". */
function keyOf(build: HeroBuild): string {
  const marker = markerOf(build);
  return `${marker?.kind}:${build.heroId}:${marker?.style}`;
}
/** The place of a build in "My Builds". A hero has one base per style, and one match build whatever its style. */
const slotOf = (build: HeroBuild): string =>
  markerOf(build)?.kind === "match" ? `match:${build.heroId}` : keyOf(build);

/**
 * Installs or updates the given builds. A hero that is not given stays as it is, and one that is given loses the
 * builds of a style that it no longer has. A match build is only created: after that, nothing but a match changes it,
 * unless it is of another style or in another language ("renew", or another name). The first base given for a hero is
 * the main one.
 */
export function planInstall(
  document: Kv3Document,
  accountId: number,
  builds: readonly HeroBuild[],
  now: number,
  keepSelected: Selection = new Map(),
  incomplete: ReadonlySet<number> = new Set(),
  renew = false,
  pasted: Pasted = new Set(),
  defaultBuilds: DefaultBuilds = new Map(),
): CachePlan {
  const wanted = new Map(builds.map((build) => [slotOf(build), build]));
  /** Main base of each hero. */
  const main = new Map<number, string>();
  for (const [key, { heroId }] of wanted) if (key.startsWith("base:") && !main.has(heroId)) main.set(heroId, key);
  /** The name of a pasted base has its style, and not which one of two bases of that style it is. */
  const placeOf = (build: HeroBuild): string => {
    const slot = slotOf(build);
    if (build.originId !== CODE_ID || !slot.startsWith("base:") || wanted.has(slot)) return slot;
    const alike = [...wanted.keys()].filter((key) => key.startsWith(`${slot}:`));
    const same = alike.find((key) => wanted.get(key)?.name === build.name);
    return same ?? (alike.length === 1 ? alike[0] : undefined) ?? slot;
  };
  const plan: CachePlan = { document, created: 0, updated: 0, removed: 0, ids: new Map(), selection: false };
  const gone = new Map<number, HeroBuild>();
  const encode = (build: HeroBuild, id: number): Kv3Value => ({
    tag: TAG.blob,
    value: wrapBuild(encodeHeroBuild({ ...build, id, authorId: accountId, updatedAt: now, version: 1 })),
  });
  const ours = ownBuilds(document, accountId, pasted);
  const installed = unpublished(document).map((entry) => ({ entry, own: ours.get(entry) ?? null }));
  // Two builds in one place can only be a leftover, or come from the versions that made a match build for each style. The
  // one of the wanted style stays, then one filled by a match, whatever date the game gave it, and then the newest.
  const newest = new Map<string, HeroBuild>();
  const age = (build: HeroBuild): number =>
    (wanted.get(placeOf(build))?.name === build.name ? 2 ** 41 : 0) +
    (markerOf(build)?.matchId === EMPTY_MATCH ? 0 : 2 ** 40) +
    (build.updatedAt ?? 0);
  for (const { own } of installed) {
    const other = own && newest.get(placeOf(own));
    if (own?.id && (!other || age(own) > age(other))) newest.set(placeOf(own), own);
  }
  // A match build signed in a way that is not known. It is not ours to change, but the hero has this match build already.
  const taken = new Set<string>();
  for (const { entry, own } of installed) {
    const build = own ? null : readBuild(entry);
    if (build?.name.endsWith(NAME_SUFFIX) && markerOf(build)?.kind === "match")
      taken.add(keyOf(build)).add(`${build.heroId}:${build.name}`);
  }
  const note = (build: HeroBuild, id: number): void => {
    if (markerOf(build)?.kind === "base") plan.ids.set(placeOf(build).slice("base:".length), id);
  };

  const list: Kv3Value[] = [];
  for (const { entry, own } of installed) {
    if (!own?.id) {
      list.push(entry);
      continue;
    }
    const slot = placeOf(own);
    const build = wanted.get(slot);
    const isLate = incomplete.has(own.heroId);
    const isOldStyle = main.has(own.heroId) && !build && !isLate;
    if (newest.get(slot) !== own || isOldStyle) {
      gone.set(own.id, own);
      plan.removed++;
      continue;
    }
    note(own, own.id);
    // The wanted style can be the one that is late. What was given in its place must not take over.
    const waits = isLate && !wanted.has(keyOf(own).replace(/^match:/, "base:"));
    const stays = markerOf(own)?.kind === "match" && !renew && (own.name === build?.name || waits);
    // The game keeps the first description of a match build when a match fills it. That text can be of an older version.
    const isOldText = readMarker(own.description)?.matchId === EMPTY_MATCH && own.description !== build?.description;
    if (build && stays && !waits && isOldText) {
      list.push(encode({ ...own, description: build.description }, own.id));
      plan.updated++;
      continue;
    }
    if (!build || stays || sameContent(own, { ...build, id: own.id, authorId: accountId, version: 1 })) {
      list.push(entry);
    } else {
      list.push(encode(build, own.id));
      plan.updated++;
    }
  }

  const used = usedIds(document);
  let next = 1;
  for (const [key, build] of wanted) {
    if (newest.has(key) || taken.has(keyOf(build)) || taken.has(`${build.heroId}:${build.name}`)) continue;
    while (used.has(next)) next++;
    if (next > MAX_LOCAL_ID) throw new Error("There is no free place for more builds in My Builds");
    used.add(next);
    note(build, next);
    list.push(encode(build, next));
    plan.created++;
  }

  const changes = new Map<string, Kv3Value>();
  if (plan.created + plan.updated + plan.removed > 0) changes.set(UNPUBLISHED, listOf(list));
  const present = new Set(list.map((entry) => readBuild(entry)?.id).filter((id): id is number => id !== undefined));
  // Deadlock caches played builds in SavedLastUsed; if an older Hexed build already left Unpublished, repair it too.
  for (const entry of section(document, "SavedLastUsed").value as Kv3Value[]) {
    const old = ownBuild(entry, accountId);
    if (old?.id && main.has(old.heroId) && !present.has(old.id) && !gone.has(old.id)) gone.set(old.id, old);
  }
  const mainId = (heroId: number): number | undefined => plan.ids.get((main.get(heroId) ?? "").slice("base:".length));
  const selected = new Map<string, number>();
  const last = new Map(
    (section(document, LAST_USED).value as [string, Kv3Value][]).map(([key, { value }]) => [key, Number(value)]),
  );
  // Never leave a hero pointing to a build that is gone.
  for (const [className, id] of last) {
    const old = gone.get(id);
    if (old) {
      const twin = newest.get(placeOf(old));
      selected.set(
        className,
        (twin && twin !== old && twin.id !== undefined && present.has(twin.id) ? twin.id : mainId(old.heroId)) ?? 0,
      );
    }
  }
  for (const [heroId, className] of keepSelected) {
    const id = mainId(heroId);
    const current = last.get(className) ?? 0;
    const isDefault = current === 0 || (defaultBuilds.get(className)?.has(current) ?? false);
    // Whatever the player chose stays, ours or not. Valve's own default build means nothing was chosen.
    if (id !== undefined && isDefault && !selected.get(className)) selected.set(className, id);
  }
  if (selected.size > 0) changes.set(LAST_USED, select(document, selected));
  plan.selection = selected.size > 0;
  return { ...plan, document: replaceSections(document, changes) };
}

/** Removes every build made by Hexed, and the selections that pointed to them. */
export function planRemoval(document: Kv3Document, accountId: number, pasted: Pasted = new Set()): CachePlan {
  const kept: Kv3Value[] = [];
  const gone = new Set<number>();
  const ours = ownBuilds(document, accountId, pasted);
  for (const entry of unpublished(document)) {
    const own = ours.get(entry);
    if (own) gone.add(own.id ?? 0);
    else kept.push(entry);
  }
  const plan: CachePlan = { document, created: 0, updated: 0, removed: gone.size, ids: new Map(), selection: false };
  if (gone.size === 0) return plan;
  const cleared = new Map(
    (section(document, LAST_USED).value as [string, Kv3Value][])
      .filter(([, { value }]) => Number(value) !== 0 && gone.has(Number(value)))
      .map(([key]) => [key, 0]),
  );
  const changes = new Map([[UNPUBLISHED, listOf(kept)]]);
  if (cleared.size > 0) changes.set(LAST_USED, select(document, cleared));
  plan.selection = cleared.size > 0;
  return { ...plan, document: replaceSections(document, changes) };
}

/** Markers of the builds made by Hexed: "base:13:gun", "match:13:gun", and "match:13:gun:77" once match 77 filled it. */
export function ownKeys(document: Kv3Document, accountId: number, pasted: Pasted = new Set()): string[] {
  return [...ownBuilds(document, accountId, pasted).values()].map((own) => {
    const { matchId = EMPTY_MATCH } = markerOf(own) ?? {};
    return matchId === EMPTY_MATCH ? keyOf(own) : `${keyOf(own)}:${matchId}`;
  });
}

/**
 * Everything that does not belong to Hexed, to compare before and after a write. "before" is the document of before the
 * write, for the one of after it: what was not ours there does not become ours because another build left.
 */
export function foreignContent(
  document: Kv3Document,
  accountId: number,
  ignoreSelection: boolean,
  pasted: Pasted = new Set(),
  before = document,
): Kv3Value[] {
  const theirs = new Set(unpublished(before));
  for (const entry of ownBuilds(before, accountId, pasted).keys()) theirs.delete(entry);
  const ours = ownBuilds(document, accountId, pasted);
  const others = unpublished(document).filter((entry) => theirs.has(entry) || !ours.has(entry));
  const names = SECTIONS.filter((name) => name !== UNPUBLISHED && !(ignoreSelection && name === LAST_USED));
  return [...others, ...names.map((name) => section(document, name))];
}
