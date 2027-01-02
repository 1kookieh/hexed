/** Files of the app: settings, last bases and one file per match. A broken file never stops the app. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  BADGE_ORACLE,
  DAILY_SPREAD_MIN,
  KEEP_STYLE_MS,
  MAX_STYLES,
  PICKED_BUILDS,
  SAVE_AGAIN_MS,
} from "../core/config.ts";
import { type SetupStep, settingsSchema as chosenSchema, setupStepSchema } from "../core/contract.ts";
import { LANGUAGE_CODES, type LanguageCode } from "../core/text.ts";
import type { Delivery } from "../core/matchState.ts";
import { BUILD_SHAPE, baseBuildSchema, matchBuildSchema, withOthers } from "../core/saved.ts";
import { firstMaxedAbility } from "../core/base.ts";
import { allOf, isTwin } from "../core/style.ts";
import type { BaseBuild, BaseResult, MatchBuild } from "../core/types.ts";

/** An antivirus or a backup program holds a file for a moment, and Windows then refuses to replace it. */
const HELD = new Set(["EPERM", "EACCES", "EBUSY"]);
const HELD_WAITS_MS = [20, 60, 150, 400, 1000];
async function replace(from: string, to: string): Promise<void> {
  for (const wait of HELD_WAITS_MS) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!HELD.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  await rename(from, to);
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  try {
    // On the disk before the rename: after a power cut the file would be empty, and the settings lost.
    await writeFile(temp, JSON.stringify(value, null, 1), { flush: true });
    await replace(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null; // Missing or damaged: the caller falls back to its default.
  }
}

const READ_AGAIN_MS = 200;

/** Without the file there are no settings yet. When Windows does not let it be read, defaults would be written over it. */
async function readSettings(file: string): Promise<unknown> {
  for (let tries = 1; ; tries++) {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      if (tries === 10) throw error;
      await new Promise((done) => setTimeout(done, READ_AGAIN_MS));
    }
  }
}

// ---- settings.json

/** What the user chooses in Settings, and what the app has to remember. */
const settingsSchema = z.strictObject({
  ...chosenSchema.shape,
  /** No match builds and no installs until the player turns it off, also after a restart. */
  paused: z.boolean(),
  /** Folder "game/citadel" that the player chose. Null finds it through Steam. */
  gameDir: z.string().nullable(),
  /** Result of each step of "Set up everything". Empty until it runs for the first time. */
  setupSteps: z.array(setupStepSchema),
  /** The player left the setup screen. */
  setupClosed: z.boolean(),
  /** The user asked for the builds, and nothing was removed or restored since. Without it, nothing is written to Steam. */
  autoInstall: z.boolean(),
  /** The line in gameinfo.gi came from Hexed, so removing the mod may undo it. */
  addonsLineAdded: z.boolean(),
  /** The mod was installed and not removed, so it is kept up to date. */
  modWanted: z.boolean(),
  /** Accounts whose launch options got -condebug from Hexed. The others had it already, so it stays there. */
  condebugAdded: z.array(z.number().int().positive()),
  /** The files that versions up to 1.5.0 left were cleaned: people in the cache, and whole Steam files in the copies. */
  cleaned: z.boolean(),
  /** The last version that went in by itself, and whether the window was closed then. */
  forced: z.object({ version: z.string(), hidden: z.boolean() }).nullable(),
  /** Minutes after the hour of the daily run, by chance and for good, so that not every computer asks the API at once. */
  dailyDelay: z.number().int().min(0).max(DAILY_SPREAD_MIN).nullable(),
  /** Bases that the mod may have pasted since the last installation, hero and style: "13:gun". */
  pastedBases: z.array(z.string().max(40)),
  /** Bases that the last installation left in the file. */
  installedCount: z.number().int().nonnegative(),
  /** Language of the builds in the game. Null in versions up to 1.7, which left match builds in the old one. */
  installedLanguage: z.enum(LANGUAGE_CODES).nullable(),
  /** Language of hero and item names in the installed builds. Null when it matched installedLanguage. */
  installedNamesLanguage: z.enum(LANGUAGE_CODES).nullable(),
  /** When the installer asked for the language that is in use. A later installation asks again. */
  languageAsked: z.number().nullable(),
  /** Times in a row that every installed base disappeared. */
  cloudStrikes: z.number().int().nonnegative(),
  /** Style slot that the match build starts from, by hero. Without one, it is the main base. */
  styles: z.record(z.string(), z.string().regex(/^(?:(?:gun|spirit|melee|tank|support)(?::\d+)?|other)$/)),
  /** The player read that a hero has one match build now, and not one for each base as up to 2.2.2. */
  knowsOneBuild: z.boolean(),
  /** The last day that the usage data went out, "2026-12-31". */
  usageDay: z.string().nullable(),
  /** Encrypted by Windows for this user, in base64. */
  apiKey: z.string().nullable(),
});
export type Settings = z.infer<typeof settingsSchema>;

