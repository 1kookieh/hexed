/** The donation: when the window asks for one, and what it says. */
import type { Notice } from "./contract.ts";
import { t } from "./text.ts";

export const SUPPORT = "support";
/** Asks for a donation, with the three answers of the player. Only inside the window, without a sound. */
export const supportNotice = (): Notice => ({
  id: SUPPORT,
  tone: "info",
  title: t("Support Hexed"),
  text: t("Hexed is free and has no ads. If it helps you, any small amount on Ko-fi helps to keep it going."),
  action: { label: t("Donate"), action: { type: "open-link", to: "support" } },
  answers: [
    { label: t("I don’t want to donate"), action: { type: "dismiss", id: SUPPORT } },
    { label: t("Remind me later"), action: { type: "support-later" } },
  ],
});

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
