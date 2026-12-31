/** The pieces that every screen uses. */
import {
  type CSSProperties,
  type FocusEvent,
  Fragment,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ActionResult } from "../../core/contract.ts";
import { UPGRADE_COSTS } from "../../core/abilities.ts";
import type { SlotType } from "../../core/types.ts";
import type { AbilityView, BuildView, HeroView, ItemView } from "../../core/view.ts";
import { plural, t } from "../../core/text.ts";
import type { ItemStat, ItemText } from "../../core/itemText.ts";
import { bridge, useAppState, useChoice, useLoaded } from "../bridge.ts";
import { count, picture } from "../format.ts";
import { Icon, type IconName } from "./icons.tsx";

const SLOT: Record<SlotType, string> = { weapon: t("Weapon"), vitality: t("Vitality"), spirit: t("Spirit") };

/** A picture that leaves its space empty instead of a broken icon when the network fails. */
export function Picture({ src, className, lazy }: { src: string | null; className?: string; lazy?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <span className={className} />;
  return (
    <img
      className={className}
      src={picture(src)}
      loading={lazy ? "lazy" : undefined}
      alt=""
      draggable={false}
      onError={() => setFailed(src)}
    />
  );
}

/** Portrait of a hero. The name is always there for a screen reader, and on screen unless "bare". */
export function Face({ hero, bare = false, size = 40 }: { hero: HeroView; bare?: boolean; size?: number }) {
  return (
    <span className="face" title={bare ? hero.name : undefined}>
      <span className="face-frame" style={{ width: size, height: size }}>
        <Picture src={hero.image} />
      </span>
      <span className={bare ? "hidden" : "face-name"}>{hero.name}</span>
    </span>
  );
}

export function Button({
  children,
  onClick,
  kind = "plain",
  icon,
  busy = false,
  disabled = false,
  title,
  submit = false,
}: {
  children: ReactNode;
  onClick?(): void;
  /** One "main" button per screen. */
  kind?: "main" | "plain" | "quiet";
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  title?: string | undefined;
  submit?: boolean;
}) {
  return (
    <button
      type={submit && !busy ? "submit" : "button"}
      className={`button ${kind}`}
      title={title}
      // A disabled button would lose the keyboard focus while the action runs.
      onClick={busy ? undefined : onClick}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

/** What an action answered, next to the button that started it. */
export function Answer({ result }: { result: ActionResult | null }) {
  return (
    <span role="status" className={`answer ${result && !result.ok ? "bad" : ""}`}>
      {result?.text}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange(on: boolean): void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className="switch"
      onClick={() => onChange(!on)}
    >
      <span />
    </button>
  );
}

/** The color of a hero for everything inside. */
export const tint = (color: string | null | undefined): CSSProperties =>
  (color ? { "--raw": color } : {}) as CSSProperties;

/** Buttons where exactly one is on. */
export function Choice<Key extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Record<Key, string>;
  value: Key;
  onChange(key: Key): void;
  label: string;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {(Object.keys(options) as Key[]).map((key) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {options[key]}
        </button>
      ))}
    </div>
  );
}

interface Pictured {
  value: number | null;
  name: string;
  mark: ReactNode;
}

/** A box to choose one of a few things that have a picture. */
function PictureSelect({
  label,
  className = "",
  options,
  value,
  onChange,
}: {
  label: string;
  className?: string;
  options: Pictured[];
  value: number | null;
  onChange(value: number | null): void;
}) {
  const inside = (option: Pictured | undefined): ReactNode => (
    <>
      {option?.mark}
      <span>{option?.name}</span>
    </>
  );
  return (
    <select
      className={`picture-select ${className}`}
      aria-label={label}
      value={value ?? ""}
      onChange={({ target }) => onChange(Number(target.value) || null)}
    >
      <button type="button">{inside(options.find((option) => option.value === value) ?? options[0])}</button>
      {options.map((option) => (
        <option key={option.value} value={option.value ?? ""}>
          {inside(option)}
        </option>
      ))}
    </select>
  );
}

