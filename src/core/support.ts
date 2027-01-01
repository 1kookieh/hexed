/** What the window asks of the player: a donation and the usage data. */
import type { Notice } from "./contract.ts";
import { t } from "./text.ts";

export const SUPPORT = "support";
/** The window shows this one in the middle, over everything else. */
export const USAGE = "usage";
/** Asks for a donation, with the three answers of the player. Only inside the window, without a sound. */
const supportNotice = (): Notice => ({
  id: SUPPORT,
  tone: "info",
  text: t("Hexed is free. Any small amount on Ko-fi helps to keep it going."),
  action: { label: t("Donate"), action: { type: "open-link", to: "support" } },
  answers: [
    { label: t("No, thanks"), action: { type: "dismiss", id: SUPPORT } },
    { label: t("Remind me later"), action: { type: "support-later" } },
  ],
});

/** Asks who comes from a version without the usage data. The first setup asks the others. */
const usageNotice = (): Notice => ({
  id: USAGE,
  tone: "info",
  title: t("Share anonymous usage data"),
  text: t(
    "Once a day: version, Windows, language, options in use, and basic app performance. Never your name, Steam account or matches.",
  ),
  action: { label: t("Share"), action: { type: "settings", settings: { usage: true } } },
  answers: [
    { label: t("Do not share"), action: { type: "settings", settings: { usage: false } } },
    { label: t("Privacy policy"), action: { type: "open-link", to: "privacy" } },
  ],
});

/** One question at a time: the usage data goes first, because it is asked only once. */
export const questionOf = (asksUsage: boolean, asksSupport: boolean): Notice[] =>
  asksUsage ? [usageNotice()] : asksSupport ? [supportNotice()] : [];

/** When the window asks for a donation. Nothing goes to the disk: a new start of the app asks again. */
export function createSupport() {
  let state: "ask" | "later" | "off" = "ask";
  let wasPlaying = false;
  return {
    /** Gets every change of the match. The end of one brings back a notice that was put off. */
    follow(isPlaying: boolean): void {
      if (wasPlaying && !isPlaying && state === "later") state = "ask";
      wasPlaying = isPlaying;
    },
    /** Never during a match. */
    isAsking: (): boolean => state === "ask" && !wasPlaying,
    later(): void {
      state = "later";
    },
    /** Said no, or opened the page to donate. */
    close(): void {
      state = "off";
    },
  };
}
