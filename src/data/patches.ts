/** The patches of the game, from the notes that Valve posts. */
import { DAY_S, PATCH_GROUP_DAYS, PATCHES_SHOWN } from "../core/config.ts";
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

/** How many lines of the patch notes describe a changed number. */
export function countChanges(html: string): number {
  return html
    .replace(/<br\s*\/?>|<\/(p|li|div)>/g, "\n")
    .replace(/<[^>]*>?/g, "")
    .split("\n")
    .filter((line) => /\bfrom\b.+\bto\b|\b(increased|reduced|decreased)\b/i.test(line)).length;
}
