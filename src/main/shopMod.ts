/** The mod of the shop as this app wants it: its script, and what it shows on the cards of Street Brawl and the Broker. */
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { brawlItems, ENHANCED, joinMarks } from "../core/broker.ts";
import { BROKER_IS_OPEN } from "../core/config.ts";
import type { BrokerLabels, ModOptions, ModSource } from "../core/modPackage.ts";
import { itemSituation } from "../core/present.ts";
import { plural, spokenNames, t } from "../core/text.ts";
import type { Assets, Item } from "../core/types.ts";
import type { Api } from "../data/api.ts";
import { readLabels, writeLabels } from "../data/brokerLabels.ts";
import { loadBrawlMarks, loadBrawlSkills, loadMarks } from "../data/meta.ts";
import type { SettingsContext } from "../game/gameSettings.ts";
import { readHeroNames } from "../game/heroNames.ts";
import { installMod } from "../game/mod.ts";
import { labelsOf, loadOfferNames, type OfferNames, withNames } from "../game/offerNames.ts";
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

/** After a try without numbers. */
const TRY_AGAIN_S = 3600;

export interface ShopMod {
  /** What goes into the game. */
  readonly source: ModSource;
  eventAssets(): Promise<Assets | null>;
  refreshLabels(request: { minBadge: number; now: number }): Promise<void>;
  /** The first labels, for who just updated Hexed or installed the mod: the next daily run can be a day away. */
  firstLabels(request: { minBadge: number; now: number }): Promise<void>;
  putMod(context: SettingsContext): Promise<string>;
}

/** Maps a shop item asset URL to its native VPK texture path ("items/<slot>/<name>_psd.vtex"). */
function itemIconPath(image: string | null): string {
  const match = /\/images\/(items\/.+?)\.(?:webp|png)$/i.exec(image ?? "");
  return match?.[1] ? `${match[1]}_psd.vtex` : "";
}

export async function openShopMod({
  dataDir,
  script,
  version,
  settings,
  daily,
  orchestrator,
}: ShopModDeps): Promise<ShopMod> {
  function optionsNow(assets: Assets | null = null): ModOptions {
    const { brokerLabels, brawlSkills, objectiveTimers, ultTimers, shopCounters } = settings.value;
    const names = {
      bridge: t("Bridge buffs"),
      boss: t("Mid Boss"),
      rift: t("Rift"),
      urn: t("Soul Urn"),
      small: t("Small camps"),
      medium: t("Medium camps"),
      large: t("Large camps"),
      sinners: t("Sinner's Sacrifice"),
      boxes: t("Boxes"),
      up: t("Alive"),
      now: t("Now"),
    };
    const counters = shopCounters
      ? {
          title: t("Match counters"),
          tags: { S: t("Strong"), L: t("Lane"), M: t("Match"), C: t("Option") },
          items: Object.fromEntries(
            (assets?.items ?? []).map((item): [string, [string, string, number, string, string]] => [
              String(item.id),
              [item.name, item.slot[0] ?? "v", item.cost, itemIconPath(item.image), itemSituation(item)],
            ]),
          ),
        }
      : null;
    return {
      draft: brokerLabels,
      skills: brawlSkills,
      ults: ultTimers,
      objectives: objectiveTimers ? names : null,
      counters,
    };
  }
  const wantsLabels = (): boolean => settings.value.brokerLabels || settings.value.brawlSkills;
  const modWith = (labels: BrokerLabels | null, assets: Assets | null = null): ModSource => ({
    script,
    version,
    labels,
    options: optionsNow(assets),
  });
  const labelsFile = join(dataDir, "broker.json");
  /** What the file has. */
  let saved = await readLabels(labelsFile);
  let mod = modWith(saved);
  let offerNames: { offers: Assets["offers"]; names: OfferNames } | null = null;
  /** What the cards can show, with its names. They only change with the lists of the API. */
  let offered: { assets: Assets; items: Item[]; names: OfferNames } | null = null;

  /** The items of the event with the names that the game gives them. */
  async function eventAssets(): Promise<Assets | null> {
    const { assets } = orchestrator().state;
    const citadel = orchestrator().installation?.citadel;
    if (!assets?.offers || !citadel) return assets;
    if (offerNames?.offers !== assets.offers)
      offerNames = { offers: assets.offers, names: await loadOfferNames(citadel, assets.offers, spokenNames().game) };
    return withNames(assets, offerNames.names);
  }

  let refresh = 0;
  /** What the mod shows on the cards of Street Brawl, and of the Broker while he is in the game. It changes every day. */
  async function refreshLabels(request: { minBadge: number; now: number }): Promise<void> {
    const run = ++refresh;
    if (!settings.value.modWanted) return;
    const { assets } = orchestrator().state;
    // The options do not wait for the numbers, nor for the network.
    useMod(modWith(wantsLabels() ? (mod.labels ?? null) : null, assets));
    let labels: BrokerLabels | null = null;
    if (wantsLabels()) {
      const citadel = orchestrator().installation?.citadel;
      if (!assets || !citadel) return;
      // No numbers yet: the ones of the last day stay.
      labels = (await makeLabels(assets, citadel, request)) ?? mod.labels ?? null;
      if (run !== refresh) return;
    }
    useMod(modWith(labels, assets));
    if (!isDeepStrictEqual(labels, saved)) {
      await writeLabels(labelsFile, labels);
      saved = labels;
    }
  }

  let triedAt = -Infinity;
  async function firstLabels(request: { minBadge: number; now: number }): Promise<void> {
    const { assets } = orchestrator().state;
    if (!assets || !orchestrator().installation || !settings.value.modWanted) return;
    const syncCounters = (): void => {
      if (settings.value.shopCounters) useMod(modWith(mod.labels ?? null, assets));
    };
    if (!wantsLabels() || request.now - triedAt < TRY_AGAIN_S) {
      syncCounters();
      return;
    }
    // Up to 2.2.4 the labels had no grades for the enhanced items of Street Brawl, and up to 2.2.5 no ability order.
    const { marks = {}, skills = {} } = mod.labels ?? {};
    const isWhole = Object.values(marks).some((own) => Object.keys(own).some((id) => id.endsWith(ENHANCED)));
    if (isWhole && Object.keys(skills).length > 0) {
      syncCounters();
      return;
    }
    triedAt = request.now;
    await refreshLabels(request);
  }

  async function makeLabels(
    assets: Assets,
    citadel: string,
    request: { minBadge: number; now: number },
  ): Promise<BrokerLabels | null> {
    const marks = joinMarks(
      await loadBrawlMarks(daily, assets, request.now),
      BROKER_IS_OPEN ? await loadMarks(daily, assets, request) : null,
    );
    if (!marks) return null;
    if (offered?.assets !== assets) {
      const items = [...brawlItems(assets), ...(BROKER_IS_OPEN ? (assets.offers ?? []) : [])];
      offered = { assets, items, names: await loadOfferNames(citadel, items) };
    }
    // A hero that did not come this time keeps the order of the day before.
    const skills = { ...mod.labels?.skills, ...(await loadBrawlSkills(daily, assets, request.now)) };
    return labelsOf(assets, offered.items, offered.names, await readHeroNames(citadel), marks, skills);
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
    firstLabels,
    putMod,
  };
}
