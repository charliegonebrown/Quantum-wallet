/**
 * Talon on an iPhone's browser engine (WebKit): what a new owner does first,
 * and the parts most likely to differ there. No money moves; tests/app.mjs
 * does the rest.
 */
import { webkit, devices } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
const APP = process.env.APP_URL ?? "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    iPhone: ${what}`); };
mkdirSync("shots", { recursive: true });
const browser = await webkit.launch(), context = await browser.newContext({ ...devices["iPhone 14"], acceptDownloads: true }), page = await context.newPage();
const problems = [];
// Safari's engine also says "due to access control checks" of any request that is cut off, by leaving the page for one.
page.on("pageerror", (e) => { if (!/due to access control checks/.test(e.message)) problems.push(e.message); });
const shot = async (name) => { const small = await page.screenshot({ type: "jpeg", quality: 45, scale: "css" }); console.log(`SHOT ${name} ${small.toString("base64")}`); };
try {
  // The loading screen, with every script held back.
  const quiet = await browser.newContext({ ...devices["iPhone 14"], serviceWorkers: "block" }), opening = await quiet.newPage();
  await opening.route(/_next\/static\/.*\.js/, (r) => r.abort());
  await opening.goto(APP);
  await opening.getByRole("status", { name: "Opening Talon" }).waitFor();
  const eyes = (at) => opening.locator(".blink").evaluateAll((all, ms) => all.map((e) => { for (const a of e.getAnimations()) { a.pause(); a.currentTime = ms; } return e.getBoundingClientRect().height; }), at);
  const wideOpen = await eyes(0), closed = await eyes(385);
  console.log(`SHOT i0-opening ${(await opening.screenshot({ type: "jpeg", quality: 45, scale: "css" })).toString("base64")}`);
  check(closed.length === 2 && closed.every((h, i) => h < wideOpen[i] * 0.6), "the falcon blinks while Talon opens");
  await quiet.close();

  await page.goto(APP);
  await page.getByText("On iPhone, install Talon first").waitFor();
  await page.waitForTimeout(1200);
  await shot("i1-welcome");
  const last = await page.getByRole("link", { name: "Restore from backup" }).boundingBox();
  check(last.y + last.height <= page.viewportSize().height, "both ways to start fit on the screen");
  await page.getByRole("link", { name: "Show me" }).click();
  await page.getByText("create your wallet there").waitFor();
  await page.getByText("behind the three dots").waitFor();
  check((await page.getByText("Open this page in Safari").count()) === 0, "the steps fit Safari as it is now, and don't send its users to Safari");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "Create wallet" }).click();
  check(true, "says to install first, because Safari and the installed app keep separate storage");

  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await page.getByText("Save your backup file").or(page.getByText("Talon is locked")).first().waitFor({ timeout: 60_000 });
  check((await page.getByText("Talon is locked").count()) === 0, "a new wallet goes straight on to its backup");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup file" }).click()]);
  await download.saveAs("shots/iphone-backup.json");
  // As it comes back from Drive or a chat: another name, and no longer known as JSON.
  await page.locator('input[type="file"]').setInputFiles({ name: "talon-backup.txt", mimeType: "text/plain", buffer: readFileSync("shots/iphone-backup.json") });
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByText("tap Restore from backup").waitFor({ timeout: 60_000 });
  await shot("i2-install");
  check(true, "a wallet is made and backed up, and it explains restoring it in the installed app");

  await page.getByRole("link", { name: "Go to wallet" }).click();
  await page.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 });
  await shot("i3-home");
  await page.getByRole("link", { name: "Receive" }).click();
  await page.getByRole("img", { name: "QR code of your address" }).waitFor();
  await shot("i4-receive");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "Send", exact: true }).click();
  await page.getByLabel("Amount in SOL").fill("0.1");
  check((await page.getByLabel("Recipient").evaluate((e) => parseFloat(getComputedStyle(e).fontSize))) >= 16, "text fields are large enough that Safari doesn't zoom in");
  await page.getByRole("button", { name: /Sending SOL/ }).click();
  await page.getByRole("dialog").getByText("Solana").waitFor();
  await page.waitForTimeout(300);
  await shot("i5-sheet");
  check(await page.getByRole("dialog").evaluate((e) => e === document.activeElement), "a sheet opens without a ring around its close button");
  await page.goBack();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  check((await page.getByLabel("Amount in SOL").inputValue()) === "0.1", "swiping back closes the token list and keeps the amount");
  await page.goto(`${APP}/settings`);
  await page.getByRole("button", { name: "Lock Talon now" }).click();
  await page.getByText("Talon is locked").waitFor();
  await shot("i6-locked");
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor({ timeout: 60_000 });
  check(true, "it locks and unlocks");
  check(problems.length === 0, `no errors in the page${problems.length ? `: ${problems.join(" | ")}` : ""}`);
} catch (error) {
  await shot("i-failed").catch(() => {});
  console.log(problems.join("\n"));
  throw error;
} finally {
  await browser.close();
}
process.exit(0);