const defaultSettings: Settings = {
  minBadge: BADGE_ORACLE,
  accountId: null,
  gameDir: null,
  keepSelected: false,
  startWithWindows: false,
  autoCopy: true,
  notify: true,
  notifySound: true,
  showOnMatch: false,
  discord: true,
  autoUpdate: true,
  closeToTray: true,
  hardwareAcceleration: true,
  theme: "season",
  snow: true,
  startScreen: "match",
  language: "en",
  namesLanguage: null,
  textSize: 100,
  strongContrast: false,
  brokerLabels: true,
  brawlSkills: true,
  objectiveTimers: false,
  ultTimers: false,
  shopCounters: true,
  heroesTable: false,
  usage: null,
  usageDay: null,
  paused: false,
  setupSteps: [],
  setupClosed: false,
  autoInstall: false,
  addonsLineAdded: false,
  modWanted: false,
  condebugAdded: [],
  cleaned: false,
  forced: null,
  dailyDelay: null,
  pastedBases: [],
  installedCount: 0,
  installedLanguage: null,
  installedNamesLanguage: null,
  languageAsked: null,
  cloudStrikes: 0,
  styles: {},
  knowsOneBuild: false,
  apiKey: null,
};

/** What a finished step said is in the language of that moment. */
export const withoutTexts = (steps: readonly SetupStep[]): SetupStep[] =>
  steps.map((step) => (step.state === "done" ? { ...step, text: "" } : step));

/** Field by field, so that one bad value does not reset the others. */
export function parseSettings(raw: unknown, language: LanguageCode = defaultSettings.language): Settings {
  const defaults = { ...defaultSettings, language };
  const source = (typeof raw === "object" && raw ? raw : {}) as Record<string, unknown>;
  const entries = Object.entries(settingsSchema.shape).map(([name, schema]) => {
    const parsed = schema.safeParse(source[name]);
    return [name, parsed.success ? parsed.data : defaults[name as keyof Settings]];
  });
  const settings = Object.fromEntries(entries) as Settings;
  // Versions up to 1.5.0 kept the Steam name in the text of this step.
  const setupSteps = settings.setupSteps.map((step) =>
    step.id === "account" && step.state === "done" ? { ...step, text: "" } : step,
  );
  return { ...settings, setupSteps };
}

export interface SettingsStore {
  readonly value: Settings;
  /**
   * Changes the memory at once and the file in order. It never fails: when Windows does not let the file change, the
   * memory counts and the app keeps trying.
   */
  update(patch: Partial<Settings>): Promise<void>;
  /** Ends after a last try to write what is not in the file yet. */
  settled(): Promise<void>;
}

const settingsFile = (dataDir: string): string => join(dataDir, "settings.json");

/** Electron only accepts this choice before it is ready, so the file is read at once. */
export function wantsHardwareAcceleration(dataDir: string): boolean {
  try {
    return parseSettings(JSON.parse(readFileSync(settingsFile(dataDir), "utf8"))).hardwareAcceleration;
  } catch {
    return defaultSettings.hardwareAcceleration;
  }
}

/** The choice in the installer (resources/installer.nsh). It counts once: after it, Settings decides. */
async function withInstallerLanguage(settings: Settings, file: string): Promise<Settings> {
  try {
    const [text, { mtimeMs }] = await Promise.all([readFile(file, "utf8"), stat(file)]);
    if (mtimeMs === settings.languageAsked) return settings;
    const language = z.enum(LANGUAGE_CODES).parse(text.trim());
    const setupSteps = language === settings.language ? settings.setupSteps : withoutTexts(settings.setupSteps);
    return { ...settings, language, languageAsked: mtimeMs, setupSteps };
  } catch {
    return settings; // The portable version has no installer, and a silent installation does not ask.
  }
}

