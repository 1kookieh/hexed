/** Tier lists, a way to look at the heroes and at the items. */
import { type ReactNode, useState } from "react";
import type { Grade } from "../../core/tiers.ts";
import type { ItemView } from "../../core/view.ts";
import { bridge, morph, useAppState, useLoaded } from "../bridge.ts";
import { GRADES, GradeMark } from "../design/icons.tsx";
import { Choice, Empty, Picture, tint } from "../design/ui.tsx";
import { compact, count, percent, points } from "../format.ts";
import { RankPicker } from "./Broker.tsx";
import "./tiers.css";

// Kept while another screen is open.
const kept = { heroId: null as number | null, group: "all", rank: null as number | null };

/** One line for each letter. A letter that nobody got stays away. */
function Rows<Row extends { grade: Grade | null }>({
  rows,
  strips = false,
  children,
}: {
  rows: Row[];
  strips?: boolean;
  children(row: Row): ReactNode;
}) {
  return (
    <div className="tier-rows">
      {GRADES.map((letter) => {
        const own = rows.filter(({ grade }) => grade === letter);
        return (
          own.length > 0 && (
            <section key={letter} className={`tier-row grade-${letter}`}>
              <h2>
                <GradeMark grade={letter} height={letter === "S" ? 92 : 72} />
              </h2>
              <ul className={strips ? "strips" : undefined}>{own.map(children)}</ul>
            </section>
          )
        );
      })}
    </div>
  );
}

const Nothing = ({ view }: { view: null | undefined }) =>
  view === undefined ? (
    <p className="dim">Loading the grades.</p>
  ) : (
    <Empty title="No grades yet">
      <p className="dim">There are too few matches, or Hexed is offline. Try again later.</p>
    </Empty>
  );

/** "wanted" is what the search of the screen left. */
export function HeroTiers({ wanted }: { wanted: ReadonlySet<number> }) {
  const { heroes, data } = useAppState();
  const view = useLoaded(() => bridge.tiers({ heroId: null }), `all ${data.key}`, { name: "hero-tiers" });
  if (!view) return <Nothing view={view} />;
  const byId = new Map(heroes.map((hero) => [hero.id, hero]));
  return (
    <>
      <p className="dim">By win rate, with a little more for heroes that many people play. {view.scope}</p>
      <Rows strips rows={view.heroes.filter(({ heroId }) => wanted.has(heroId))}>
        {({ heroId, winRate, pick, matches }) => {
          const hero = byId.get(heroId);
          return (
            <li key={heroId} style={tint(hero?.art.color)}>
              <a href={`#hero-${heroId}`} title={`${compact(matches)} matches, in ${percent(pick)} of all`}>
                <Picture src={hero?.art.card ?? hero?.image ?? null} />
                <span>
                  <strong>{hero?.name}</strong>
                  <span>
                    <b>{percent(winRate)}</b>
                  </span>
                </span>
              </a>
            </li>
          );
        }}
      </Rows>
    </>
  );
}

function HeroSelect({ value, onChange }: { value: number | null; onChange(heroId: number | null): void }) {
  const { heroes } = useAppState();
  return (
    <select
      className="field"
      aria-label="Hero"
      value={value ?? ""}
      onChange={({ target }) => onChange(Number(target.value) || null)}
    >
      <option value="">All heroes</option>
      {heroes.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

interface ItemGroup {
  key: string;
  name: string;
  rows: { item: ItemView; grade: Grade | null; pick: number; matches: number; result: string }[];
}

/** Items of the shop, or the ones of the Broker. "accepts" is the search and the kind of the screen. */
export function ItemTiers({ broker, accepts }: { broker: boolean; accepts(item: ItemView): boolean }) {
  const { settings, data } = useAppState();
  const [chosen, setChosen] = useState({ ...kept });
  const change = (next: Partial<typeof kept>): void => morph(() => setChosen({ ...Object.assign(kept, next) }));
  const { heroId, group } = chosen;
  const rank = chosen.rank ?? settings.minBadge;
  const list = useLoaded(
    async () => {
      if (!broker) {
        const view = await bridge.tiers({ heroId });
        const groups = view?.items.map(({ price, rows }): ItemGroup => ({
          key: String(price),
          name: count(price),
          rows: rows.map((row) => ({ ...row, result: `${points(row.power)} to win` })),
        }));
        return view && groups ? { scope: view.scope, groups } : null;
      }
      const view = await bridge.broker({ heroId, minBadge: rank });
      const groups = view?.tiers.map(({ tier, offers }): ItemGroup => ({
        key: String(tier),
        name: `Tier ${tier}`,
        rows: offers
          .toSorted((a, b) => b.lift - a.lift || a.item.id - b.item.id)
          .map((row) => ({ ...row, pick: row.share, result: `${percent(row.winRate)} won` })),
      }));
      return view && groups ? { scope: view.scope, groups } : null;
    },
    `${broker} ${heroId} ${broker ? rank : ""} ${data.key}`,
    { name: broker ? "broker-tiers" : "item-tiers" },
  );
  const groups = list?.groups ?? [];
  const isOne = groups.some(({ key }) => key === group);
  const rows = groups
    .filter(({ key }) => !isOne || key === group)
    .flatMap((entry) => entry.rows.filter(({ item }) => accepts(item)));
  const ungraded = rows.filter(({ grade }) => !grade).length;
  return (
    <>
      <div className="tier-filters">
        <HeroSelect value={heroId} onChange={(next) => change({ heroId: next })} />
        {/* Numbers as keys would jump in front of "all", so the keys here are words. */}
        <Choice
          label={broker ? "Tier" : "Price"}
          options={Object.fromEntries([["all", "All"], ...groups.map(({ key, name }) => [`g${key}`, name])])}
          value={isOne ? `g${group}` : "all"}
          onChange={(key) => change({ group: key.replace(/^g/, "") })}
        />
      </div>
      {broker && <RankPicker value={rank} onChange={(badge) => change({ rank: badge })} />}
      {!list ? (
        <Nothing view={list} />
      ) : (
        <>
          <p className="dim">
            {broker
              ? "By win rate against the other picks of the same tier. The share is part of what was picked, not of what was offered."
              : "By what one purchase adds to the chance to win, against items of the same price."}{" "}
            {list.scope}
          </p>
          <Rows rows={rows}>
            {({ item, pick, matches, result }) => {
              const inside = (
                <>
                  <Picture src={item.image} />
                  <strong>{item.name}</strong>
                  <span>
                    <b>{percent(pick)}</b> {broker ? "picked" : "buy it"}
                  </span>
                  <span>{result}</span>
                </>
              );
              return (
                <li key={item.id} className={`tier-item ${item.slot}`} title={`${count(matches)} matches`}>
                  {broker ? <div>{inside}</div> : <a href={`#items-${item.id}`}>{inside}</a>}
                </li>
              );
            }}
          </Rows>
          {ungraded > 0 && (
            <p className="dim">
              {ungraded} {ungraded === 1 ? "item has" : "items have"} too few picks for a grade.
            </p>
          )}
        </>
      )}
    </>
  );
}
