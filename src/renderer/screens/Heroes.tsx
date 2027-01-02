import { useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import { plural, spoken, t } from "../../core/text.ts";
import { bridge, morph, remembered, useAppState } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Tag } from "../design/Marks.tsx";
import { Choice, Empty, Face, Picture, Source, tint } from "../design/ui.tsx";
import { compact, percent, styleNames } from "../format.ts";
import { ModeTabs, useCast, useMode } from "./Modes.tsx";
import { HeroRows, HeroTiers, Nothing } from "./Tiers.tsx";
import "./heroes.css";

const trendScore = ({ styles, numbers }: HeroRow): number => {
  const best = styles.reduce((top, { mark }) => {
    if (!mark) return top;
    if (mark.kind === "fire") return Math.max(top, 300 + (mark.rise.now - mark.rise.before) * 100);
    if (mark.kind === "new") return Math.max(top, 200 + (mark.rise.now - mark.rise.before) * 100);
    if (mark.kind === "meta") return Math.max(top, 100 - mark.place);
    return top;
  }, 0);
  return best + (numbers?.winRate ?? 0);
};

const SORTS = {
  name: { label: t("Name"), by: (a: HeroRow, b: HeroRow) => a.name.localeCompare(b.name, spoken().locale) },
  wins: {
    label: t("Win rate"),
    by: (a: HeroRow, b: HeroRow) => (b.numbers?.winRate ?? 0) - (a.numbers?.winRate ?? 0) || a.id - b.id,
  },
  pick: {
    label: t("Most played"),
    by: (a: HeroRow, b: HeroRow) => (b.numbers?.pick ?? 0) - (a.numbers?.pick ?? 0) || a.id - b.id,
  },
  trending: {
    label: t("Trending"),
    by: (a: HeroRow, b: HeroRow) => trendScore(b) - trendScore(a) || a.id - b.id,
  },
  last: {
    label: t("Your last played"),
    by: (a: HeroRow, b: HeroRow) =>
      (b.lastMatchAt ?? 0) - (a.lastMatchAt ?? 0) || a.name.localeCompare(b.name, spoken().locale),
  },
};
const LABELS = Object.fromEntries(Object.entries(SORTS).map(([key, { label }]) => [key, label])) as Record<
  keyof typeof SORTS,
  string
>;
const BASE = {
  installed: "",
  waiting: "", // Every card would say the same.
  preparing: t("Installing"),
  off: t("Not in the game"),
  none: t("No build yet"),
} as const;
// Kept while the hero page is open.
const kept = remembered("heroes", { search: "", sort: "pick" as keyof typeof SORTS, tiers: false });
const LOOKS = { cards: t("Cards"), table: t("Table"), tiers: t("Tier list") };
type Look = keyof typeof LOOKS;