export async function openSettings(
  dataDir: string,
  log: (message: string) => void = () => undefined,
  /** The language of Windows, until there is a choice, and the file with the choice in the installer. */
  first: { language?: LanguageCode; installer?: string } = {},
): Promise<SettingsStore> {
  const file = settingsFile(dataDir);
  let value = parseSettings(await readSettings(file), first.language);
  if (first.installer) value = await withInstallerLanguage(value, first.installer);
  let last: Promise<void> = Promise.resolve();
  let again: NodeJS.Timeout | undefined;
  function write(): Promise<void> {
    clearTimeout(again);
    again = undefined;
    last = last
      .then(() => writeJson(file, value))
      .catch((error: unknown) => {
        log(`settings.json: ${String(error)}`);
        clearTimeout(again);
        again = setTimeout(() => void write(), SAVE_AGAIN_MS);
        again.unref();
      });
    return last;
  }
  return {
    get value() {
      return value;
    },
    update(patch) {
      value = { ...value, ...patch };
      return write();
    },
    async settled() {
      await last;
      for (let tries = 0; again && tries < 3; tries++) await write();
      clearTimeout(again);
    },
  };
}

const int = z.number().int();

// ---- bases.json

const basesSchema = z.object({
  schema: z.literal(BUILD_SHAPE),
  /** Rules of the run. Versions up to 1.1.2 did not write them. */
  rules: int.optional(),
  /** Day of the run, from basesDay. */
  day: z.string(),
  updatedAt: z.number(),
  minBadge: int,
  /** The project calculated them, not this computer. */
  published: z.boolean().optional(),
  /** Missing styles were filled from lower published ranks (schema version of the fill pass). */
  filled: z.union([z.boolean(), int]).optional(),
  /** Heroes that this run could not finish, because the network or the hourly limit failed. */
  todo: z.array(int),
  results: z.array(
    z.union([
      z.preprocess(
        withOthers,
        z.object({ heroId: int, build: baseBuildSchema, others: z.array(baseBuildSchema).optional() }),
      ),
      z.object({ heroId: int, reason: z.string() }),
    ]),
  ),
});
export type BasesFile = z.infer<typeof basesSchema>;

export const readBases = async (dataDir: string): Promise<BasesFile | null> =>
  basesSchema.safeParse(await readJson(join(dataDir, "bases.json"))).data ?? null;
export const writeBases = (dataDir: string, bases: BasesFile): Promise<void> =>
  writeJson(join(dataDir, "bases.json"), bases);

/** Raise when lower-rank backfill rules change so cached bases.json re-runs the fill pass once. */
export const FILL_VERSION = 2;

/** The ability that a base is about, also when it is the only one of its style. */
const focusOf = ({ focus, abilityOrder }: BaseBuild): number | undefined =>
  focus ?? firstMaxedAbility({ abilities: [] }, abilityOrder);

const isPickedBuild = (build: BaseBuild): boolean =>
  PICKED_BUILDS.some(
    (entry) => entry.heroId === build.heroId && entry.style === build.style.key && entry.focus === build.focus,
  );

/**
 * Fills all builds missing at a higher rank from the closest lower ranks that have them (without capping at MAX_STYLES,
 * so heroes with multiple ability focuses never lose a distinct style such as Drifter Melee at Phantom+).
 * Builds already present at the higher rank stay untouched and are never merged with lower-rank data.
 */
export function fillFromLowerRanks(
  primary: readonly BaseResult[],
  lowerRanks: readonly (readonly BaseResult[])[],
  items: ReadonlyMap<number, { cost: number }>,
): BaseResult[] {
  if (lowerRanks.length === 0) return [...primary];
  const lowerMaps = lowerRanks.map((rank) => new Map(rank.map((entry) => [entry.heroId, entry])));
  const primaryByHero = new Map(primary.map((entry) => [entry.heroId, entry]));
  const seen = new Set(primaryByHero.keys());
  for (const map of lowerMaps) {
    for (const heroId of map.keys()) seen.add(heroId);
  }
  return [...seen].flatMap((heroId): BaseResult[] => {
    const entry = primaryByHero.get(heroId);
    const all: BaseBuild[] = entry && "build" in entry ? [...allOf(entry)] : [];
    // Pass 1: fill every missing distinct style from the closest lower rank first.
    for (const map of lowerMaps) {
      const lower = map.get(heroId);
      if (!lower || !("build" in lower)) continue;
      if (all.length === 0) {
        all.push(...allOf(lower));
        continue;
      }
      for (const candidate of allOf(lower)) {
        if (all.some((other) => other.style.key === candidate.style.key)) continue;
        if (!isPickedBuild(candidate) && all.some((other) => isTwin(other, candidate, items))) continue;
        all.push(candidate);
      }
    }
    // Pass 2: fill any missing distinct ability-focus variant of an existing style.
    for (const map of lowerMaps) {
      const lower = map.get(heroId);
      if (!lower || !("build" in lower)) continue;
      for (const candidate of allOf(lower)) {
        if (candidate.focus === undefined) continue;
        const sameStyle = all.filter((other) => other.style.key === candidate.style.key);
        if (sameStyle.length === 0) continue;
        const isDistinctFocus = sameStyle.every((other) => {
          const own = focusOf(other);
          return own !== undefined && own !== candidate.focus;
        });
        if (!isDistinctFocus) continue;
        for (let i = 0; i < all.length; i++) {
          const existing = all[i];
          if (existing && existing.style.key === candidate.style.key && existing.focus === undefined) {
            const own = focusOf(existing);
            if (own !== undefined) all[i] = { ...existing, focus: own };
          }
        }
        all.push(candidate);
      }
    }
    if (all.length === 0) return entry ? [entry] : [];
    const [build, ...others] = all;
    if (!build) return [];
    const temporary = entry?.temporary === true ? { temporary: true as const } : {};
    return [{ heroId, build, ...(others.length > 0 ? { others } : {}), ...temporary }];
  });
}

