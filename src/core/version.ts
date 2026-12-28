/** The numbers of the versions of the app, such as "2.1.0". */
export const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

export const isVersion = (text: string): boolean => VERSION.test(text);

/** Whether the version comes after the current one. */
export function isNewer(version: string, current: string): boolean {
  if (!isVersion(version) || !isVersion(current)) return false;
  const [next, now] = [version, current].map((text) => text.split(".").map(Number)) as [number[], number[]];
  const place = next.findIndex((part, index) => part !== now[index]);
  return place >= 0 && (next[place] ?? 0) > (now[place] ?? 0);
}
