/**
 * The words of the app in the language of the player. The English sentence is the source and also the key, so the code
 * stays readable and a missing translation shows English.
 */

/** A sentence, or one for each plural form of the language. */
export type Words = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;
type Values = Record<string, string | number>;

interface Language {
  /** In its own words. */
  name: string;
  locale: string;
  /** How the game and deadlock-api call it. */
  game: string;
  /** Null when the code already has the words. */
  words: (() => Promise<{ default: Words }>) | null;
}

/** The game calls a build "guía" in Latin America, and "referencia" in Spain. */
const inSpain = ({ default: words }: { default: Words }): { default: Words } => ({
  default: JSON.parse(
    JSON.stringify(words).replace(/([Gg])uía/g, (_, first: string) => (first === "G" ? "Referencia" : "referencia")),
  ) as Words,
});

export const LANGUAGES = {
  en: { name: "English", locale: "en-US", game: "english", words: null },
  "pt-BR": {
    name: "Português (Brasil)",
    locale: "pt-BR",
    game: "brazilian",
    words: () => import("./words/pt.json", { with: { type: "json" } }),
  },
  "es-419": {
    name: "Español (Latinoamérica)",
    locale: "es-419",
    game: "latam",
    words: () => import("./words/es.json", { with: { type: "json" } }),
  },
  es: {
    name: "Español (España)",
    locale: "es-ES",
    game: "spanish",
    words: async () => inSpain(await import("./words/es.json", { with: { type: "json" } })),
  },
  fr: {
    name: "Français",
    locale: "fr-FR",
    game: "french",
    words: () => import("./words/fr.json", { with: { type: "json" } }),
  },
  de: {
    name: "Deutsch",
    locale: "de-DE",
    game: "german",
    words: () => import("./words/de.json", { with: { type: "json" } }),
  },
  pl: {
    name: "Polski",
    locale: "pl-PL",
    game: "polish",
    words: () => import("./words/pl.json", { with: { type: "json" } }),
  },
  tr: {
    name: "Türkçe",
    locale: "tr-TR",
    game: "turkish",
    words: () => import("./words/tr.json", { with: { type: "json" } }),
  },
  ru: {
    name: "Русский",
    locale: "ru-RU",
    game: "russian",
    words: () => import("./words/ru.json", { with: { type: "json" } }),
  },
  "zh-CN": {
    name: "简体中文",
    locale: "zh-CN",
    game: "schinese",
    words: () => import("./words/zh.json", { with: { type: "json" } }),
  },
  ko: {
    name: "한국어",
    locale: "ko-KR",
    game: "koreana",
    words: () => import("./words/ko.json", { with: { type: "json" } }),
  },
  ja: {
    name: "日本語",
    locale: "ja-JP",
    game: "japanese",
    words: () => import("./words/ja.json", { with: { type: "json" } }),
  },
} satisfies Record<string, Language>;
export type LanguageCode = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]];

let code: LanguageCode = "en";
let namesCode: LanguageCode = "en";
let words: Words = {};
let { locale } = LANGUAGES.en as Language;
let plurals = new Intl.PluralRules(locale);

/** The first language of Windows that the app has: "pt-PT" finds "pt-BR", and "es-MX" the Spanish of its region. */
export function languageFor(system: readonly string[]): LanguageCode {
  for (const tag of system) {
    const exact = LANGUAGE_CODES.find((known) => [known, LANGUAGES[known].locale].includes(tag));
    if (exact) return exact;
    const [base, ...rest] = tag.split("-");
    if (base === "es" && rest.length > 0) return "es-419";
    const near = LANGUAGE_CODES.find((known) => known.split("-")[0] === base?.toLowerCase());
    if (near) return near;
  }
  return "en";
}

let latest = 0;
/** Every text made after this is in that language. When the words do not load, the language before stays. */
export async function speak(next: LanguageCode, names: LanguageCode | null = null): Promise<void> {
  const turn = ++latest;
  const language: Language = LANGUAGES[next];
  const loaded = language.words ? (await language.words()).default : {};
  if (turn !== latest) return; // Another choice came meanwhile.
  [code, namesCode, words, locale, plurals] = [
    next,
    names ?? next,
    loaded,
    language.locale,
    new Intl.PluralRules(language.locale),
  ];
}
export const spoken = (): { code: LanguageCode; locale: string; game: string } => ({
  code,
  locale,
  game: LANGUAGES[code].game,
});
/** Language of hero, item and ability names. Matches spoken() unless the player chose another one. */
export const spokenNames = (): { code: LanguageCode; locale: string; game: string } => ({
  code: namesCode,
  locale: LANGUAGES[namesCode].locale,
  game: LANGUAGES[namesCode].game,
});

const fill = (text: string, values: Values): string =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = values[name];
    return value === undefined ? whole : typeof value === "number" ? count(value) : value;
  });

/** t("Update to {version}", { version }). A number is written as the language writes it. */
export function t(text: string, values: Values = {}): string {
  const found = words[text];
  return fill(typeof found === "string" ? found : text, values);
}

/** plural(3, "1 match", "{n} matches"). The second sentence is the key. */
export function plural(n: number, one: string, many: string, values: Values = {}): string {
  const found = words[many];
  const own = typeof found === "object" ? (found[plurals.select(n)] ?? found.other) : found;
  return fill(own ?? (n === 1 ? one : many), { n, ...values });
}

/** "Haze, Lash and Seven" */
export const list = (names: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string =>
  new Intl.ListFormat(locale, { type }).format(names);

const formats = new Map<string, Intl.NumberFormat>();
/** Making a format is slow, and a table writes hundreds of numbers. */
export function number(value: number, options: Intl.NumberFormatOptions = {}): string {
  const key = `${locale} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.NumberFormat(locale, options)));
  return format.format(value);
}
export const count = (value: number): string => number(value, { maximumFractionDigits: 0 });
export const compact = (value: number): string => number(value, { notation: "compact", maximumFractionDigits: 1 });
/** "2.6" */
export const decimal = (value: number, places = 1): string => number(value, digits(places));
const digits = (n: number): Intl.NumberFormatOptions => ({ minimumFractionDigits: n, maximumFractionDigits: n });
export const percent = (rate: number, places = 1): string => number(rate, { style: "percent", ...digits(places) });
/** With the sign, in percentage points. */
export const points = (change: number): string => number(change * 100, { signDisplay: "exceptZero", ...digits(1) });
/** "1.9x" */
export const times = (ratio: number, places = 1): string => `${decimal(ratio, places)}x`;
