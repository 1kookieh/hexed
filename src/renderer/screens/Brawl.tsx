import { bridge, morph, remembered, useAppState, useLoaded } from "../bridge.ts";
import { AbilityOrder, Choice } from "../design/ui.tsx";
import { percent } from "../format.ts";
import { t } from "../../core/text.ts";
import { Nothing, Rows, TierItem } from "./Tiers.tsx";
import { useState } from "react";

/** The items that only Street Brawl gives. */
const LEGENDARY = 5;
const nameOf = (tier: number): string => (tier === LEGENDARY ? t("Legendary") : t("Tier {tier}", { tier }));

// The choices stay from one hero to the next.
const kept = remembered("brawl", { tier: 1, enhanced: false });

/** The tier list of a hero in Street Brawl, one tier at a time, because a draft only offers items of one. */
export function Brawl({ heroId }: { heroId: number }) {
  const { data } = useAppState();
  const [wanted, setWanted] = useState(kept.tier);
  const view = useLoaded(() => bridge.brawl(heroId), `${heroId} ${data.key}`, { name: "brawl", about: String(heroId) });
  const [isEnhanced, setEnhanced] = useState(kept.enhanced);
  const tiers = isEnhanced && view && view.enhanced.length > 0 ? view.enhanced : view?.tiers;
  const shown = tiers?.find(({ tier }) => tier === wanted) ?? tiers?.[0];
  return (
    <section className="brawl">
      <header>
        <div>
          <h2>{t("Items in Street Brawl")}</h2>
          {/* A line of its own from the start, so that nothing moves when the days arrive. */}
          <p className="dim" role="status">
            {view ? `${t("All ranks")}, ${view.scope}` : "\u00a0"}
          </p>
        </div>
        {view && tiers && shown && (
          <div className="brawl-choices">
            {view.enhanced.length > 0 && (
              <Choice<string>
                label={t("Items")}
                options={{ normal: t("Normal"), enhanced: t("Enhanced") }}
                value={isEnhanced ? "enhanced" : "normal"}
                onChange={(kind) => morph(() => setEnhanced((kept.enhanced = kind === "enhanced")))}
              />
            )}
            <Choice<string>
              label={t("Tier")}
              options={Object.fromEntries(tiers.map(({ tier }) => [tier, nameOf(tier)]))}
              value={String(shown.tier)}
              onChange={(tier) => morph(() => setWanted((kept.tier = Number(tier))))}
            />
          </div>
        )}
      </header>
      {view === undefined ? (
        <Waiting />
      ) : !shown ? (
        <Nothing view={null} />
      ) : (
        <>
          <Rows rows={shown.offers.toSorted((a, b) => b.lift - a.lift || a.item.id - b.item.id)}>
            {({ item, share, matches, winRate, grade }) => (
              <TierItem
                key={item.id}
                {...{ item, matches, grade }}
                pick={share}
                result={t("{rate} won", { rate: percent(winRate) })}
                broker
                from={null}
              />
            )}
          </Rows>
          <p className="tier-how">
            {isEnhanced
              ? t("By win rate and picks, against enhanced items of the same tier.")
              : t("By win rate and picks, against items of the same tier.")}{" "}
            {t("A rare item is one tier above the others in its draft: look for it in its own tier.")}
          </p>
          {view && view.abilities.length > 0 && (
            <section className="hero-order">
              <div>
                <h2>{t("Ability points")}</h2>
                <div className="scroll">
                  <AbilityOrder abilities={view.abilities} areOpen />
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}

/** The shape of the list, while the numbers of the day arrive. */
const Waiting = () => (
  <div className="tier-rows brawl-wait" role="status">
    <span className="hidden">{t("Loading the grades.")}</span>
    {[0, 1, 2].map((row) => (
      <div key={row} className="tier-row">
        <h2 />
        <div>
          {Array.from({ length: 10 }, (_, tile) => (
            <i key={tile} />
          ))}
        </div>
      </div>
    ))}
  </div>
);