/** One hero, or none for all of them. */
export function HeroSelect({
  heroes,
  value,
  onChange,
}: {
  heroes: (HeroView & { art?: { color: string | null } })[];
  value: number | null;
  onChange(heroId: number | null): void;
}) {
  const all = {
    value: null,
    name: t("All heroes"),
    mark: (
      <span className="hero-mark">
        <Icon name="heroes" size={26} />
      </span>
    ),
  };
  const options = heroes.map(({ id, name, image, art }) => ({
    value: id,
    name,
    mark: (
      <span className="hero-mark" style={tint(art?.color)}>
        <Picture src={image} />
      </span>
    ),
  }));
  return <PictureSelect label={t("Hero")} options={[all, ...options]} value={value} onChange={onChange} />;
}

/** One rank and every one above it. */
export function RankSelect({ value, onChange }: { value: number; onChange(badge: number): void }) {
  const options = useAppState().ranks.map(({ badge, name, image }) => ({
    value: badge,
    name,
    mark: <Picture src={image} className="rank-mark" />,
  }));
  if (options.length === 0) return null; // The app has just opened, and the ranks are on their way.
  return (
    <PictureSelect
      label={t("Minimum rank")}
      className="rank-select"
      options={options}
      value={value}
      onChange={(badge) => badge && onChange(badge)}
    />
  );
}

/** The rank of the app: the one of the numbers on every screen, and of the builds in the game. */
export function OwnRank() {
  const { value, choose } = useChoice(useAppState().settings.minBadge, (minBadge) => ({
    type: "settings",
    settings: { minBadge },
  }));
  return <RankSelect value={value} onChange={choose} />;
}

/**
 * Where the numbers of a screen come from: their days, and the box that chooses their rank. "scope" also names the rank
 * when it is not the chosen one. A screen with a rank of its own gives its box, and numbers of all ranks have none.
 */
export function Source({
  scope,
  isOld = false,
  hasRank = true,
  children,
}: {
  scope: string | null | undefined;
  hasRank?: boolean;
  /** The days of other numbers, which only keep their place while the new ones load. */
  isOld?: boolean;
  children?: ReactNode;
}) {
  const { rankChange } = useAppState();
  const change = children || !hasRank ? null : rankChange;
  return (
    <div className="source">
      <p className={isOld && !change ? "old" : undefined} role="status">
        {change ?? scope}
      </p>
      {children || (hasRank && <OwnRank />)}
    </div>
  );
}

/** An item as a small poster: its picture from edge to edge, and its price in the color of its slot. */
export function ItemCard({ item, index, travel = false }: { item: ItemView; index?: number; travel?: boolean }) {
  const { on, tip } = useItemTip(item);
  const style = {
    "--deal": index,
    ...(travel ? { viewTransitionName: `item-${item.id}` } : {}),
  } as CSSProperties;
  return (
    <button type="button" className={`item ${item.slot} ${item.isAnswer ? "answer" : ""}`} style={style} {...on}>
      <Picture src={item.image} className="item-picture" />
      {item.imbue && <span className="item-imbue">{t("On {imbue}", { imbue: item.imbue })}</span>}
      <span className="item-name">
        {item.name}
        <span>{count(item.price)}</span>
      </span>
      {tip}
    </button>
  );
}

/** Shows what an item does while the pointer or the keyboard is on it: "on" goes on the element, "tip" inside it. */
export function useItemTip(item: ItemView, note = item.note) {
  const [at, setAt] = useState<Element | null>(null);
  return {
    on: {
      onPointerEnter: (event: PointerEvent) => setAt(event.currentTarget),
      onPointerLeave: () => setAt(null),
      onFocus: (event: FocusEvent) => {
        if (event.currentTarget.matches(":focus-visible")) setAt(event.currentTarget);
      },
      onBlur: () => setAt(null),
    },
    tip: at && <ItemTip item={item} note={note} at={at} />,
  };
}

/** Room between the tip, its item and the edges of the window. */
const TIP_GAP = 8;

