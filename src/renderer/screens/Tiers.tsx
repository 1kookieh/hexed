/** Tier lists, a way to look at the heroes and at the items. */
import { type ReactNode, useState } from "react";
import type { Patch } from "../../core/contract.ts";
import type { Grade } from "../../core/tiers.ts";
import type { ItemView } from "../../core/view.ts";
import { bridge, morph, remembered, useAppState, useLoaded } from "../bridge.ts";
import { GRADES, GradeMark } from "../design/icons.tsx";
import { Choice, Empty, Picture, tint } from "../design/ui.tsx";
import { compact, count, day, percent, points } from "../format.ts";
import { plural, t } from "../../core/text.ts";
import { RankPicker } from "./Broker.tsx";
import "./tiers.css";

// Kept while another screen is open.
const kept = remembered("tiers", {
  heroId: null as number | null,
  group: "all",
  rank: null as number | null,
  patch: null as number | null,
});

/** Valve names the large patches. The others only have the day they came out. */
function PatchSelect({ value, onChange }: { value: number | null; onChange(patch: number | null): void }) {
  const patches = useLoaded(() => bridge.patches(), "patches", { name: "patches" }) ?? [];
  if (patches.length < 2) return null;
  const [current, ...older] = patches;
  const name = (patch: Patch | undefined): string =>
    patch?.name ?? t("Update of {date}", { date: day((patch?.start ?? 0) * 1000) });
  return (
    <select
      className="field patch-select"
      aria-label={t("Patch")}
      value={value ?? ""}
      onChange={({ target }) => onChange(Number(target.value) || null)}
    >
      <option value="">{t("{patch}, now", { patch: name(current) })}</option>
      {older.map((patch) => (
        <option key={patch.start} value={patch.start}>
          {name(patch)}
        </option>
      ))}
    </select>
  );
}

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
    <p className="dim">{t("Loading the grades.")}</p>
  ) : (
    <Empty title={t("No grades yet")}>
      <p className="dim">{t("There are too few matches, or Hexed is offline. Try again later.")}</p>
    </Empty>
  );

/** "wanted" is what the search of the screen left. */
export function HeroTiers({ wanted }: { wanted: ReadonlySet<number> }) {
  const { heroes, data } = useAppState();
  const [patch, setPatch] = useState(kept.patch);
  const view = useLoaded(() => bridge.tiers({ heroId: null, patch }), `all ${patch} ${data.key}`, {
    name: "hero-tiers",
  });
  const byId = new Map(heroes.map((hero) => [hero.id, hero]));
  const filters = (
    <div className="tier-filters">
      <PatchSelect value={patch} onChange={(next) => morph(() => setPatch((kept.patch = next)))} />
    </div>
  );
  if (!view)
    return (
      <>
        {filters}
        <Nothing view={view} />
      </>
    );
  return (
    <>
      {filters}
      <p className="dim">
        {t("By win rate, with a little more for heroes that many people play. {scope}", { scope: view.scope })}
      </p>
      <Rows strips rows={view.heroes.filter(({ heroId }) => wanted.has(heroId))}>
        {({ heroId, winRate, pick, matches }) => {
          const hero = byId.get(heroId);
          return (
            <li key={heroId} style={tint(hero?.art.color)}>
              <a
                href={`#hero-${heroId}`}
                title={plural(matches, "{amount} match, in {share} of all", "{amount} matches, in {share} of all", {
                  amount: compact(matches),
                  share: percent(pick),
                })}
              >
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
      aria-label={t("Hero")}
      value={value ?? ""}
      onChange={({ target }) => onChange(Number(target.value) || null)}
    >
      <option value="">{t("All heroes")}</option>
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
  const { heroId, group, patch } = chosen;
  const rank = chosen.rank ?? settings.minBadge;
  const list = useLoaded(
    async () => {
      if (!broker) {
        const view = await bridge.tiers({ heroId, patch });
        const groups = view?.items.map(({ price, rows }): ItemGroup => ({
          key: String(price),
          name: count(price),
          rows: rows.map((row) => ({ ...row, result: t("{change} to win", { change: points(row.power) }) })),
        }));
        return view && groups ? { scope: view.scope, groups } : null;
      }
      const view = await bridge.broker({ heroId, minBadge: rank });
      const groups = view?.tiers.map(({ tier, offers }): ItemGroup => ({
        key: String(tier),
        name: t("Tier {tier}", { tier }),
        rows: offers
          .toSorted((a, b) => b.lift - a.lift || a.item.id - b.item.id)
          .map((row) => ({ ...row, pick: row.share, result: t("{rate} won", { rate: percent(row.winRate) }) })),
      }));
      return view && groups ? { scope: view.scope, groups } : null;
    },
    `${broker} ${heroId} ${broker ? rank : patch} ${data.key}`,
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
        {!broker && <PatchSelect value={patch} onChange={(next) => change({ patch: next })} />}
        {/* Numbers as keys would jump in front of "all", so the keys here are words. */}
        <Choice
          label={broker ? t("Tier") : t("Price")}
          options={Object.fromEntries([["all", t("All")], ...groups.map(({ key, name }) => [`g${key}`, name])])}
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
              ? t(
                  "By win rate and picks against the other items of the same tier. The share is part of what was picked, not of what was offered.",
                )
              : t("By what one purchase adds to the chance to win, against items of the same price.")}{" "}
            {list.scope}
          </p>
          <Rows rows={rows}>
            {({ item, pick, matches, result }) => {
              const inside = (
                <>
                  <Picture src={item.image} />
                  <strong>{item.name}</strong>
                  <span>
                    <b>{percent(pick)}</b> {broker ? t("picked") : t("buy it")}
                  </span>
                  <span>{result}</span>
                </>
              );
              return (
                <li
                  key={item.id}
                  className={`tier-item ${item.slot}`}
                  title={plural(matches, "1 match", "{n} matches")}
                >
                  {broker ? <div>{inside}</div> : <a href={`#items-${item.id}`}>{inside}</a>}
                </li>
              );
            }}
          </Rows>
          {ungraded > 0 && (
            <p className="dim">
              {plural(ungraded, "1 item has too few picks for a grade.", "{n} items have too few picks for a grade.")}
            </p>
          )}
        </>
      )}
    </>
  );
}
