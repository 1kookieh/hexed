import { useEffect, useState } from "react";
import { MIN_NOTABLE_AGAINST } from "../../core/config.ts";
import type { ItemRow } from "../../core/insights.ts";
import type { ItemView } from "../../core/view.ts";
import { bridge, remembered, useAppState, useLoaded } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Choice, Empty, Face, ItemWords, Picture, useItemText } from "../design/ui.tsx";
import { plural, t, times } from "../../core/text.ts";
import { count } from "../format.ts";
import { Filters, ItemTiers } from "./Tiers.tsx";
import "./items.css";

const SLOTS = { all: t("All"), weapon: t("Weapon"), vitality: t("Vitality"), spirit: t("Spirit") };
const SORTS = { used: t("Most used"), name: t("Name"), price: t("Price") };
const PHASE = { early: t("Early game"), mid: t("Mid game"), late: t("Late game"), hyper: t("Hyper Late") };
const EXTREMES = 6;
const LOADING_ROWS = 16;
const VIEWS = { list: t("List"), tiers: t("Tier list"), broker: t("Broker") };
type View = keyof typeof VIEWS;
type Slot = keyof typeof SLOTS;
type Sort = keyof typeof SORTS;
// Kept while another screen is open.
const kept = remembered("items", {
  ...{ search: "", slot: "all" as Slot, sort: "used" as Sort, open: null as number | null },
  view: "list" as View,
});

