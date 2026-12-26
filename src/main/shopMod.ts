/** The mod of the shop as this app wants it: its script, and what it shows in the window of the Broker. */
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BROKER_IS_OPEN } from "../core/config.ts";
import type { BrokerLabels, ModSource } from "../core/modPackage.ts";
import { plural, spoken, t } from "../core/text.ts";
import type { Assets } from "../core/types.ts";
import type { Api } from "../data/api.ts";
import { readLabels, writeLabels } from "../data/brokerLabels.ts";
import { loadMarks } from "../data/meta.ts";
import type { SettingsContext } from "../game/gameSettings.ts";
import { readHeroNames } from "../game/heroNames.ts";
import { installMod } from "../game/mod.ts";
import { labelsOf, labelWords, loadOfferNames, type OfferNames, withNames } from "../game/offerNames.ts";
import type { Orchestrator } from "./orchestrator.ts";
import type { SettingsStore } from "./store.ts";

export interface ShopModDeps {
  dataDir: string;
  script: string;
  version: string;
  settings: SettingsStore;
  daily: Api;
  /** A function, because the orchestrator starts after the mod is read. */
  orchestrator(): Pick<Orchestrator, "state" | "installation" | "modChanged">;
}

export interface ShopMod {
  /** What goes into the game. */
  readonly source: ModSource;
  eventAssets(): Promise<Assets | null>;
  refreshLabels(request: { minBadge: number; now: number }): Promise<void>;
  putMod(context: SettingsContext): Promise<string>;
}

export async function openShopMod({
  dataDir,
  script,
  version,
  settings,
  daily,
  orchestrator,
}: ShopModDeps): Promise<ShopMod> {
  const modWith = (labels: BrokerLabels | null): ModSource => ({ script, version, labels });
  const labelsFile = join(dataDir, "broker.json");
  const savedLabels = await readLabels(labelsFile);
  // The names and the numbers are the same in every language.
  let mod = modWith(savedLabels && { ...savedLabels, words: labelWords() });
  let offerNames: { offers: Assets["offers"]; names: OfferNames } | null = null;

  /** The items of the event with the names that the game gives them. */
  async function eventAssets(): Promise<Assets | null> {
    const { assets } = orchestrator().state;
    const citadel = orchestrator().installation?.citadel;
    if (!assets?.offers || !citadel) return assets;
    if (offerNames?.offers !== assets.offers)
      offerNames = { offers: assets.offers, names: await loadOfferNames(citadel, assets.offers, spoken().game) };
    return withNames(assets, offerNames.names);
  }

  /** What the mod shows in the window of the Broker. It changes with the daily run while he is in the game. */
  async function refreshLabels(request: { minBadge: number; now: number }): Promise<void> {
    if (!BROKER_IS_OPEN) return;
    const assets = await eventAssets();
    const citadel = orchestrator().installation?.citadel;
    if (!assets || !citadel || !settings.value.modWanted) return;
    const isOn = settings.value.brokerLabels;
    const marks = isOn ? await loadMarks(daily, assets, request) : null;
    if (isOn && !marks && assets.offers) return; // An event without picks yet. The labels only leave when the event ends.
    const labels = marks && offerNames ? labelsOf(assets, offerNames.names, await readHeroNames(citadel), marks) : null;
    if (useMod(modWith(labels))) await writeLabels(labelsFile, labels);
  }

  /** False when the mod is already like this. A new one goes in when the game is closed. */
  function useMod(next: ModSource): boolean {
    if (isDeepStrictEqual(next, mod)) return false;
    mod = next;
    orchestrator().modChanged();
    return true;
  }

  /** Call it inside "exclusive". */
  async function putMod(context: SettingsContext): Promise<string> {
    const { file, lineAdded, others } = await installMod(context, mod);
    // The first installation is the one that knows: later ones find the line already there.
    if (lineAdded) await settings.update({ addonsLineAdded: true });
    const placed = t("Mod installed as {file}.", { file });
    if (others === 0) return placed;
    return `${placed} ${plural(others, "It does not touch your other mod.", "It does not touch your other {n} mods.")}`;
  }

  return {
    get source() {
      return mod;
    },
    eventAssets,
    refreshLabels,
    putMod,
  };
}
