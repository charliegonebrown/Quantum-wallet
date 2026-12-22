// How long a tap takes to show something, on a connection like a phone's.
import { chromium, devices } from "playwright";
const APP = "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
const browser = await chromium.launch(), context = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "allow" }), page = await context.newPage(); page.setDefaultTimeout(60_000);
await page.goto(APP); await page.getByRole("link", { name: "Create wallet" }).click(); await page.getByLabel("Password", { exact: true }).fill(PASSWORD); await page.getByLabel("Confirm password").fill(PASSWORD); await page.keyboard.press("Enter"); await page.getByText("Save your backup file").waitFor();
await page.getByRole("link", { name: "Do this later" }).click(); await page.getByRole("heading", { name: "Finish setting up" }).waitFor();
const cdp = await context.newCDPSession(page); await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
let asked = 0; page.on("request", (r) => { if (r.url().includes("_rsc")) asked++; });
await page.reload(); await page.getByRole("heading", { name: "Finish setting up" }).waitFor(); await page.waitForTimeout(4000);
console.log("RESULT prefetches after opening home:", asked);
const tap = async (what, click, there) => { const t = Date.now(); await click(); let first = 0; const any = page.locator(".blink").first().waitFor({ timeout: 8000 }).then(() => { first = Date.now() - t; }, () => {}); await there(); const all = Date.now() - t; await Promise.race([any, page.waitForTimeout(50)]); console.log(`RESULT ${what}: something after ${first || all} ms, the screen after ${all} ms`); await page.waitForTimeout(1500); };
for (let round = 1; round <= 2; round++) {
  await tap(`round ${round} Activity`, () => page.getByRole("link", { name: "Activity", exact: true }).click(), () => page.getByRole("heading", { name: "Activity", level: 1 }).waitFor());
  await tap(`round ${round} Explore`, () => page.getByRole("link", { name: "Explore", exact: true }).click(), () => page.getByRole("heading", { name: "Explore" }).waitFor());
  await tap(`round ${round} Settings`, () => page.getByRole("link", { name: "Settings", exact: true }).click(), () => page.getByRole("heading", { name: "Settings" }).waitFor());
  await tap(`round ${round} Wallet`, () => page.getByRole("link", { name: "Wallet", exact: true }).click(), () => page.getByRole("heading", { name: "Finish setting up" }).waitFor());
  await tap(`round ${round} Send`, () => page.getByRole("link", { name: "Send", exact: true }).click(), () => page.getByLabel("Recipient").waitFor());
  await tap(`round ${round} Back`, () => page.getByRole("button", { name: "Back", exact: true }).click(), () => page.getByRole("heading", { name: "Finish setting up" }).waitFor());
  await tap(`round ${round} Receive`, () => page.getByRole("link", { name: "Receive", exact: true }).click(), () => page.getByRole("img", { name: "QR code of your address" }).waitFor());
  await page.getByRole("button", { name: "Back", exact: true }).click(); await page.waitForTimeout(1500);
}
await browser.close(); process.exit(0);
