/**
 * Public keys that may sign a release: the one in use and a spare one. "npm run release:key" makes a pair and prints the
 * line for this list. While the list is empty, the app only tells about new versions and installs none.
 */
export const RELEASE_KEYS: readonly string[] = [
  "MCowBQYDK2VwAyEAxibuBgRGmzEBgGcS+SsUu4+w7hD4TuSxvl8pfSadVow=",
  "MCowBQYDK2VwAyEAgRYIhPibKAVk+bK/1NWBgJ0YREpM08kgZUQgfdrVgxg=",
];
