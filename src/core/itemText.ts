/** The description of a shop item, from the public API, as plain data for a tooltip. Never HTML out. */

export interface TextPart {
  text: string;
  tone?: "strong" | "weapon" | "vitality" | "spirit" | "dim";
}

export interface ItemStat {
  value: string;
  label: string;
}

export interface ItemBlock {
  text: TextPart[];
  main: ItemStat[];
  stats: ItemStat[];
}

export interface ItemSection {
  kind: "innate" | "active" | "passive";
  cooldown?: string;
  blocks: ItemBlock[];
}

export type ItemText = ItemSection[];

export interface RawProperty {
  value?: string | number | null | undefined;
  label?: string | null | undefined;
  prefix?: string | null | undefined;
  postfix?: string | null | undefined;
  disable_value?: string | number | null | undefined;
  /** Name of the words of this property, when they are not under its own name. */
  loc_token_override?: string | null | undefined;
}

interface RawAttributes {
  loc_string?: string | null | undefined;
  properties?: string[] | null | undefined;
  elevated_properties?: string[] | null | undefined;
  important_properties?: string[] | null | undefined;
  important_properties_with_icon?: { name: string; localized_name?: string | null | undefined }[] | null | undefined;
}

export interface RawItemText {
  activation?: string | null | undefined;
  tooltip_sections?:
    | { section_type?: string | null | undefined; section_attributes?: RawAttributes[] | null | undefined }[]
    | null
    | undefined;
  properties?: Record<string, RawProperty | null | undefined> | null | undefined;
}

type Tone = TextPart["tone"];

/** The colors the game paints its attribute labels with. */
const COLOR_TONES: Record<string, Tone> = { "#EC9719": "weapon", "#0F9": "vitality", "#CE90FF": "spirit" };
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
/** A tag, closed or cut off: a cut one must not show as text. */
const TAG = /(<(?:[/!a-z][^<>]*>?|$))/i;
const COOLDOWN = "AbilityCooldown";

function spanTone(tag: string, outer: Tone): Tone {
  const classes = /class="([^"]*)"/.exec(tag)?.[1]?.split(/\s+/) ?? [];
  if (classes.includes("highlight")) return "strong";
  if (classes.includes("diminish")) return "dim";
  if (!classes.includes("inline-attribute-label")) return outer;
  const color = /color:\s*(#[0-9a-f]+)/i.exec(tag)?.[1]?.toUpperCase() ?? "";
  return COLOR_TONES[color] ?? "strong";
}

export function textParts(html: string): TextPart[] {
  const parts: TextPart[] = [];
  const tones: Tone[] = [];
  // White space is held back until the next word, so that none is left at the edges of lines or of the text.
  let space = false;
  let breaks = 0;
  const add = (text: string, tone: Tone): void => {
    const last = parts.at(-1);
    if (last && last.tone === tone) last.text += text;
    else parts.push(tone ? { text, tone } : { text });
  };
  const word = (text: string): void => {
    const tone = tones.at(-1);
    const last = parts.at(-1);
    // A gap between two tones belongs to neither.
    if (last && (space || breaks)) add(breaks ? "\n".repeat(breaks) : " ", last.tone === tone ? tone : undefined);
    add(text, tone);
    space = false;
    breaks = 0;
  };

  // Split puts the tags at the odd positions.
  html
    .replace(/<svg\b[^>]*\/>|<svg\b[\s\S]*?(?:<\/svg>|$)/gi, "")
    .split(TAG)
    .forEach((chunk, index) => {
      if (index % 2) {
        if (/^<br\b/i.test(chunk)) breaks = Math.min(breaks + 1, 2);
        else if (/^<\/span\b/i.test(chunk)) tones.pop();
        else if (/^<span\b/i.test(chunk)) tones.push(spanTone(chunk, tones.at(-1)));
        return;
      }
      const text = chunk
        .replace(/\{[^{}]*\}/g, "")
        // The API writes some distances with the unit twice, as in "32mm".
        .replace(/(\d)mm\b/g, "$1m")
        // One pass, so that "&amp;lt;" stays the text "&lt;".
        .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "");
      for (const piece of text.split(/(\s+)/)) {
        if (/^\s+$/.test(piece)) space = true;
        else if (piece) word(piece);
      }
    });
  return parts;
}

/** The number of a property and the unit written inside its value, as in "1.75m". */
const numberOf = (property: RawProperty): RegExpExecArray | null =>
  /^([+-]?\d*\.?\d+)(.*)$/s.exec(String(property.value ?? "").trim());

/** Null when the game would not show it: no number, zero, or the value that means "off". */
function formatValue(property: RawProperty): string | null {
  const parts = numberOf(property);
  if (!parts) return null;
  const number = Number(parts[1]);
  if (number === 0 || number === parseFloat(String(property.disable_value ?? ""))) return null;
  let prefix = property.prefix ?? "";
  if (prefix === "{s:sign}") prefix = number > 0 ? "+" : "";
  // A negative number brings its own sign.
  else if (number < 0) prefix = prefix.replace(/^[+-]/, "");
  return `${prefix}${number}${property.postfix || (parts[2] ?? "").trim()}`;
}