/**
 * A hero whose calculation failed today keeps the bases it had, with their own dates. Another style that is missing
 * today stays for some days: right after a patch there are too few matches to find it again. Not with "sameRules" off:
 * what older rules found is no longer how the builds are made.
 */
export function mergeBases(
  old: readonly BaseResult[],
  fresh: readonly BaseResult[],
  items: ReadonlyMap<number, { cost: number }>,
  sameRules = true,
): BaseResult[] {
  const before = new Map(old.map((entry) => [entry.heroId, entry]));
  return fresh.map((entry) => {
    const kept = before.get(entry.heroId);
    if (!kept || !("build" in kept)) return entry;
    if (!("build" in entry)) return kept;
    if (!sameRules) return entry;
    const oldest = entry.build.sample.until - KEEP_STYLE_MS / 1000;
    const all = allOf(entry);
    for (const build of allOf(kept)) {
      const isNew = all.every((other) =>
        other.style.key === build.style.key
          ? build.focus !== undefined && focusOf(other) !== build.focus
          : !isTwin(other, build, items),
      );
      if (isNew && all.length < MAX_STYLES && build.sample.until > oldest) all.push(build);
    }
    return all.length > 1 ? { ...entry, others: all.slice(1) } : entry;
  });
}

// ---- history/<match id>.json

export interface MatchRecord {
  matchId: string;
  /** When the lobby opened, when the build was made and when the match ended, in ms. */
  startedAt: number;
  builtAt: number;
  endedAt: number | null;
  delivery: Delivery;
  build: MatchBuild;
}

const MATCH_ID = /^\d{1,20}$/;
const recordSchema: z.ZodType<MatchRecord & { schema: typeof BUILD_SHAPE }> = z.object({
  schema: z.literal(BUILD_SHAPE),
  matchId: z.string().regex(MATCH_ID),
  startedAt: z.number(),
  builtAt: z.number(),
  endedAt: z.number().nullable(),
  delivery: z.enum(["none", "copied", "imported", "failed"]),
  build: matchBuildSchema,
});

export interface History {
  get(matchId: string): MatchRecord | null;
  /** Newest first. */
  list(): MatchRecord[];
  /** The memory changes at once. The file is written in order, and only when something changed. */
  save(record: MatchRecord): Promise<void>;
}

export async function openHistory(dataDir: string): Promise<History> {
  const folder = join(dataDir, "history");
  const records = new Map<string, MatchRecord>();
  // ponytail: reads every match into memory, about 10 KB each. Keep an index file past a few thousand matches.
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    if (!name.endsWith(".json")) continue;
    const { data } = recordSchema.safeParse(await readJson(join(folder, name)));
    if (data && `${data.matchId}.json` === name) {
      const { schema: _, ...record } = data;
      records.set(record.matchId, record);
    }
  }
  let last: Promise<void> = Promise.resolve();
  const unsaved = new Set<string>();
  return {
    get: (matchId) => records.get(matchId) ?? null,
    list: () => [...records.values()].sort((a, b) => b.startedAt - a.startedAt),
    save(record) {
      if (!MATCH_ID.test(record.matchId)) return Promise.reject(new Error("Invalid match ID"));
      const { matchId } = record;
      const isSame = JSON.stringify(records.get(matchId)) === JSON.stringify(record);
      if (isSame && !unsaved.has(matchId)) return Promise.resolve();
      records.set(matchId, record);
      unsaved.add(matchId);
      last = last
        .catch(() => undefined)
        .then(async () => {
          await writeJson(join(folder, `${matchId}.json`), { schema: BUILD_SHAPE, ...record });
          unsaved.delete(matchId);
        });
      return last;
    },
  };
}
