import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { actionSchema } from "../src/core/contract.ts";
import { createFeedback, sendUsage, type Feedback } from "../src/data/feedback.ts";

/** What the false Discord got. */
let got: { payload: { embeds: Record<string, unknown>[]; allowed_mentions: unknown }; report: string | null }[] = [];
let answers = 204;
let server: Server;
let address = "";

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const headers = new Headers(request.headers as Record<string, string>);
      const body = new Request("http://localhost/", { method: "POST", headers, body: Buffer.concat(chunks) });
      void body.formData().then(async (form) => {
        const file = form.get("files[0]");
        got.push({
          payload: JSON.parse(String(form.get("payload_json"))),
          report: file instanceof File ? await file.text() : null,
        });
        response.writeHead(answers).end();
      });
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => {
  server.close();
});
beforeEach(() => {
  got = [];
  answers = 204;
});

const message: Feedback = {
  kind: "bug",
  text: "A build did not arrive.\nIt was Haze.",
  contact: "kookie",
  version: "2.1.0",
  windows: "Windows 11 Pro (10.0.26100)",
  language: "pt-BR",
};

test("a message goes from the app to Discord, and calls nobody there", async () => {
  await createFeedback(address)({ ...message, text: "@everyone [good](https://bad.example)" });
  expect(got).toHaveLength(1);
  expect(got[0]?.payload.allowed_mentions).toEqual({ parse: [] });
  expect(got[0]?.payload.embeds[0]).toMatchObject({
    title: "Bug",
    description: "@everyone [good]\\(https://bad.example)",
    fields: [
      { name: "contact", value: "kookie" },
      { name: "version", value: "2.1.0" },
      { name: "windows", value: "Windows 11 Pro (10.0.26100)" },
      { name: "language", value: "pt-BR" },
    ],
  });
  expect(got[0]?.report).toBeNull();
});

test("the report goes along as a file, with its newest lines when it is too long", async () => {
  const send = createFeedback(address);
  await send({ ...message, contact: "", report: "version: 2.1.0" });
  await send({ ...message, report: `${"é".repeat(200_000)}the end` });
  expect(got[0]?.report).toBe("version: 2.1.0");
  expect(got[0]?.payload.embeds[0]?.["fields"]).toHaveLength(3);
  expect(got[1]?.report).toHaveLength(150_000);
  expect(got[1]?.report?.endsWith("the end")).toBe(true);
});

test("one copy of the app cannot fill the channel", async () => {
  let time = 0;
  const send = createFeedback(address, () => time);
  for (let index = 0; index < 5; index++) await send(message);
  await expect(send(message)).rejects.toThrow("Too many messages");
  expect(got).toHaveLength(5);
  time = 11 * 60_000;
  await send(message);
  expect(got).toHaveLength(6);
});

test("the player reads what to do when the message did not arrive, and the address stays out of it", async () => {
  const send = createFeedback(address);
  answers = 500;
  for (let index = 0; index < 6; index++) await expect(send(message)).rejects.toThrow("Your text is still here");
  answers = 429;
  await expect(send(message)).rejects.toThrow("Too many messages");
  // A copy that was built without the address, or with a wrong one.
  for (const wrong of ["", "not an address, secret", "http://127.0.0.1:1/secret"]) {
    const error = await createFeedback(wrong)(message).catch((thrown: unknown) => String(thrown));
    expect(error).toContain("Your text is still here");
    expect(error).not.toContain("secret");
  }
});

test("the app refuses an empty or endless message", () => {
  const action = { type: "feedback", kind: "idea", text: " more ", contact: "", withReport: false };
  expect(actionSchema.parse(action)).toMatchObject({ text: "more" });
  for (const wrong of [{ text: "  " }, { text: "a".repeat(2001) }, { contact: "a".repeat(101) }, { kind: "other" }])
    expect(actionSchema.safeParse({ ...action, ...wrong }).success).toBe(false);
});

test("the usage data is one card with only what the privacy policy says, and tells whether it arrived", async () => {
  const usage = {
    version: "2.2.6",
    edition: "setup",
    windows: "10.0.26100",
    language: "pt-BR",
    minBadge: 81,
    daysSince: null,
    options: { modWanted: true, ultTimers: false },
  };
  expect(await sendUsage(address, usage)).toBe(true);
  expect(got[0]?.payload.allowed_mentions).toEqual({ parse: [] });
  const { fields } = got[0]?.payload.embeds[0] as { fields: { name: string; value: string }[] };
  expect(Object.fromEntries(fields.map(({ name, value }) => [name, value]))).toEqual({
    Version: "2.2.6",
    "Installed from": "Installer",
    "Last seen": "First time",
    Windows: "Windows 11 (26100)",
    Language: "Brazilian Portuguese",
    "Builds from": "Rank 8+",
    On: "Shop mod",
    Off: "Ultimate timers",
  });
  answers = 429;
  expect(await sendUsage(address, usage)).toBe(false);
});
