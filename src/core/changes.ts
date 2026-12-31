/** The whole list of changes of a version, as CHANGELOG.md has it. */

const KINDS = { "Major Changes": "major", "Minor Changes": "minor", "Patch Changes": "fixes" } as const;
export type ChangeKind = (typeof KINDS)[keyof typeof KINDS];

export interface Changes {
  /** Null in the versions before 2.0.0, which had one list. */
  kind: ChangeKind | null;
  lines: string[];
}

export function changesOf(changelog: string, version: string): Changes[] {
  const groups: Changes[] = [];
  let isInside = false;
  for (const line of changelog.split(/\r?\n/)) {
    if (line.startsWith("## ")) isInside = line.startsWith(`## ${version} `);
    else if (isInside && line.startsWith("### ")) {
      groups.push({ kind: KINDS[line.slice(4).trim() as keyof typeof KINDS] ?? null, lines: [] });
    } else if (isInside && line.startsWith("- ")) {
      if (groups.length === 0) groups.push({ kind: null, lines: [] });
      groups.at(-1)?.lines.push(line.slice(2).replaceAll("`", "").trim());
    }
  }
  return groups.filter(({ lines }) => lines.length > 0);
}
