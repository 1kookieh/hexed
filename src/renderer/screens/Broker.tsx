import { useState } from "react";
import type { OfferView } from "../../core/broker.ts";
import { bridge, useAppState, useLoaded } from "../bridge.ts";
import { GradeMark } from "../design/icons.tsx";
import { Choice, ItemCard, RankSelect, Source } from "../design/ui.tsx";
import { percent, points } from "../format.ts";
import { plural, t } from "../../core/text.ts";
import "./broker.css";

/** When the Broker opens with the items of each tier, in minutes. */
const OPENS: Record<number, number> = { 1: 7, 2: 14, 3: 21, 4: 28 };
const TOP = 5;
const ORDERS = { picked: t("Most picked"), best: t("Best results") };
type Order = keyof typeof ORDERS;
const best = (offers: OfferView[]): OfferView[] =>
  offers.filter(({ grade }) => grade).toSorted((a, b) => b.lift - a.lift || a.item.id - b.item.id);

/** What to take from the Broker during an event: he offers three items, and the player keeps one. */
export function Broker({ heroId, name }: { heroId: number; name: string }) {
  const { hasBroker } = useAppState();
  return hasBroker ? <Offers key={heroId} heroId={heroId} name={name} /> : null;
}

function Offers({ heroId, name }: { heroId: number; name: string }) {
  const { settings, data } = useAppState();
  const [chosen, setRank] = useState<number | null>(null);
  const rank = chosen ?? settings.minBadge;
  const [order, setOrder] = useState<Order>("picked");
  const view = useLoaded(() => bridge.broker({ heroId, minBadge: rank }), `${heroId} ${rank} ${data.key}`, {
    name: "broker",
    about: `${heroId} ${rank}`,
  });
  const [scope, setScope] = useState("");
  if (view && view.scope !== scope) setScope(view.scope);
  return (
    <section className="broker">
      <header>
        <div>
          <h2>{t("Broker items for {name}", { name })}</h2>
          <p className="dim">{t("He offers three at random and you keep one.")}</p>
        </div>
        <Choice<Order> label={t("Order of the items")} options={ORDERS} value={order} onChange={setOrder} />
      </header>
      <Source scope={scope} isOld={!view}>
        <RankSelect value={rank} onChange={setRank} />
      </Source>
      {view === null && (
        <p className={scope ? "dim broker-wait" : "dim"}>
          {t("There are too few matches, or Hexed is offline. Try again later.")}
        </p>
      )}
      {view && (
        <div className="broker-tiers">
          {view.tiers.map(({ tier, matches, offers }) => {
            const shown = (order === "best" ? best(offers) : offers).slice(0, TOP);
            return (
              <div key={tier}>
                <h3>
                  {t("Tier {tier}", { tier })}
                  {OPENS[tier] && <span>{t("at {minutes} min", { minutes: OPENS[tier] })}</span>}
                </h3>
                {shown.length === 0 ? (
                  <p className="dim">{t("Too few picks to compare.")}</p>
                ) : (
                  <ol className="items small">
                    {shown.map((offer, index) => (
                      <li key={offer.item.id}>
                        <ItemCard item={offer.item} index={index} />
                        <span
                          title={plural(matches, "{picked} of {total} pick", "{picked} of {total} picks", {
                            picked: offer.matches,
                            total: matches,
                          })}
                        >
                          <strong>{offer.item.name}</strong>
                          <span>
                            <b>{percent(offer.share)}</b> {t("picked")}
                          </span>
                          <span>
                            <b>{percent(offer.winRate)}</b> {t("won")}{" "}
                            <i className={offer.lift < 0 ? "bad" : "good"}>{points(offer.lift)}</i>
                          </span>
                        </span>
                        {offer.grade && <GradeMark grade={offer.grade} />}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