export function Heroes() {
  const { loaded } = useAppState();
  const { isBrawl, ...tabs } = useMode();
  const { heroes, scope, view } = useCast(isBrawl);
  const [search, setSearch] = useState(kept.search);
  const [sort, setSort] = useState(kept.sort);
  const { heroesTable } = useAppState().settings;
  const [look, setLook] = useState<Look>(kept.tiers ? "tiers" : heroesTable ? "table" : "cards");
  const wanted = search.trim().toLowerCase();
  const shown = heroes
    .filter(({ name, styles }) =>
      [name, ...styles.map((style) => t(style.name))].some((text) => text.toLowerCase().includes(wanted)),
    )
    .toSorted(SORTS[sort].by);
  const nothing = (
    <Empty title={loaded ? t('No hero called "{search}"', { search }) : t("Loading the heroes")}>
      <p className="dim">
        {loaded ? t("Try part of a name, or a style like gun.") : t("Hexed needs a connection the first time.")}
      </p>
    </Empty>
  );
  return (
    <div className="page">
      <header className="heroes-head">
        <h1>{t("Heroes")}</h1>
        <ModeTabs {...tabs} label={t("Mode")} />
        <Choice<Look>
          options={LOOKS}
          value={look}
          onChange={(key) => {
            kept.tiers = key === "tiers";
            if (!kept.tiers) void bridge.act({ type: "settings", settings: { heroesTable: key === "table" } });
            morph(() => setLook(key));
          }}
          label={t("Look")}
        />
        <label className="heroes-find seek">
          <Icon name="search" size={18} />
          <input
            id="hero-search"
            type="search"
            placeholder={t("Name or style")}
            aria-label={t("Find a hero or a style")}
            value={search}
            onChange={({ target }) => setSearch((kept.search = target.value))}
          />
        </label>
      </header>
      {(isBrawl || look !== "tiers") && (
        <div className="filters">
          {look !== "tiers" && (
            <Choice
              options={LABELS}
              value={sort}
              onChange={(key) => morph(() => setSort((kept.sort = key)))}
              label={t("Order")}
            />
          )}
          <Source scope={scope} hasRank={!isBrawl} />
        </div>
      )}
      {look === "tiers" && !isBrawl ? (
        <HeroTiers wanted={new Set(shown.map(({ id }) => id))} nothing={nothing} />
      ) : look === "tiers" ? (
        <HeroRows view={view} wanted={new Set(shown.map(({ id }) => id))} nothing={nothing} />
      ) : isBrawl && !view ? (
        <Nothing view={view} />
      ) : shown.length === 0 ? (
        nothing
      ) : look === "table" ? (
        <Table heroes={shown} all={heroes} hasBuilds={!isBrawl} />
      ) : (
        <ul className="cast">
          {shown.map((hero) => (
            <li key={hero.id} style={{ viewTransitionName: `cast-${hero.id}` }}>
              <a href={`#hero-${hero.id}`} className={`cast-card ${hero.base}`} style={tint(hero.art.color)}>
                <Picture src={hero.art.card ?? hero.image} />
                <span className="cast-text">
                  <Marks hero={hero} />
                  <strong>{hero.name}</strong>
                  <span>
                    {hero.numbers ? (
                      <>
                        <b>{percent(hero.numbers.winRate)}</b>
                        {/* "93.3K" takes the plural of a thousand, which is not the one of 93,341 in Russian. */}
                        {plural(Math.min(hero.numbers.matches, 1000), "{amount} match", "{amount} matches", {
                          amount: compact(hero.numbers.matches),
                        })}
                      </>
                    ) : (
                      <span className="dim">{t("No data")}</span>
                    )}
                  </span>
                  {!isBrawl && <span>{BASE[hero.base] || styleNames(hero.styles).join(", ")}</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The builds of a hero that stand out, one of each kind at most. */
function Marks({ hero }: { hero: HeroRow }) {
  const found = new Map(
    hero.styles.toReversed().flatMap(({ name, mark }) => (mark ? [[mark.kind, { name, mark }]] : [])),
  );
  return (["new", "fire", "meta"] as const).map((kind) => {
    const one = found.get(kind);
    return one && <Tag key={kind} mark={one.mark} of={t(one.name)} />;
  });
}

/** The same heroes as numbers. Each bar goes from the lowest hero to the highest one. */
function Table({ heroes, all, hasBuilds }: { heroes: HeroRow[]; all: HeroRow[]; hasBuilds: boolean }) {
  const place = (value: number, key: "winRate" | "pick"): number => {
    const values = all.flatMap(({ numbers }) => numbers?.[key] ?? []);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return high > low ? 0.1 + (0.9 * (value - low)) / (high - low) : 1;
  };
  return (
    <table className="hero-table">
      <thead>
        <tr>
          <th scope="col">{t("Hero")}</th>
          {hasBuilds && <th scope="col">{t("Builds")}</th>}
          <th scope="col">{t("Win rate")}</th>
          <th scope="col">{t("Picked in")}</th>
          <th scope="col">{t("Matches")}</th>
        </tr>
      </thead>
      <tbody>
        {heroes.map((hero) => (
          <tr key={hero.id} style={tint(hero.art.color)}>
            <th scope="row">
              <a href={`#hero-${hero.id}`}>
                <Face hero={hero} size={48} />
                <div className="marks">
                  <Marks hero={hero} />
                </div>
              </a>
            </th>
            {hasBuilds && <td className="builds">{styleNames(hero.styles).join(", ") || BASE[hero.base]}</td>}
            {hero.numbers ? (
              <>
                <td className="wins">
                  <strong>{percent(hero.numbers.winRate)}</strong>
                  <Meter at={place(hero.numbers.winRate, "winRate")} />
                </td>
                <td className="picks">
                  <strong>{percent(hero.numbers.pick, 0)}</strong>
                  <Meter at={place(hero.numbers.pick, "pick")} />
                </td>
                <td>{compact(hero.numbers.matches)}</td>
              </>
            ) : (
              <td colSpan={3}>{t("No data")}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How a number compares with the others of its column, from 0 to 1. */
const Meter = ({ at }: { at: number }) => (
  <span className="meter" aria-hidden>
    <i style={{ width: `${at * 100}%` }} />
  </span>
);
