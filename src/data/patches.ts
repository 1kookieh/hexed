/** The patches of the game, from the notes that Valve posts. */
import { DAY_S, HERO_PATCHES_SHOWN, PATCH_GROUP_DAYS, PATCHES_SHOWN } from "../core/config.ts";
import type { Patch } from "../core/contract.ts";

/** The day in a title like "Minor Update - 11-26-2026", in seconds. Old notes were posted again much later. */
function dayIn(title: string): number | null {
  const [, month, day, year] = /\b(\d{2})-(\d{2})-(\d{4})\b/.exec(title) ?? [];
  return year ? Date.UTC(Number(year), Number(month) - 1, Number(day), 18) / 1000 : null;
}

interface PatchNote {
  title: string;
  pub_date: string;
  content?: string | null | undefined;
}

/** One Steam community announcement for Deadlock, localized by Steam when requested with a language code. */
export interface SteamPatchEvent {
  gid: string;
  event_name: string;
  rtime32_start_time: number;
  announcement_body?: { posttime?: number | undefined; body?: string | null | undefined } | null | undefined;
}

/** The text without its tags. No "<" is left, not even the one of a tag that was cut or put inside another. */
const withoutTags = (html: string): string =>
  html
    .split("<")
    .map((part, i) => (i === 0 ? part : part.includes(">") ? part.slice(part.indexOf(">") + 1) : ""))
    .join("");