function statOf(property: RawProperty | null | undefined): ItemStat | null {
  const value = property && formatValue(property);
  return value && property.label ? { value, label: property.label } : null;
}

function blockOf(attributes: RawAttributes, properties: NonNullable<RawItemText["properties"]>): ItemBlock {
  // Only what was shown counts as seen: a status with no property still has its icon entry to show.
  const seen = new Set([COOLDOWN]);
  const take = (name: string, stat: ItemStat | null): ItemStat[] => {
    if (seen.has(name) || !stat) return [];
    seen.add(name);
    return [stat];
  };
  const stats = (names: string[] | null | undefined): ItemStat[] =>
    (names ?? []).flatMap((name) => take(name, statOf(properties[name])));

  const main = stats(attributes.important_properties);
  for (const { name, localized_name: label } of attributes.important_properties_with_icon ?? []) {
    const property = properties[name];
    // A status has no number: its name is all there is to show.
    const value = property && numberOf(property) ? formatValue(property) : "";
    main.push(...take(name, label && value !== null ? { value, label } : null));
  }
  return {
    text: textParts(attributes.loc_string ?? ""),
    main,
    stats: [...stats(attributes.elevated_properties), ...stats(attributes.properties)],
  };
}

export function itemText(raw: RawItemText): ItemText {
  const properties = raw.properties ?? {};
  return (raw.tooltip_sections ?? []).flatMap((section) => {
    const type = section.section_type;
    const kind: ItemSection["kind"] =
      type === "innate" || type === "active" || type === "passive"
        ? type
        : raw.activation !== "passive"
          ? "active"
          : "passive";
    const attributes = section.section_attributes ?? [];
    const blocks = attributes
      .map((entry) => blockOf(entry, properties))
      .filter((block) => block.text.length || block.main.length || block.stats.length);
    if (!blocks.length) return [];
    const hasCooldown = attributes.some((entry) =>
      [entry.properties, entry.elevated_properties, entry.important_properties].some((list) =>
        list?.includes(COOLDOWN),
      ),
    );
    // Some active items have a cooldown that no list of the API names.
    const cooldown =
      kind === "active" || (kind === "passive" && hasCooldown) ? statOf(properties[COOLDOWN])?.value : undefined;
    return [cooldown ? { kind, cooldown, blocks } : { kind, blocks }];
  });
}

const INLINE = /\{g:citadel_inline_attribute:'(\w+)'\}/g;
/** Texts for a choice, or for an item that changed hands, are not about what the item does. */
const NOT_ABOUT = /_(choice|gift)_desc$/;
const colorOf = (attribute: string): string | undefined => {
  const tone = /Spirit|Tech/.test(attribute)
    ? "spirit"
    : /Weapon|Bullet|Melee|FireRate/.test(attribute)
      ? "weapon"
      : /Heal|Regen|Barrier/.test(attribute)
        ? "vitality"
        : null;
  return Object.keys(COLOR_TONES).find((color) => COLOR_TONES[color] === tone);
};

/**
 * Items of an event reach the API without words. The game has them: "tokens" are its texts, such as
 * "upgrade_snow_shovel_desc" and "SnowRange_label".
 */
export function withGameWords(raw: RawItemText, className: string, tokens: ReadonlyMap<string, string>): RawItemText {
  const properties = Object.fromEntries(
    Object.entries(raw.properties ?? {}).map(([name, property]) => {
      if (!property || property.label) return [name, property];
      const word = (part: string): string | undefined =>
        tokens.get(`${property.loc_token_override || name}_${part}`) ?? tokens.get(`${name}_${part}`);
      const { prefix, postfix } = property;
      return [
        name,
        { ...property, label: word("label"), prefix: prefix || word("prefix"), postfix: postfix || word("postfix") },
      ];
    }),
  );
  const others = [...tokens.keys()].filter(
    (token) =>
      token !== `${className}_desc` &&
      token.startsWith(`${className}_`) &&
      token.endsWith("_desc") &&
      !NOT_ABOUT.test(token),
  );
  const texts = [`${className}_desc`, ...others].flatMap((token) => tokens.get(token) ?? []);
  const filled = (text: string): string =>
    text
      .replace(INLINE, (_, attribute: string) => {
        const label = tokens.get(`InlineAttribute_${attribute}`) ?? "";
        const color = colorOf(attribute);
        const style = color ? `class="inline-attribute-label" style="color: ${color}"` : 'class="highlight"';
        return `<span ${style}>${label}</span>`;
      })
      .replace(/\{s:(\w+)\}/g, (_, name: string) => numberOf(properties[name] ?? {})?.[1] ?? "");
  return {
    ...raw,
    properties,
    tooltip_sections: (raw.tooltip_sections ?? []).map((section) => ({
      ...section,
      section_attributes: (section.section_attributes ?? []).map((entry) => {
        if (section.section_type === "innate" || entry.loc_string) return entry;
        const text = texts.shift();
        return text ? { ...entry, loc_string: filled(text) } : entry;
      }),
    })),
  };
}
