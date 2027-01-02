import { useRef } from "react";
import { t } from "../../core/text.ts";
import { useAppState } from "../bridge.ts";
import { Icon } from "../design/icons.tsx";
import { change, Toggle } from "./Settings.tsx";
import "./overlay.css";

/** What the mod shows inside the game, one click away on every screen. The browser closes it with Esc and a click outside. */
export function Overlay() {
  const { settings, mod } = useAppState();
  const panel = useRef<HTMLElement>(null);
  const toggles = [
    settings.brokerLabels,
    settings.brawlSkills,
    settings.objectiveTimers,
    settings.ultTimers,
    settings.shopCounters,
  ];
  const active = mod === "missing" ? 0 : toggles.filter(Boolean).length;
  return (
    <>
      <button type="button" className="overlay-open" popoverTarget="overlay" title={t("Overlay")}>
        <Icon name="overlay" size={20} />
        <span className="overlay-label">{t("Overlay")}</span>
        {mod !== "missing" && (
          <em className={`overlay-count ${active > 0 ? "on" : ""}`} aria-hidden>
            {active}/{toggles.length}
          </em>
        )}
      </button>
      <section id="overlay" popover="auto" ref={panel} aria-labelledby="overlay-title">
        <h2 id="overlay-title">{t("Overlay")}</h2>
        {mod === "missing" ? (
          <div className="overlay-missing">
            <p>{t("The overlay needs the shop mod.")}</p>
            <a className="button main" href="#settings-game" onClick={() => panel.current?.hidePopover()}>
              {t("Install the mod")}
            </a>
          </div>
        ) : (
          <>
            <Toggle
              name={t("Street Brawl ratings")}
              text={t("Displays the grade, win rate and pick rate on each card of the draft.")}
              on={settings.brokerLabels}
              set={(brokerLabels) => change({ brokerLabels })}
            />
            <Toggle
              name={t("Next ability in Street Brawl")}
              text={t("Marks the next ability point to take.")}
              on={settings.brawlSkills}
              set={(brawlSkills) => change({ brawlSkills })}
            />
            <Toggle
              name={t("Objective timers")}
              text={t("Time until bridge buffs, Mid Boss, rift, urn, camps and boxes, beside the minimap.")}
              on={settings.objectiveTimers}
              set={(objectiveTimers) => change({ objectiveTimers })}
            />
            <Toggle
              name={t("Ultimate timers")}
              text={t(
                "Time until the ultimate of each player, under the portrait. Skips portraits that another HUD mod already labels.",
              )}
              on={settings.ultTimers}
              set={(ultTimers) => change({ ultTimers })}
            />
            <Toggle
              name={t("Match counters in the shop")}
              text={t("Shows the counter items for this match and when to buy each one, while the shop is open.")}
              on={settings.shopCounters}
              set={(shopCounters) => change({ shopCounters })}
            />
            <p className="overlay-when">{t("Changes apply once Deadlock is closed.")}</p>
          </>
        )}
      </section>
    </>
  );
}