/** The name that Valve gave to a patch: "Halloween 2026", or null when the title only has a date. */
function patchName({ title, content }: PatchNote): string | null {
  const plain = (html: string): string =>
    withoutTags(html)
      .replace(/&#0?39;|&rsquo;/g, "'")
      .replace(/&amp;/g, "&");
  // Old notes have only the day in the title, and the real one in the header of the page of Steam.
  const header = /^\s*Deadlock - (.{1,80}?) - Steam News/.exec(plain((content ?? "").slice(0, 2000)))?.[1] ?? "";
  for (const text of [plain(title), header]) {
    const name = text
      .replace(/\b\d{2}-\d{2}-\d{4}\b/g, "")
      .replace(/\b(minor|gameplay) update\b/gi, "")
      .replace(/^[\s+:.-]+|[\s+:.-]+$/g, "");
    if (name && !/^update$/i.test(name)) return name;
  }
  return null;
}

/** Short readable highlights from a Valve patch announcement, skipping boilerplate headers. */
function patchHighlights(content: string | null | undefined): string[] {
  if (!content) return [];
  return linesOf(content)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(
      (line) =>
        line.length >= 16 &&
        line.length <= 180 &&
        !/^deadlock\s*-/i.test(line) &&
        !/^steam news/i.test(line) &&
        !/^\d{2}-\d{2}-\d{4}/.test(line),
    )
    .slice(0, 6);
}

/** The patches of the game, newest first. Small updates count with the one some days before them. */
export function patchList(newest: number, feed: readonly PatchNote[]): Patch[] {
  const notes = feed
    .filter(({ title }) => !/street brawl/i.test(title))
    .flatMap((note) => {
      const [posted, day] = [Math.floor(Date.parse(note.pub_date) / 1000), dayIn(note.title)];
      const isPatch = day !== null || /update/i.test(note.title);
      const start = day === null ? posted : Math.min(posted, day);
      return isPatch && Number.isFinite(posted)
        ? [{ start, name: patchName(note), lines: patchHighlights(note.content) }]
        : [];
    })
    .sort((a, b) => a.start - b.start);
  // From the oldest on, so that a hotfix never takes the place of its patch.
  const apart: number[] = [];
  for (const { start } of notes) {
    if (start < newest && start - (apart.at(-1) ?? -Infinity) >= PATCH_GROUP_DAYS * DAY_S) apart.push(start);
  }
  const older = apart.filter((start) => newest - start >= PATCH_GROUP_DAYS * DAY_S);
  return [newest, ...older.reverse()].slice(0, PATCHES_SHOWN).map((start) => {
    const matching = notes.filter((note) => note.start >= start && note.start < start + PATCH_GROUP_DAYS * DAY_S);
    const lines = matching.flatMap((note) => note.lines).slice(0, 6);
    return {
      start,
      name: matching.find((note) => note.name)?.name ?? null,
      ...(lines.length > 0 ? { lines } : {}),
    };
  });
}

/** How many lines of the patch notes describe a changed number. */
export function countChanges(html: string): number {
  return withoutTags(html.replace(/<br\s*\/?>|<\/(p|li|div)>/g, "\n"))
    .split("\n")
    .filter((line) => /\bfrom\b.+\bto\b|\b(increased|reduced|decreased)\b/i.test(line)).length;
}

/** What one patch changed in one hero. Lines without an ability are about the hero itself. */
export interface HeroPatch {
  /** Day of the patch, in seconds. */
  at: number;
  name: string | null;
  /** True when the notes of this patch stayed in English (no translation from Valve was available). */
  english?: boolean;
  groups: { abilityId: number | null; lines: string[] }[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'" };

/** Strips known Steam BBCode tags while preserving literal brackets such as French "[Abrams]". */
const BBCODE_BREAK = /\[\/?(?:p|list|h[1-6]|hr|tr)\]|\[(?:\*)\]/gi;
const BBCODE_INLINE = /\[\/?(?:b|i|u|s|strike|spoiler|noparse|url|color|img|quote|code|table|th|td)(?:=[^\]]*)?\]/gi;

const linesOf = (markup: string): string[] =>
  withoutTags(
    markup
      .replace(BBCODE_BREAK, "\n")
      .replace(BBCODE_INLINE, "")
      .replace(/<br\s*\/?>|<li[^>]*>|<\/(p|li|div|h\d)>/gi, "\n"),
  )
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

interface EnglishEntry {
  index: number;
  abilityId: number | null;
  change: string;
  numbers: string[];
}

const NUMBERS = /\d+(?:[.,]\d+)?/g;
const numbersIn = (text: string): string[] => (text.match(NUMBERS) ?? []).map((n) => n.replace(",", "."));

const BULLET = /^[-•●–—*]\s*/;

/** Extracts the hero lines of one English patch, together with their line indices for translation alignment. */
function englishEntries(
  lines: readonly string[],
  hero: string,
  abilities: readonly { id: number; name: string }[],
): EnglishEntry[] {
  // The longest name first, so that one which starts another does not take its lines.
  const byLength = [...abilities].sort((a, b) => b.name.length - a.name.length);
  const prefix = `${hero}:`;
  const entries: EnglishEntry[] = [];
  for (const [index, line] of lines.entries()) {
    const text = line.replace(BULLET, "");
    if (text === line || !text.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length).trim();
    const ability = byLength.find(
      ({ name }) => rest.startsWith(name) && /^($|\s*[-–:]|\s+T[1-3]\b)/.test(rest.slice(name.length)),
    );
    const change = ability ? rest.slice(ability.name.length).replace(/^\s*[-–:]?\s*/, "") : rest;
    if (change) entries.push({ index, abilityId: ability?.id ?? null, change, numbers: numbersIn(change) });
  }
  return entries;
}

const fold = (text: string): string => text.toLocaleLowerCase();
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Upper-cases the first letter after stripping a hero/ability prefix (e.g. Portuguese lower-case after ":"). */
function sentenceCase(text: string): string {
  const tier = /^(T[1-3]\s+)(.*)$/.exec(text);
  if (tier) return `${tier[1]}${sentenceCase(tier[2] ?? "")}`;
  const first = text[0];
  return first ? first.toLocaleUpperCase() + text.slice(1) : text;
}

/**
 * Removes the leading hero and ability prefix from a localized Steam line while preserving tier markers (T1-T3 / ⚡1-⚡3).
 * Formats seen across Valve's 12 languages:
 *   PT: "● Bruma — Bomba de Fumaça ⚡3: correção..."
 *   ES: "- Embestida de hombro de Abrams: se corrigió..."
 *   FR: "- [Apollon/Apollo] Sceau de désengagement : 11 s..."
 *   PL: "– Abrams, Uderzenie z Bara: naprawiono..."
 *   RU: "— Пелена: исправлена ошибка, из-за которой «Дымовая шашка»..."
 *   DE/TR/KO/JA/ZH: "- Hero: Ability - Change" / "- エイブラムス：ショルダーチャージ - ..."
 */
export function stripLocalizedPrefix(
  line: string,
  heroNames: readonly string[],
  abilityNames: readonly string[],
): string {
  let rest = line.replace(BULLET, "").trim();
  const heroes = [...new Set(heroNames.filter(Boolean))].sort((a, b) => b.length - a.length);
  const abilities = [...new Set(abilityNames.filter(Boolean))].sort((a, b) => b.length - a.length);
  let tier = "";

  const takeTier = (text: string): string => {
    const match = /^(?:⚡\ufe0f?|T)([1-3])\b[\s:：–—-]*/i.exec(text);
    if (!match) return text;
    if (!tier) tier = `T${match[1]}`;
    return text.slice(match[0].length).trim();
  };

  // French bracket prefix: "[Abrams] ..." or "[Apollon/Apollo] ..."
  const bracket = /^\[([^\]]+)\]\s*/.exec(rest);
  if (bracket && heroes.some((name) => fold(bracket[1] ?? "").includes(fold(name)))) {
    rest = rest.slice(bracket[0].length).trim();
  } else {
    // Spanish inverted prefix: "<Ability> de/del <Hero>: ..."
    let inverted = false;
    for (const ability of abilities) {
      for (const hero of heroes) {
        const pattern = new RegExp(
          `^${escapeRegExp(ability)}\\s+(?:de|del)\\s+${escapeRegExp(hero)}\\s*(?:(?:⚡\\ufe0f?|T)([1-3]))?\\s*[:：–—-]\\s*`,
          "i",
        );
        const match = pattern.exec(rest);
        if (match) {
          if (match[1]) tier = `T${match[1]}`;
          rest = rest.slice(match[0].length).trim();
          inverted = true;
          break;
        }
      }
      if (inverted) break;
    }

    if (!inverted) {
      // Standard prefix: "<Hero>[:：—–,-] ..."
      for (const hero of heroes) {
        const pattern = new RegExp(`^${escapeRegExp(hero)}\\s*[:：—–,-]\\s*`, "i");
        const match = pattern.exec(rest);
        if (match) {
          rest = rest.slice(match[0].length).trim();
          break;
        }
      }
    }
  }

  // Leading ability name after the hero prefix (e.g. "Bomba de Fumaça ⚡3: ...", "Sceau de désengagement : ...").
  for (const ability of abilities) {
    const pattern = new RegExp(
      `^${escapeRegExp(ability)}(?:\\s*(?:⚡\\ufe0f?|T)([1-3]))?(?=\\s*(?:[:：—–-]|$))\\s*[:：—–-]*\\s*`,
      "i",
    );
    const match = pattern.exec(rest);
    if (match) {
      if (match[1]) tier = `T${match[1]}`;
      rest = rest.slice(match[0].length).trim();
      break;
    }
  }

  rest = takeTier(rest);
  const cleaned = rest.replace(/^[:：—–-]+\s*/, "").trim();
  if (!cleaned) return line.replace(BULLET, "").trim();
  return sentenceCase(tier ? `${tier} ${cleaned}` : cleaned);
}

const ALIGN_WINDOW = 25;

/** Picks the localized line that matches one English hero line, or null when no confident match exists. */
function matchLocalizedLine(
  entry: EnglishEntry,
  enTotal: number,
  locLines: readonly string[],
  used: ReadonlySet<number>,
  heroNames: readonly string[],
  abilityNames: readonly string[],
): { index: number; text: string } | null {
  if (locLines.length === 0) return null;
  const approx =
    locLines.length === enTotal ? entry.index : Math.round((entry.index / Math.max(1, enTotal)) * locLines.length);
  const from = Math.max(0, approx - ALIGN_WINDOW);
  const to = Math.min(locLines.length - 1, approx + ALIGN_WINDOW);
  const foldedHeroes = heroNames.filter(Boolean).map(fold);
  const foldedAbilities = abilityNames.filter(Boolean).map(fold);

  let best: { index: number; score: number } | null = null;
  for (let i = from; i <= to; i++) {
    if (used.has(i)) continue;
    const raw = locLines[i] ?? "";
    const low = fold(raw);
    const head = low.slice(0, 64);
    const hasHero = foldedHeroes.some((name) => low.includes(name));
    const hasHeroHead = foldedHeroes.some((name) => head.includes(name));
    const hasAbility = foldedAbilities.some((name) => low.includes(name));
    const hasAbilityHead = foldedAbilities.some((name) => head.includes(name));
    // Require explicit evidence that this line belongs to this hero or ability.
    if (!hasHero && !hasAbility) continue;

    let score = 0;
    if (hasHeroHead) score += 12;
    else if (hasHero) score += 5;
    if (entry.abilityId !== null) {
      if (hasAbilityHead) score += 10;
      else if (hasAbility) score += 6;
    }
    if (entry.numbers.length > 0) {
      const candNums = numbersIn(raw);
      const shared = entry.numbers.filter((n) => candNums.includes(n)).length;
      score += shared * 3;
      if (candNums.length > 0 && shared === 0) score -= 6;
    }
    score -= Math.abs(i - approx);
    if (!best || score > best.score) best = { index: i, score };
  }
  if (!best || best.score < 2) return null;
  return { index: best.index, text: locLines[best.index] ?? "" };
}

/** Cleans a localized event title when the English patch itself has a real name (like "Halloween 2026"). */
function localizedPatchName(enName: string | null, locTitle: string): string | null {
  if (!enName) return null;
  const cleaned = withoutTags(locTitle)
    .replace(/\u00a0/g, " ")
    .replace(/\s*(?:\+|&|\be\b)\s*(?:gameplay update|atualização de jogabilidade).*$/i, "")
    .replace(/^[\s+:.-]+|[\s+:.-]+$/g, "");
  return cleaned || locTitle.trim() || enName;
}

/**
 * The lines of the patch notes about one hero, such as "- Seven: Storm Cloud - Radius increased from 20m to 22m",
 * newest first. The names are the English ones, as in the notes. A note that is only a preview of a page elsewhere
 * is left out, since a part of a patch would look like all of it.
 */
export function heroPatches(
  feed: readonly PatchNote[],
  hero: string,
  abilities: readonly { id: number; name: string }[],
): HeroPatch[] {
  return feed
    .filter(({ title, content }) => !/street brawl/i.test(title) && !/Read more|- Steam News/.test(content ?? ""))
    .flatMap((note): HeroPatch[] => {
      const at = dayIn(note.title) ?? Math.floor(Date.parse(note.pub_date) / 1000);
      const entries = englishEntries(linesOf(note.content ?? ""), hero, abilities);
      if (entries.length === 0 || !Number.isFinite(at)) return [];
      const groups = new Map<number | null, string[]>();
      for (const { abilityId, change } of entries) groups.set(abilityId, [...(groups.get(abilityId) ?? []), change]);
      // The hero first, then the abilities in the order of their bar.
      const order = (id: number | null): number => (id === null ? -1 : abilities.findIndex((one) => one.id === id));
      const sorted = [...groups].sort(([a], [b]) => order(a) - order(b));
      return [{ at, name: patchName(note), groups: sorted.map(([abilityId, lines]) => ({ abilityId, lines })) }];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, HERO_PATCHES_SHOWN);
}

/**
 * Hero patch notes localized from Valve's Steam announcements, using the English version to group by hero and ability
 * reliably across all 12 languages. Falls back to English per patch when Valve did not localize that announcement.
 */
export function localizedHeroPatches(options: {
  englishEvents: readonly SteamPatchEvent[];
  localizedEvents: readonly SteamPatchEvent[];
  fallbackFeed: readonly PatchNote[];
  hero: { en: string; local: string };
  abilities: readonly { id: number; en: string; local: string }[];
}): HeroPatch[] {
  const { englishEvents, localizedEvents, fallbackFeed, hero, abilities } = options;
  const byGid = new Map(localizedEvents.map((ev) => [ev.gid, ev]));
  const enAbilities = abilities.map(({ id, en }) => ({ id, name: en }));
  const localAbilityById = new Map(abilities.map(({ id, en, local }) => [id, [local, en]]));
  const heroNames = [hero.local, hero.en];
  const order = (id: number | null): number => (id === null ? -1 : abilities.findIndex((one) => one.id === id));

  const fromSteam: HeroPatch[] = englishEvents
    .filter(({ event_name }) => !/street brawl/i.test(event_name))
    .flatMap((enEvent): HeroPatch[] => {
      const enBody = enEvent.announcement_body?.body ?? "";
      const enLines = linesOf(enBody);
      const entries = englishEntries(enLines, hero.en, enAbilities);
      const at = dayIn(enEvent.event_name) ?? enEvent.announcement_body?.posttime ?? enEvent.rtime32_start_time;
      if (entries.length === 0 || !Number.isFinite(at)) return [];

      const locEvent = byGid.get(enEvent.gid);
      const locBody = locEvent?.announcement_body?.body ?? "";
      const hasTranslation = Boolean(locEvent && locBody && locBody !== enBody);
      const locLines = hasTranslation ? linesOf(locBody) : [];
      const used = new Set<number>();

      const groups = new Map<number | null, string[]>();
      let translatedCount = 0;
      for (const entry of entries) {
        const abilityNames = entry.abilityId === null ? [] : (localAbilityById.get(entry.abilityId) ?? []);
        const matched = hasTranslation
          ? matchLocalizedLine(entry, enLines.length, locLines, used, heroNames, abilityNames)
          : null;
        if (matched) {
          used.add(matched.index);
          translatedCount++;
          const line = stripLocalizedPrefix(matched.text, heroNames, abilityNames);
          groups.set(entry.abilityId, [...(groups.get(entry.abilityId) ?? []), line]);
        } else {
          groups.set(entry.abilityId, [...(groups.get(entry.abilityId) ?? []), entry.change]);
        }
      }

      const enName = patchName({ title: enEvent.event_name, pub_date: "", content: enBody });
      const isEnglish = translatedCount === 0;
      const name = !isEnglish && locEvent ? localizedPatchName(enName, locEvent.event_name) : enName;
      const sorted = [...groups].sort(([a], [b]) => order(a) - order(b));
      return [
        {
          at,
          name,
          ...(isEnglish ? { english: true } : {}),
          groups: sorted.map(([abilityId, lines]) => ({ abilityId, lines })),
        },
      ];
    });

  // Merge any older or non-Steam patch from deadlock-api /v2/patches that is not already covered.
  const fallback = heroPatches(fallbackFeed, hero.en, enAbilities).map((patch) => ({ ...patch, english: true }));
  const merged = [...fromSteam];
  for (const patch of fallback) {
    if (!merged.some((existing) => Math.abs(existing.at - patch.at) < DAY_S)) merged.push(patch);
  }
  return merged.sort((a, b) => b.at - a.at).slice(0, HERO_PATCHES_SHOWN);
}
