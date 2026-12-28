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

/** The name that Valve gave to a patch: "Halloween 2026", or null when the title only has a date. */
function patchName({ title, content }: PatchNote): string | null {
  const plain = (html: string): string =>
    html
      .replace(/<[^>]*>/g, " ")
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

/** The patches of the game, newest first. Small updates count with the one some days before them. */
export function patchList(newest: number, feed: readonly PatchNote[]): Patch[] {
  const notes = feed
    .filter(({ title }) => !/street brawl/i.test(title))
    .flatMap((note) => {
      const [posted, day] = [Math.floor(Date.parse(note.pub_date) / 1000), dayIn(note.title)];
      const isPatch = day !== null || /update/i.test(note.title);
      const start = day === null ? posted : Math.min(posted, day);
      return isPatch && Number.isFinite(posted) ? [{ start, name: patchName(note) }] : [];
    })
    .sort((a, b) => a.start - b.start);
  // From the oldest on, so that a hotfix never takes the place of its patch.
  const apart: number[] = [];
  for (const { start } of notes) {
    if (start < newest && start - (apart.at(-1) ?? -Infinity) >= PATCH_GROUP_DAYS * DAY_S) apart.push(start);
  }
  const older = apart.filter((start) => newest - start >= PATCH_GROUP_DAYS * DAY_S);
  return [newest, ...older.reverse()].slice(0, PATCHES_SHOWN).map((start) => ({
    start,
    name:
      notes.find((note) => note.name && note.start >= start && note.start < start + PATCH_GROUP_DAYS * DAY_S)?.name ??
      null,
  }));
}

/** The text without its tags. No "<" is left, not even the one of a tag that was cut or put inside another. */
const withoutTags = (html: string): string =>
  html
    .split("<")
    .map((part, i) => (i === 0 ? part : part.includes(">") ? part.slice(part.indexOf(">") + 1) : ""))
    .join("");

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
  groups: { abilityId: number | null; lines: string[] }[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'" };
const linesOf = (html: string): string[] =>
  withoutTags(html.replace(/<br\s*\/?>|<li[^>]*>|<\/(p|li|div|h\d)>/g, "\n"))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .split("\n")
    .map((line) => line.trim());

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
  // The longest name first, so that one which starts another does not take its lines.
  const byLength = [...abilities].sort((a, b) => b.name.length - a.name.length);
  const prefix = `${hero}:`;
  return feed
    .filter(({ title, content }) => !/street brawl/i.test(title) && !/Read more|- Steam News/.test(content ?? ""))
    .flatMap((note): HeroPatch[] => {
      const at = dayIn(note.title) ?? Math.floor(Date.parse(note.pub_date) / 1000);
      const groups = new Map<number | null, string[]>();
      for (const line of linesOf(note.content ?? "")) {
        const text = line.replace(/^[-•*]\s*/, "");
        if (text === line || !text.startsWith(prefix)) continue;
        const rest = text.slice(prefix.length).trim();
        const ability = byLength.find(
          ({ name }) => rest.startsWith(name) && /^($|\s*[-–:]|\s+T[1-3]\b)/.test(rest.slice(name.length)),
        );
        const change = ability ? rest.slice(ability.name.length).replace(/^\s*[-–:]?\s*/, "") : rest;
        const id = ability?.id ?? null;
        if (change) groups.set(id, [...(groups.get(id) ?? []), change]);
      }
      if (groups.size === 0 || !Number.isFinite(at)) return [];
      // The hero first, then the abilities in the order of their bar.
      const order = (id: number | null): number => (id === null ? -1 : abilities.findIndex((one) => one.id === id));
      const sorted = [...groups].sort(([a], [b]) => order(a) - order(b));
      return [{ at, name: patchName(note), groups: sorted.map(([abilityId, lines]) => ({ abilityId, lines })) }];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, HERO_PATCHES_SHOWN);
}