function ItemTip({ item, note, at }: { item: ItemView; note: string; at: Element }) {
  const box = useRef<HTMLSpanElement>(null);
  const text = useItemText(item.id);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // The top layer: no scroll area or neighbour can cut it.
    if (!element.matches(":popover-open")) element.showPopover();
    element.classList.remove("wide");
    // In a small window the longest texts need more room to the side.
    element.classList.toggle("wide", element.getBoundingClientRect().height > innerHeight - 2 * TIP_GAP);
    const place = (): void => {
      const [{ width, height }, item] = [element.getBoundingClientRect(), at.getBoundingClientRect()];
      const [right, bottom] = [innerWidth - width - TIP_GAP, innerHeight - height - TIP_GAP];
      let [left, top] = [Math.min(item.left, right), item.top - height - TIP_GAP];
      if (top < TIP_GAP) top = item.bottom + TIP_GAP;
      if (top > bottom) {
        // Too tall for above and below: beside the item. Only a tip in two columns has to cover it.
        const after = item.right + TIP_GAP;
        left = after <= right ? after : item.left - width - TIP_GAP;
        top = Math.min(item.top, bottom);
      }
      // The text size of Settings scales these lengths once more.
      const scale = Number(getComputedStyle(document.documentElement).zoom) || 1;
      element.style.left = `${Math.max(TIP_GAP, left) / scale}px`;
      element.style.top = `${Math.max(TIP_GAP, top) / scale}px`;
    };
    place();
    // With the keyboard, the item can move away from its tip.
    addEventListener("scroll", place, true);
    return () => removeEventListener("scroll", place, true);
  }, [at, text]);
  return (
    <span ref={box} popover="manual" role="tooltip" className={`tip ${item.slot}`}>
      <strong className="tip-name">{item.name}</strong>
      <span className="tip-price">
        {item.price > 0
          ? t("{price} souls, tier {tier} {slot}", { price: item.price, tier: item.tier, slot: SLOT[item.slot] })
          : t("Legendary, {slot}", { slot: SLOT[item.slot] })}
      </span>
      {item.isAnswer && <span className="tip-tag">{t("For this enemy team")}</span>}
      {item.imbue && <span>{t("Imbue {imbue}.", { imbue: item.imbue })}</span>}
      {text && <ItemWords text={text} />}
      {note && <span className="tip-note">{note}</span>}
    </span>
  );
}

/** What an item does, or undefined while nobody knows. */
export function useItemText(id: number): ItemText | undefined {
  const { data, folders, hasBroker } = useAppState();
  // The words of the Broker items come from the folder of the game.
  const key = `${data.at} ${folders.game} ${hasBroker}`;
  return useLoaded(() => bridge.itemTexts(), key, { name: "item-texts", isFixed: true })?.[id];
}

/** The description of an item as in the shop of the game. Only spans, because a tip can be inside a button. */
export function ItemWords({ text }: { text: ItemText }) {
  const lines = (stats: ItemStat[], className: string): ReactNode =>
    stats.length > 0 && (
      <span className={className}>
        {stats.map(({ value, label }) => (
          <span key={label}>
            <b>{value}</b> {label}
          </span>
        ))}
      </span>
    );
  return (
    <span className="words">
      {text.map(({ kind, cooldown, blocks }, place) => (
        <span key={place} className={`words-${kind}`}>
          {kind !== "innate" && (
            <span className="words-kind">
              {kind === "active" ? t("Active") : t("Passive")}
              {cooldown && <span>{t("{time} cooldown", { time: cooldown })}</span>}
            </span>
          )}
          {blocks.map((block, row) => (
            <Fragment key={row}>
              {block.text.length > 0 && (
                <span className="words-text">
                  {block.text.map((part, index) => (
                    <span key={index} className={part.tone && `tone-${part.tone}`}>
                      {part.text}
                    </span>
                  ))}
                </span>
              )}
              {lines(block.main, "words-main")}
              {lines(block.stats, "words-stats")}
            </Fragment>
          ))}
        </span>
      ))}
    </span>
  );
}

/** Fewer columns than this make the cards of a short build too large, and more make the names too narrow. */
const COLUMNS = { min: 8, max: 12 };

