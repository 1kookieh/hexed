/** The pieces that every screen uses. */
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { ActionResult } from "../../core/contract.ts";
import { UPGRADE_COSTS } from "../../core/abilities.ts";
import type { SlotType } from "../../core/types.ts";
import type { AbilityView, BuildView, HeroView, ItemView } from "../../core/view.ts";
import { plural, t } from "../../core/text.ts";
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
      type={submit ? "submit" : "button"}
      className={`button ${kind}`}
      title={title}
      onClick={onClick}
      disabled={disabled || busy}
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

/** Ten small bars: how a number compares, before anybody reads it. "at" goes from 0 to 1. */
export function Bars({ at, tone = "hero" }: { at: number; tone?: "hero" | "good" | "bad" | "plain" }) {
  const full = Math.round(Math.min(1, Math.max(0, at)) * 10);
  return (
    <span className={`bars ${tone}`} aria-hidden>
      {Array.from({ length: 10 }, (_, index) => (
        <i key={index} className={index < full ? "full" : ""} />
      ))}
    </span>
  );
}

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

/** A box to choose one hero, or none for all of them. */
export function HeroSelect({
  heroes,
  value,
  onChange,
}: {
  heroes: (HeroView & { art?: { color: string | null } })[];
  value: number | null;
  onChange(heroId: number | null): void;
}) {
  const inside = (hero: (typeof heroes)[number] | undefined): ReactNode => (
    <>
      <span className="hero-mark" style={tint(hero?.art?.color)}>
        {hero ? <Picture src={hero.image} /> : <Icon name="heroes" size={26} />}
      </span>
      <span>{hero?.name ?? t("All heroes")}</span>
    </>
  );
  return (
    <select
      className="hero-select"
      aria-label={t("Hero")}
      value={value ?? ""}
      onChange={({ target }) => onChange(Number(target.value) || null)}
    >
      <button type="button">{inside(heroes.find(({ id }) => id === value))}</button>
      <option value="">{inside(undefined)}</option>
      {heroes.map((hero) => (
        <option key={hero.id} value={hero.id}>
          {inside(hero)}
        </option>
      ))}
    </select>
  );
}

/** An item as a small poster: its picture from edge to edge, and its price in the color of its slot. */
export function ItemCard({ item, index, travel = false }: { item: ItemView; index?: number; travel?: boolean }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const show = (target: Element): void => setAt(target.getBoundingClientRect());
  const style = {
    "--deal": index,
    ...(travel ? { viewTransitionName: `item-${item.id}` } : {}),
  } as CSSProperties;
  return (
    <button
      type="button"
      className={`item ${item.slot} ${item.isAnswer ? "answer" : ""}`}
      style={style}
      onPointerEnter={(event) => show(event.currentTarget)}
      onPointerLeave={() => setAt(null)}
      onFocus={(event) => event.currentTarget.matches(":focus-visible") && show(event.currentTarget)}
      onBlur={() => setAt(null)}
    >
      <Picture src={item.image} className="item-picture" />
      {item.imbue && <span className="item-imbue">{t("On {imbue}", { imbue: item.imbue })}</span>}
      <span className="item-name">
        {item.name}
        <span>{count(item.price)}</span>
      </span>
      {at && <ItemTip item={item} at={at} />}
    </button>
  );
}

function ItemTip({ item, at }: { item: ItemView; at: DOMRect }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // The top layer: no scroll area or neighbour can cut it.
    element.showPopover();
    const { width, height } = element.getBoundingClientRect();
    const above = at.top - height - 8;
    // The text size of Settings scales these lengths once more.
    const scale = Number(getComputedStyle(document.documentElement).zoom) || 1;
    element.style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8)) / scale}px`;
    element.style.top = `${(above > 8 ? above : at.bottom + 8) / scale}px`;
  }, [at]);
  return (
    <span ref={box} popover="manual" role="tooltip" className={`tip ${item.slot}`}>
      <strong>{item.name}</strong>
      <span className="tip-price">
        {t("{price} souls, tier {tier} {slot}", { price: item.price, tier: item.tier, slot: SLOT[item.slot] })}
      </span>
      {item.isAnswer && <span className="tip-tag">{t("For this enemy team")}</span>}
      {item.imbue && <span>{t("Imbue {imbue}.", { imbue: item.imbue })}</span>}
      <span>{item.note}</span>
    </span>
  );
}

/** The whole path, phase by phase, with the options of each phase beside it. */
export function BuildPath({ build, travel = false }: { build: BuildView; travel?: boolean }) {
  let dealt = 0;
  return (
    <div className="path">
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
            {sell.length > 0 && (
              <div className="sell">
                <p>{t("Sell priority")}</p>
                <ol className="items small">
                  {sell.map((item) => (
                    <li key={item.id}>
                      <ItemCard item={item} index={dealt} />
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {options.length > 0 && (
              <div className="options">
                <p>{step === "hyper" ? t("Counters") : t("Options for this phase")}</p>
                <ul className="items small">
                  {options.map((item) => (
                    <li key={item.id}>
                      <ItemCard item={item} index={dealt} />
                    </li>
                  ))}
                </ul>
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

const POINTS = 16;
/**
 * What to take at each level, as a line that travels between the abilities. A tile with the picture opens the ability,
 * and the others grow with their cost: 1, 2 or 5 points.
 */
export function AbilityOrder({ abilities }: { abilities: AbilityView[] }) {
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
                  const cost = [0, ...UPGRADE_COSTS][taken++] ?? 0;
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
        <tfoot>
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
