/**
 * Sends a message of the player to a private channel of Discord. The address of the channel comes in when the app is
 * built, so it is not in the code. It is in the installed app, where somebody who looks for it finds it.
 */
import type { FeedbackKind } from "../core/contract.ts";
import { t } from "../core/text.ts";

const KINDS: Record<FeedbackKind, { name: string; color: number }> = {
  bug: { name: "Bug", color: 0xff3038 },
  idea: { name: "Idea", color: 0x2fd6ff },
  opinion: { name: "Opinion", color: 0xffc21f },
};
const TIMEOUT_MS = 15_000;
/** The end of the report has the newest lines. */
const MAX_REPORT = 150_000;
const MAX_FIELD = 100;
const WINDOW_MS = 10 * 60_000;
/** Messages that one copy of the app sends in that time. */
const PER_WINDOW = 5;

export interface Feedback {
  kind: FeedbackKind;
  text: string;
  contact: string;
  version: string;
  windows: string;
  language: string;
  /** Only when the player chose to send it. */
  report?: string;
}

/** A link of Discord can hide its address behind other words. This shows both. */
const plain = (text: string): string => text.replaceAll("](", "]\\(");
const tooMany = (): Error => new Error(t("Too many messages. Try again in 10 minutes."));

/** Only the status is read: the text of an error could have the address in it. */
const post = (webhook: string, body: FormData): Promise<number> =>
  fetch(webhook, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
    (response) => response.status,
    () => 0,
  );
const isIn = (status: number): boolean => status === 200 || status === 204;

/** Everything that the usage data has. Nothing here tells who the player is, nor one computer from another. */
export interface Usage {
  version: string;
  edition: string;
  windows: string;
  language: string;
  /** The names of the options that are on. */
  options: string[];
}

/**
 * One line in a channel of its own. True when it arrived.
 * ponytail: a webhook takes about 30 messages a minute, and the others try again on another day. With thousands of
 * players this needs a server that counts.
 */
export async function sendUsage(webhook: string, { options, ...facts }: Usage): Promise<boolean> {
  const form = new FormData();
  const content = [...Object.values(facts), options.join(", ")].join(" | ");
  form.set("payload_json", JSON.stringify({ content, allowed_mentions: { parse: [] } }));
  return isIn(await post(webhook, form));
}

/** The sender throws with what to do when the message did not arrive. */
export function createFeedback(webhook: string, now: () => number = Date.now) {
  let sent: number[] = [];
  return async (message: Feedback): Promise<void> => {
    sent = sent.filter((at) => now() - at < WINDOW_MS);
    if (sent.length >= PER_WINDOW) throw tooMany();
    const { kind, text, report, ...facts } = message;
    const fields = Object.entries(facts)
      .filter(([, value]) => value)
      .map(([name, value]) => ({ name, value: plain(value.slice(0, MAX_FIELD)), inline: true }));
    const embed = { title: KINDS[kind].name, color: KINDS[kind].color, description: plain(text), fields };
    const form = new FormData();
    // Without mentions, nobody can call everyone in the channel.
    form.set("payload_json", JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }));
    if (report) form.set("files[0]", new Blob([report.slice(-MAX_REPORT)], { type: "text/plain" }), "hexed-report.txt");
    const status = await post(webhook, form);
    if (status === 429) throw tooMany();
    if (!isIn(status))
      throw new Error(t("The message was not sent. Your text is still here, so try again in a moment."));
    sent.push(now());
  };
}