/** The whole path, phase by phase, with the options of each phase and what to sell under it. */
export function BuildPath({ build, travel = false }: { build: BuildView; travel?: boolean }) {
  let dealt = 0;
  const longest = Math.max(...build.steps.map(({ items }) => items.length));
  const columns = Math.min(COLUMNS.max, Math.max(COLUMNS.min, longest));
  return (
    <div className="path" style={{ "--columns": columns } as CSSProperties}>
      {build.steps.map(({ step, title, text, items, options, sell }) =>
        items.length + options.length === 0 ? null : (
          <section key={step} className="phase">
            <header>
              <h3>{title}</h3>
              <p>{text}</p>
            </header>
            <ol className="items">
              {items.map((item) => (
                <li key={item.id}>
                  <ItemCard item={item} index={dealt++} travel={travel} />
                </li>
              ))}
            </ol>
            {options.length + sell.length > 0 && (
              <div className="phase-more">
                <Row
                  name={step === "hyper" ? t("Counters") : t("Options for this phase")}
                  items={options}
                  deal={dealt}
                />
                <Row name={t("Sell priority")} items={sell} deal={dealt} />
              </div>
            )}
          </section>
        ),
      )}
      {build.situational.length > 0 && (
        <section className="phase">
          <header>
            <h3>{t("Any time")}</h3>
            <p>{t("Auto-buy skips these.")}</p>
          </header>
          <ul className="items small">
            {build.situational.map((item) => (
              <li key={item.id}>
                <ItemCard item={item} index={dealt} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Row({ name, items, deal }: { name: string; items: ItemView[]; deal: number }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p>{name}</p>
      <ol className="items small">
        {items.map((item) => (
          <li key={item.id}>
            <ItemCard item={item} index={deal} />
          </li>
        ))}
      </ol>
    </div>
  );
}

const POINTS = 16;
/**
 * What to take at each level, as a line that travels between the abilities. A tile with the picture opens the ability,
 * and the others grow with their cost: 1, 2 or 5 points. In Street Brawl all are open from the start.
 */
export function AbilityOrder({ abilities, areOpen = false }: { abilities: AbilityView[]; areOpen?: boolean }) {
  const rows = [...new Map(abilities.map((ability) => [ability.id, ability])).values()].sort((a, b) => a.slot - b.slot);
  const row = (id: number): number => rows.findIndex((ability) => ability.id === id);
  const line = abilities.map(({ id }, index) => `${index ? "L" : "M"}${index + 0.5} ${row(id) + 0.5}`).join("");
  return (
    <div className="abilities">
      <svg viewBox={`0 0 ${POINTS} ${rows.length}`} preserveAspectRatio="none" aria-hidden>
        <path d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <table>
        <tbody>
          {rows.map((ability) => {
            let taken = 0;
            const last = abilities.findLastIndex(({ id }) => id === ability.id);
            const full = abilities[last]?.level;
            return (
              <tr key={ability.id}>
                <th scope="row">
                  <span className="ability">
                    <Picture src={ability.image} />
                    {ability.slot > 0 && <kbd>{ability.slot}</kbd>}
                  </span>
                  <span>
                    {ability.name}
                    <small>{full ? t("Full at level {level}", { level: full }) : ""}</small>
                  </span>
                </th>
                {abilities.map(({ id, level }, index) => {
                  if (id !== ability.id) return <td key={index} />;
                  const cost = [...(areOpen ? [] : [0]), ...UPGRADE_COSTS][taken++] ?? 0;
                  const what = !cost ? t("unlock") : plural(cost, "upgrade for {n} point", "upgrade for {n} points");
                  const text = level ? t("Level {level}: {what}", { level, what }) : what;
                  return (
                    <td key={index} title={text}>
                      <span className={`point cost-${cost}`} style={{ "--deal": index } as CSSProperties}>
                        {cost || <Picture src={ability.image} />}
                      </span>
                      <span className="hidden">{text}</span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        <tfoot hidden={!abilities.some(({ level }) => level)}>
          <tr>
            <th scope="row">{t("Level")}</th>
            {abilities.map(({ level }, index) => (
              <td key={index}>{level}</td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
