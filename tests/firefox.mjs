/**
 * The same extension in Firefox: Talon is in the wallet list of a site that
 * never heard of it, opens when asked, and answers that site. Drives Firefox
 * with its own geckodriver, both of which GitHub's machines have.
 *
 *   node tests/firefox.mjs <the packed extension, a zip>
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { resolve } from "node:path";

const APP = process.env.APP_URL ?? "http://localhost:3000", SITE = "http://127.0.0.1:4571", PASSWORD = "correct-horse-devnet-9";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    Firefox: ${what}`); };
const SCRIPT = `const found = window.found = [], api = { register: (...w) => { found.push(...w); return () => {}; } };
  addEventListener("wallet-standard:register-wallet", (e) => e.detail(api)); dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
  window.connect = () => found.find((w) => w.name === "Talon").features["standard:connect"].connect().then((r) => (window.answer = r.accounts[0].address), (e) => (window.answer = "error: " + e.message));`;
createServer((q, s) => {
  if (q.url === "/site.js") { s.writeHead(200, { "content-type": "text/javascript" }); return s.end(SCRIPT); }
  s.writeHead(200, { "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "content-security-policy": "default-src 'none'; script-src 'self'" }); s.end(`<!doctype html><body><h1>A site</h1><script src="/site.js"></script>`);
}).listen(4571);

const driver = spawn("geckodriver", ["--port", "4570"], { stdio: "ignore" });
let session = "";
const call = async (method, path, body) => {
  const response = await fetch(`http://127.0.0.1:4570${session}${path}`, { method, ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
  const { value } = await response.json();
  if (value?.error) throw new Error(`${path}: ${value.message}`);
  return value;
};
const until = async (what, look, seconds = 30) => {
  let last = "";
  for (let i = 0; i < seconds * 4; i++) { const got = await Promise.resolve().then(look).catch((e) => { last = e.message; }); if (got) return got; await sleep(250); }
  throw new Error(`FAILED: waited for ${what}${last && `: ${last.slice(0, 300)}`}`);
};
const run = (script, ...args) => call("POST", "/execute/sync", { script, args });
const go = (url) => call("POST", "/url", { url });
const element = async (xpath) => Object.values(await call("POST", "/element", { using: "xpath", value: xpath }))[0];
// As a person would: once nothing lies over it, such as the falcon while Talon opens.
const click = (xpath) => until(`a click on ${xpath}`, () => element(xpath).then((e) => call("POST", `/element/${e}/click`, {})).then(() => true));
const type = async (xpath, text) => { await click(xpath); await call("POST", `/element/${await element(xpath)}/value`, { text }); };
const button = (name) => `//button[normalize-space()='${name}' and not(@disabled)]`;
try {
  await until("geckodriver", () => fetch("http://127.0.0.1:4570/status").then((r) => r.ok));
  const made = await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "firefox", "moz:firefoxOptions": { args: ["-headless"] } } } });
  session = `/session/${made.sessionId}`;
  await call("POST", "/moz/addon/install", { path: resolve(process.argv[2]), temporary: true });

  await go(`${APP}/create`);
  await type("(//input[@type='password'])[1]", PASSWORD);
  await type("(//input[@type='password'])[2]", PASSWORD);
  await click(button("Create wallet"));
  const address = await until("the wallet", () => run("return JSON.parse(localStorage.getItem('quantum-wallet/v1') ?? 'null')?.address"), 60);
  await go(`${APP}/extension`);
  await until("Talon to see the extension", () => run("return document.body.innerText.includes('The extension is on')"));
  check(true, `the extension runs in version ${made.capabilities.browserVersion}, and Talon's site sees it`);

  await go(SITE);
  check((await until("Talon in the list", () => run("return window.found?.filter((w) => w.name === 'Talon').length"))) === 1, "a site that never heard of Talon has it in its wallet list");
  const site = await call("GET", "/window"), before = await call("GET", "/window/handles");
  await run("setTimeout(connect, 50)");
  const talon = await until("Talon's window", async () => (await call("GET", "/window/handles")).find((w) => !before.includes(w)));
  await call("POST", "/window", { handle: talon });
  await until("the site's name", () => run("return document.body.innerText.includes('127.0.0.1:4571') || document.body.innerText.includes('Wallet password')"), 60);
  if (!(await run("return document.body.innerText.includes('127.0.0.1:4571')"))) { await type("//input[@type='password']", PASSWORD); await click(button("Unlock")); }
  await until("the site's name", () => run("return document.body.innerText.includes('127.0.0.1:4571')"), 60);
  check(true, "asked without a click, Talon opens by itself and names the site");
  await click(button("Connect"));
  await sleep(300);
  await call("POST", "/window", { handle: site });
  check((await until("the answer", () => run("return window.answer"))) === address, "the site connects, though its windows can't talk to it");
  await until("Talon's window to close", async () => !(await call("GET", "/window/handles")).includes(talon));
  check(true, "and Talon's window closes by itself");
} catch (error) {
  for (const handle of await call("GET", "/window/handles").catch(() => [])) {
    await call("POST", "/window", { handle }).catch(() => {});
    console.log("Firefox showed:", await run("return location.href + ' ' + document.body.innerText.slice(0, 600)").catch((e) => e.message));
    console.log("SHOT firefox-failed", await call("GET", "/screenshot").catch(() => ""));
  }
  throw error;
} finally {
  if (session) await call("DELETE", "").catch(() => {});
  driver.kill();
}
process.exit(0);
