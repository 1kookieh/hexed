/**
 * Reads the cards of the usage data in the channel of Discord and puts the summary of yesterday there. It runs in
 * .github/workflows/usage.yml, whose log is public: it never prints a number, an address or an answer of Discord.
 *
 * USAGE_WEBHOOK: the address that the app sends to. USAGE_BOT_TOKEN: a bot that can read that channel, because a
 * webhook can only write.
 */
import { summaryEmbed, USAGE_DAYS, type UsageMessage } from "../src/core/usage.ts";

const { USAGE_WEBHOOK: webhook = "", USAGE_BOT_TOKEN: token = "", GITHUB_REPOSITORY: repository } = process.env;
const API = "https://discord.com/api/v10";
const PAGE = 100;
/** ponytail: 200,000 cards are enough for 6,600 people a day. More than that needs a database. */
const MAX_PAGES = 2000;

async function call(url: string, what: string, init: RequestInit = {}): Promise<Response> {
  for (let tries = 0; tries < 5; tries++) {
    const answer = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (answer?.ok) return answer;
    if (answer && answer.status !== 429 && answer.status < 500) throw new Error(`${what}: status ${answer.status}`);
    const wait = Number(answer?.headers.get("retry-after")) || 2 ** tries;
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
  throw new Error(`${what}: no answer`);
}

async function main(): Promise<void> {
  if (!webhook.trim() || !token.trim()) return console.log("No summary: USAGE_WEBHOOK or USAGE_BOT_TOKEN is missing.");
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const since = Date.parse(day) - (USAGE_DAYS - 1) * 86_400_000;
  const { channel_id: channel } = (await (await call(webhook.trim(), "webhook")).json()) as { channel_id: string };
  const headers = { authorization: `Bot ${token.trim()}` };
  const messages: (UsageMessage & { id: string })[] = [];
  for (let page = 0, before = ""; page < MAX_PAGES; page++) {
    const answer = await call(`${API}/channels/${channel}/messages?limit=${PAGE}${before}`, "messages", { headers });
    const got = (await answer.json()) as typeof messages;
    messages.push(...got);
    const last = got.at(-1);
    if (!last || got.length < PAGE || Date.parse(last.timestamp) < since) break;
    before = `&before=${last.id}`;
  }
  // Without the "Message Content Intent" Discord hides the cards from the bot, and the summary would say zero.
  if (messages.length > 0 && messages.every(({ embeds }) => embeds.length === 0))
    throw new Error("The cards are empty: turn on Message Content Intent in the page of the bot.");
  const site = `https://${repository?.split("/")[0] ?? "1kookieh"}.github.io/hexed/data/downloads.json`;
  const downloads = await call(site, "downloads")
    .then(async (answer) => Number(((await answer.json()) as { message: string }).message))
    .catch(() => NaN);
  const embeds = [summaryEmbed(messages, day, Number.isFinite(downloads) ? downloads : null)];
  const body = JSON.stringify({ embeds, allowed_mentions: { parse: [] } });
  await call(webhook.trim(), "summary", { method: "POST", headers: { "content-type": "application/json" }, body });
  console.log("The summary is in the channel.");
}

main().catch((error: unknown) => {
  // The message of a wrong address would have the address in it.
  const text = error instanceof Error && !(error instanceof TypeError) ? error.message : "failed";
  console.error(text);
  process.exitCode = 1;
});
