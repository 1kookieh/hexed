import { useState } from "react";
import type { HeroRow } from "../../core/contract.ts";
import { bridge, morph, useAppState } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { Bars, Choice, Empty, Face, Picture, tint } from "../design/ui.tsx";
import { compact, percent } from "../format.ts";
import { HeroTiers } from "./Tiers.tsx";
import "./heroes.css";

const SORTS = {
  name: { label: "Name", by: (a: HeroRow, b: HeroRow) => a.name.localeCompare(b.name, "en") },
  wins: {
    label: "Win rate",
    by: (a: HeroRow, b: HeroRow) => (b.numbers?.winRate ?? 0) - (a.numbers?.winRate ?? 0) || a.id - b.id,
  },
  pick: {
    label: "Most played",
    by: (a: HeroRow, b: HeroRow) => (b.numbers?.pick ?? 0) - (a.numbers?.pick ?? 0) || a.id - b.id,
  },
  last: {
    label: "Your last played",
    by: (a: HeroRow, b: HeroRow) => (b.lastMatchAt ?? 0) - (a.lastMatchAt ?? 0) || a.name.localeCompare(b.name, "en"),
  },
};
const LABELS = Object.fromEntries(Object.entries(SORTS).map(([key, { label }]) => [key, label])) as Record<
  keyof typeof SORTS,
  string
>;
const BASE = {
  installed: "",
  waiting: "Installs when Deadlock closes",
  preparing: "Installing",
  off: "Not in the game",
  none: "No build yet",
} as const;
// Kept while the hero page is open.
const kept = { search: "", sort: "pick" as keyof typeof SORTS, tiers: false };
const LOOKS = { cards: "Cards", table: "Table", tiers: "Tier list" };
type Look = keyof typeof LOOKS;

export function Heroes() {
  const { heroes, loaded, data } = useAppState();
  const [search, setSearch] = useState(kept.search);
  const [sort, setSort] = useState(kept.sort);
  const { heroesTable } = useAppState().settings;
  const [look, setLook] = useState<Look>(kept.tiers ? "tiers" : heroesTable ? "table" : "cards");
  const wanted = search.trim().toLowerCase();
  const shown = heroes
    .filter(({ name, styles }) =>
      [name, ...styles.map((style) => style.name)].some((text) => text.toLowerCase().includes(wanted)),
    )
    .toSorted(SORTS[sort].by);
  return (
    <div className="page">
      <header className="heroes-head">
        <h1>Heroes</h1>
        <label className="heroes-find seek">
          <Icon name="search" size={18} />
          <input
            id="hero-search"
            type="search"
            placeholder="Name or style"
            aria-label="Find a hero or a style"
            value={search}
            onChange={({ target }) => setSearch((kept.search = target.value))}
          />
        </label>
        {look !== "tiers" && (
          <Choice
            options={LABELS}
            value={sort}
            onChange={(key) => morph(() => setSort((kept.sort = key)))}
            label="Order"
          />
        )}
        <Choice<Look>
          options={LOOKS}
          value={look}
          onChange={(key) => {
            kept.tiers = key === "tiers";
            if (!kept.tiers) void bridge.act({ type: "settings", settings: { heroesTable: key === "table" } });
            morph(() => setLook(key));
          }}
          label="Look"
        />
      </header>
      {data.scope && look !== "tiers" && <p className="dim">Win rates and picks: {data.scope}</p>}
      {shown.length === 0 ? (
        <Empty title={loaded ? `No hero called "${search}"` : "Loading the heroes"}>
          <p className="dim">
            {loaded ? "Try part of a name, or a style like gun." : "Hexed needs a connection the first time."}
          </p>
        </Empty>
      ) : look === "tiers" ? (
        <HeroTiers wanted={new Set(shown.map(({ id }) => id))} />
      ) : look === "table" ? (
        <Table heroes={shown} />
      ) : (
        <ul className="cast">
          {shown.map((hero) => (
            <li key={hero.id} style={{ viewTransitionName: `cast-${hero.id}` }}>
              <a href={`#hero-${hero.id}`} className={`cast-card ${hero.base}`} style={tint(hero.art.color)}>
                <Picture src={hero.art.card ?? hero.image} />
                <span className="cast-text">
                  <strong>{hero.name}</strong>
                  <span>
                    <b>{hero.numbers ? percent(hero.numbers.winRate) : "No data"}</b>
                    {hero.numbers && `${compact(hero.numbers.matches)} matches`}
                  </span>
                  <span>{BASE[hero.base] || hero.styles.map(({ name }) => name).join(" or ")}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The same heroes as numbers. Each bar goes from the lowest hero to the highest one. */
function Table({ heroes }: { heroes: HeroRow[] }) {
  const all = useAppState().heroes.flatMap(({ numbers }) => numbers ?? []);
  const place = (value: number, key: "winRate" | "pick"): number => {
    const values = all.map((numbers) => numbers[key]);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return high > low ? 0.1 + (0.9 * (value - low)) / (high - low) : 1;
  };
  return (
    <table className="hero-table">
      <thead>
        <tr>
          <th scope="col">Hero</th>
          <th scope="col">Builds</th>
          <th scope="col">Win rate</th>
          <th scope="col">Picked in</th>
          <th scope="col">Matches</th>
        </tr>
      </thead>
      <tbody>
        {heroes.map((hero) => (
          <tr key={hero.id} style={tint(hero.art.color)}>
            <th scope="row">
              <a href={`#hero-${hero.id}`}>
                <Face hero={hero} size={48} />
              </a>
            </th>
            <td>{hero.styles.map(({ name }) => name).join(", ") || BASE[hero.base]}</td>
            {hero.numbers ? (
              <>
                <td>
                  <strong>{percent(hero.numbers.winRate)}</strong>
                  <Bars at={place(hero.numbers.winRate, "winRate")} />
                </td>
                <td>
                  <strong>{percent(hero.numbers.pick, 0)}</strong>
                  <Bars at={place(hero.numbers.pick, "pick")} />
                </td>
                <td>{compact(hero.numbers.matches)}</td>
              </>
            ) : (
              <td colSpan={3}>No data</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
