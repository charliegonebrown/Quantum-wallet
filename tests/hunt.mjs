import { webkit, devices } from "playwright";
import { readFileSync } from "node:fs";
const APP = "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
const create = async (p) => { await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByLabel("Password", { exact: true }).fill(PASSWORD); await p.getByLabel("Confirm password").fill(PASSWORD); await p.keyboard.press("Enter"); await p.getByText("Save your backup file").waitFor({ timeout: 60_000 }); };
const later = async (p) => { await p.getByRole("link", { name: "Do this later" }).click(); await p.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 }); };
const send = async (p) => { await p.getByRole("link", { name: "Send", exact: true }).click(); await p.getByLabel("Amount in SOL").fill("0.1"); };
const sheet = async (p) => { await p.getByRole("button", { name: /Sending SOL/ }).click(); await p.getByRole("dialog").getByText("Solana").waitFor(); await p.waitForTimeout(300); };
const load = async (p) => { await p.goto(`${APP}/settings`); await p.getByRole("heading", { name: "Settings" }).waitFor(); };
const paths = {
  "create, load": [create, load],
  "create, home, load": [create, later, load],
  "home, send, load": [create, later, send, load],
  "home, send, sheet open, load": [create, later, send, sheet, load],
  "home, send, sheet, back, load": [create, later, send, sheet, async (p) => { await p.goBack(); await p.getByRole("dialog").waitFor({ state: "detached" }); }, load],
  "home, send, sheet, close button, load": [create, later, send, sheet, async (p) => { await p.getByRole("button", { name: "Close" }).click(); await p.getByRole("dialog").waitFor({ state: "detached" }); }, load],
  "download, load": [create, async (p) => { await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Download backup file" }).click()]); }, load],
  "download, home, load": [create, async (p) => { const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Download backup file" }).click()]); await d.saveAs("/tmp/b.json"); }, later, load],
};
for (const sw of ["allow", "block"]) for (const [name, steps] of Object.entries(paths)) {
  const results = [];
  for (let n = 0; n < 3; n++) {
    const browser = await webkit.launch(), context = await browser.newContext({ ...devices["iPhone 14"], acceptDownloads: true, serviceWorkers: sw }), page = await context.newPage(); page.setDefaultTimeout(20_000);
    let out = "fine", at = -1; page.on("crash", () => { out = "CRASHED"; });
    try { await page.goto(APP); for (at = 0; at < steps.length; at++) await steps[at](page); } catch (e) { out = `${out === "fine" ? "error" : out}@${at}`; if (!/crash/i.test(e.message)) out += ` ${e.message.split("\n")[0].slice(0, 90)}`; }
    results.push(out); await browser.close();
  }
  console.log(`RESULT [worker ${sw}] ${name}: ${results.join(" | ")}`);
}
process.exit(0);