/** "items-123" opens one item. The search of the header uses it. */
const linked = (): number | null => Number(/^#items-(\d+)$/.exec(location.hash)?.[1]) || null;
const heroesOf = ({ usedBy }: ItemRow): number => new Set(usedBy.map(({ heroId }) => heroId)).size;
const ORDER: Record<Sort, (a: ItemRow, b: ItemRow) => number> = {
  used: (a, b) => heroesOf(b) - heroesOf(a) || a.item.id - b.item.id,
  name: () => 0, // They already come by name.
  price: (a, b) => a.item.price - b.item.price || heroesOf(b) - heroesOf(a) || a.item.id - b.item.id,
};

export function Items() {
  const { data, hasBroker } = useAppState();
  const insights = useLoaded(() => bridge.insights(), data.key, { name: "insights", isFixed: true, about: "insights" });
  const [filter, setFilter] = useState(() => {
    if (linked()) Object.assign(kept, { open: linked(), search: "", slot: "all", view: "list" });
    return { ...kept };
  });
  const change = (next: Partial<typeof kept>): void => setFilter({ ...Object.assign(kept, next) });
  const { search, slot, sort, open } = filter;
  // The event can end while its view is the one that was kept.
  const view = filter.view === "broker" && !hasBroker ? "list" : filter.view;
  const { broker, ...usual } = VIEWS;
  useEffect(() => {
    const follow = (): void => {
      if (linked()) change({ open: linked(), search: "", slot: "all", view: "list" });
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => {
    document.querySelector(".item-list [aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, [open, insights]);
  const wanted = search.trim().toLowerCase();
  const accepts = (item: ItemView): boolean =>
    (slot === "all" || item.slot === slot) && item.name.toLowerCase().includes(wanted);
  const shown = (insights?.items ?? []).filter(({ item }) => accepts(item)).toSorted(ORDER[sort]);
  const row = shown.find(({ item }) => item.id === open) ?? shown[0];
  const kinds = <Choice options={SLOTS} value={slot} onChange={(next) => change({ slot: next })} label={t("Kind")} />;
  const hint = <p className="dim">{t("Try part of the name, or another category.")}</p>;
  const nothing = wanted ? <Empty title={t('No item called "{search}"', { search })}>{hint}</Empty> : hint;
  return (
    <div className="page">
      <header className="heroes-head">
        <h1>{t("Items")}</h1>
        <Choice<View>
          options={hasBroker ? { ...usual, broker } : (usual as typeof VIEWS)}
          value={view}
          onChange={(next) => change({ view: next })}
          label={t("Look")}
        />
        <label className="heroes-find seek">
          <Icon name="search" size={18} />
          <input
            id="item-search"
            type="search"
            placeholder={t("Find an item")}
            aria-label={t("Find an item")}
            value={search}
            onChange={({ target }) => change({ search: target.value })}
          />
        </label>
      </header>
      {view === "list" && (
        <Filters>
          {kinds}
          <Choice options={SORTS} value={sort} onChange={(next) => change({ sort: next })} label={t("Order")} />
        </Filters>
      )}
      {view !== "list" ? (
        <ItemTiers key={view} broker={view === "broker"} accepts={accepts} kinds={kinds} nothing={nothing} />
      ) : insights === undefined ? (
        <Loading />
      ) : insights === null ? (
        <Empty title={t("No data")}>
          <p className="dim">{t("There are too few matches, or Hexed is offline. Try again later.")}</p>
        </Empty>
      ) : insights.items.length === 0 ? (
        <Empty title={t("Loading the items")}>
          <p className="dim">{t("Hexed needs a connection the first time.")}</p>
        </Empty>
      ) : !row ? (
        nothing
      ) : (
        <div className="item-columns">
          <ul className="item-list">
            {shown.map((entry) => (
              <li key={entry.item.id}>
                <button
                  type="button"
                  className={entry.item.slot}
                  aria-pressed={entry === row}
                  onClick={() => {
                    change({ open: entry.item.id });
                    history.replaceState(null, "", `#items-${entry.item.id}`);
                  }}
                >
                  <Picture src={entry.item.image} lazy />
                  <span>
                    <strong>{entry.item.name}</strong>
                    <span>{count(entry.item.price)}</span>
                  </span>
                  <span className="dim">
                    {heroesOf(entry) === 0 ? "" : plural(heroesOf(entry), "1 hero", "{n} heroes")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Detail key={row.item.id} row={row} scope={insights.scope} />
        </div>
      )}
    </div>
  );
}

/** The shape of the list and of the open item. */
const Loading = () => (
  <div className="item-columns" role="status" aria-label={t("Loading the items")}>
    <ul className="item-list">
      {Array.from({ length: LOADING_ROWS }, (_, index) => (
        <li key={index} />
      ))}
    </ul>
    <div className="detail" />
  </div>
);

function Detail({ row, scope }: { row: ItemRow; scope: string | null }) {
  const { heroes } = useAppState();
  const { item, counter, usedBy, against } = row;
  const text = useItemText(item.id);
  const heroOf = (id: number) => heroes.find((hero) => hero.id === id);
  const sorted = against.toSorted((a, b) => b.value - a.value || a.heroId - b.heroId);
  const more = sorted.filter(({ value }) => value >= MIN_NOTABLE_AGAINST).slice(0, EXTREMES);
  const less = sorted
    .filter(({ value }) => value <= -MIN_NOTABLE_AGAINST)
    .slice(-EXTREMES)
    .toReversed();
  return (
    <article className={`detail ${item.slot}`} aria-label={item.name}>
      <Title item={item} />
      {text && text.length > 0 && (
        <section>
          <ItemWords text={text} />
        </section>
      )}
      <section>
        <h3>{t("In the builds of")}</h3>
        {usedBy.length === 0 ? (
          <p className="dim">
            {counter
              ? t("No build uses it today, but it can still show up against some teams.")
              : t("No build uses it today.")}
          </p>
        ) : (
          <ul className="detail-heroes">
            {usedBy.map(({ heroId, style, step }) => {
              const hero = heroOf(heroId);
              return (
                hero && (
                  <li key={`${heroId} ${style}`}>
                    <a href={`#hero-${heroId}`}>
                      <Face hero={hero} size={38} />
                      <span className="dim">{t("{style}, {phase}", { style: t(style), phase: PHASE[step] })}</span>
                    </a>
                  </li>
                )
              );
            })}
          </ul>
        )}
      </section>
      <section>
        <h3>{t("Against each enemy")}</h3>
        <p className="dim">
          {t("How often it is bought against each hero, compared with usual. {scope}", { scope: scope ?? "" })}
        </p>
        {more.length + less.length === 0 ? (
          <p>{t("Bought about as often against everyone.")}</p>
        ) : (
          <div className="detail-against">
            {(
              [
                [t("Bought more"), more],
                [t("Bought less"), less],
              ] as const
            ).map(
              ([title, list]) =>
                list.length > 0 && (
                  <div key={title}>
                    <h4>{title}</h4>
                    <ol>
                      {list.map(({ heroId, ratio, matches }) => {
                        const hero = heroOf(heroId);
                        return (
                          hero && (
                            <li key={heroId} title={plural(matches, "1 match", "{n} matches")}>
                              <Face hero={hero} size={32} />
                              <strong className={ratio < 1 ? "bad" : "good"}>{times(ratio, 2)}</strong>
                            </li>
                          )
                        );
                      })}
                    </ol>
                  </div>
                ),
            )}
          </div>
        )}
      </section>
    </article>
  );
}

const Title = ({ item }: { item: ItemView }) => (
  <header>
    <Picture src={item.image} />
    <div>
      <h2>{item.name}</h2>
      <p>{t("{price} souls, tier {tier} {slot}", { price: item.price, tier: item.tier, slot: SLOTS[item.slot] })}</p>
    </div>
  </header>
);
