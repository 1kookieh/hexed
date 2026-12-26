/** Drives the packaged app over its debugging port (scripts/store-test.ps1): the texts of the Store, and a restart. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const [, , out = "."] = process.argv;
const PAGES = "http://127.0.0.1:9333/json";

async function open() {
  let page: { url: string; type: string; webSocketDebuggerUrl: string } | undefined;
  for (let tries = 0; tries < 120 && !page; tries++) {
    await wait(500);
    const pages = await fetch(PAGES).then(
      (answer) => answer.json() as Promise<(typeof page & object)[]>,
      () => [],
    );
    page = pages.find(({ type, url }) => type === "page" && !url.endsWith("?opening"));
  }
  if (!page) throw new Error("There is no window");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener("open", done, { once: true }));
  let last = 0;
  const send = (method: string, params: object): Promise<Record<string, never>> =>
    new Promise((done) => {
      const id = ++last;
      const listen = ({ data }: MessageEvent<string>): void => {
        const answer = JSON.parse(data) as { id: number; result: Record<string, never> };
        if (answer.id !== id) return;
        socket.removeEventListener("message", listen);
        done(answer.result);
      };
      socket.addEventListener("message", listen);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression: string): Promise<unknown> => {
    const { result } = (await send("Runtime.evaluate", {
      ...{ expression, returnByValue: true, awaitPromise: true },
    })) as unknown as { result: { value: unknown } };
    return result.value;
  };
  const shot = async (name: string): Promise<void> => {
    const { data } = (await send("Page.captureScreenshot", { format: "png" })) as unknown as { data: string };
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
  };
  return { js, shot, close: () => socket.close() };
}

const failed: string[] = [];
const check = (name: string, isOk: boolean, seen: unknown = ""): void => {
  console.log(`${isOk ? "PASS" : "FAIL"}  ${name}  ${String(seen)}`);
  if (!isOk) failed.push(name);
};

let app = await open();
await wait(4000);
const setup = String(await app.js("document.body.innerText"));
await app.shot("setup");
check("the setup does not offer to start with Windows", !setup.includes("Start with Windows"), setup.slice(0, 60));
const state = `window.hexed.state().then((s) => JSON.stringify([s.edition, s.update.reachable, s.update.status]))`;
check("the app knows that it is of the Store", (await app.js(state)) === '["store",false,"none"]', await app.js(state));
check("the setup does not speak of new versions", !setup.includes("new versions"));
const twice = await app.js(`window.hexed.state().then((s) => s.notices.some(({ id }) => id === "other-copy"))`);
check("a second copy of Hexed gives a notice", twice === true);
await app.js(`window.hexed.act({ type: "setup-close", done: true })`);
await app.js(`window.hexed.act({ type: "settings", settings: { theme: "classic", closeToTray: false } })`);
await app.js(`location.hash = "settings"; 1`);
await wait(2000);
const texts = String(await app.js("document.querySelector('.settings')?.innerText"));
for (const [index, words] of ["Open Windows settings", "then uninstall Hexed in Windows"].entries()) {
  await app.js(
    `[...document.querySelectorAll(".settings *")].findLast((e) => e.textContent.includes("${words}")).scrollIntoView({ block: "center" }); 1`,
  );
  await wait(500);
  await app.shot(`settings-${index + 1}`);
}
check("Settings opens the startup apps of Windows", texts.includes("Open Windows settings"));
check("Settings says how to uninstall", texts.includes("then uninstall Hexed in Windows"));
check("Settings has no switch for updates", !texts.includes("Automatic updates"));

await app.js(`void window.hexed.act({ type: "restart" }); 1`);
app.close();
await wait(5000);
app = await open();
await wait(2000);
check(
  "after a restart it is still the package",
  (await app.js(state)) === '["store",false,"none"]',
  await app.js(state),
);
const saved = await app.js(`window.hexed.state().then((s) => s.setup.done && !s.settings.closeToTray)`);
check("the settings are still there", saved === true);
app.close();
if (failed.length > 0) process.exitCode = 1;
