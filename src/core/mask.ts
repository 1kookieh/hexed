/** Takes out of a text what tells who somebody is. Everything that goes to the log or to a diagnosis passes here. */

/** "words" are what only this computer knows: the names of its accounts, its user and the key of the API. */
export function mask(text: string, words: readonly string[] = []): string {
  const known = words
    .filter((word) => word.length > 1)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // The folder of the user first: its name can be one of the words, or a name that nobody listed.
  let clean = text.replace(
    /(?:[a-z]:)?(?:[\\/]+|%5C)(users|documents and settings)(?:[\\/]+|%5C)[^\\/:*?"<>|\r\n]+/gi,
    "<user>",
  );
  if (known.length > 0) clean = clean.replace(new RegExp(known.join("|"), "gi"), "<private>");
  return (
    clean
      // A key: long, without spaces, with letters and digits.
      .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}\b/gi, "<key>")
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<mail>")
      // Accounts, Steam IDs and matches. The numbers of the app itself are smaller.
      .replace(/\d{6,}/g, "<id>")
  );
}
