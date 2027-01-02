/**
 * Posts a published GitHub release to the Discord #news channel via NEWS_WEBHOOK.
 * Runs in .github/workflows/discord-release.yml with no dependencies beside the secret.
 */
const MAX_BODY = 2400;
const HEXED_RED = 0xff3038;
const WEBSITE = "https://hexedcompanion.vercel.app/";
const STORE = "https://apps.microsoft.com/detail/9PNDDV7C6XH5";
const ICON = "https://raw.githubusercontent.com/1kookieh/hexed/main/docs/images/icon.png";

const {
  NEWS_WEBHOOK: webhook = "",
  NEWS_ROLE_ID: roleId = "",
  RELEASE_TAG: tag = "",
  RELEASE_URL: url = "",
  RELEASE_BODY: body = "",
} = process.env;

function trimNotes(raw: string): string {
  const clean = raw.replace(/\r\n/g, "\n").trim();
  if (!clean) return "A new version of Hexed is out.";
  if (clean.length <= MAX_BODY) return clean;
  return `${clean.slice(0, MAX_BODY - 3).trimEnd()}...`;
}

async function main(): Promise<void> {
  if (!webhook.trim() || !tag.trim()) return console.log("No announcement: NEWS_WEBHOOK or RELEASE_TAG is missing.");
  const version = tag.replace(/^v/, "");
  const releaseUrl = url.trim() || `https://github.com/1kookieh/hexed/releases/tag/${tag}`;
  const cleanRole = /^\d{17,20}$/.test(roleId.trim()) ? roleId.trim() : "";

  const payload = {
    username: "Hexed",
    avatar_url: ICON,
    content: cleanRole ? `<@&${cleanRole}>` : undefined,
    allowed_mentions: cleanRole ? { roles: [cleanRole] } : { parse: [] },
    embeds: [
      {
        title: `Hexed ${version} is out`,
        url: releaseUrl,
        color: HEXED_RED,
        description: trimNotes(body),
        fields: [
          {
            name: "Download",
            value: `[Website](${WEBSITE})   |   [Microsoft Store](${STORE})   |   [GitHub Release](${releaseUrl})`,
            inline: false,
          },
        ],
        footer: {
          text: "Installed copies update automatically while Deadlock is closed.",
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  for (let tries = 0; tries < 4; tries++) {
    const answer = await fetch(webhook.trim(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    if (answer?.ok) return console.log(`Announced Hexed ${version} on Discord.`);
    if (answer && answer.status !== 429 && answer.status < 500) {
      throw new Error(`discord webhook: status ${answer.status}`);
    }
    const wait = Number(answer?.headers.get("retry-after")) || 2 ** tries;
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
  throw new Error("discord webhook: no answer");
}

main().catch((error: unknown) => {
  const text = error instanceof Error && !(error instanceof TypeError) ? error.message : "failed";
  console.error(text);
  process.exitCode = 1;
});
