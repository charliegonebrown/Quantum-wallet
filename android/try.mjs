// Uses Talon inside the Android app, over the phone's debugging port.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const PASSWORD = "correct-horse-devnet-9";
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    Android: ${what}`); };
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 64e6 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The whole screen, the phone's own bars included. */
const shot = async (name) => { await sleep(900); execFileSync("bash", ["-c", `adb exec-out screencap -p > /tmp/s.png && python3 -c "
import base64,io
from PIL import Image
i=Image.open('/tmp/s.png').convert('RGB'); i.thumbnail((420,940)); o=io.BytesIO(); i.save(o,'JPEG',quality=55); print('SHOT ${name}', base64.b64encode(o.getvalue()).decode())"`], { stdio: "inherit" }); };

/** A tap by the phone itself on what shows `text`, found the way a screen reader finds it. */
const tap = async (text) => {
  for (let i = 0; i < 15; i++) {
    const tree = adb("exec-out", "uiautomator dump /dev/tty").toString(), node = tree.split("<node").find((n) => n.includes(`text="${text}"`) || n.includes(`content-desc="${text}"`));
    const at = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (at) { const [l, t, r, b] = at.slice(1).map(Number); adb("shell", `input tap ${(l + r) >> 1} ${(t + b) >> 1}`); return; }
    await sleep(1500);
  }
  throw new Error(`Nothing on the screen says: ${text}`);
};
let browser;
/** Talon's page inside the app. */
const attach = async () => {
  browser = await chromium.connectOverCDP("http://localhost:9222");
  const found = browser.contexts()[0].pages().find((p) => p.url().startsWith("https://quantum-wallet-green.vercel.app"));
  found?.setDefaultTimeout(60_000);
  return found;
};
let page = await attach();
check(!!page, "the app opens Talon");
await page.getByRole("link", { name: "Create wallet" }).waitFor();
const place = await page.evaluate(() => ({ standalone: matchMedia("(display-mode: standalone)").matches, height: innerHeight, screen: screen.height, from: document.referrer }));
console.log("      ", JSON.stringify(place));
check(place.standalone, "full screen, with no address bar");
await page.getByRole("link", { name: "Create wallet" }).click();
await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
await page.getByLabel("Confirm password").fill(PASSWORD);
await shot("3-create");
await page.getByRole("button", { name: "Create wallet" }).click();
await page.getByText("Save your backup file").waitFor();
await shot("4-backup");
check(true, "a wallet is made there");
// With nothing attached: a browser under remote control handles downloads its own way.
await browser.close();
await tap("Download backup file");
let saved = ""; for (let i = 0; i < 20 && !saved; i++) { await sleep(1000); saved = adb("shell", "ls /sdcard/Download/ 2>/dev/null | grep -v crdownload || true").toString().trim(); }
await shot("5-saved");
check(/^talon-.*\.json$/m.test(saved), `its backup file lands in Downloads  (${saved})`);
page = await attach();
const name = saved.split(/\s+/).find((f) => f.startsWith("talon-"));
adb("pull", `/sdcard/Download/${name}`, "/tmp/backup.json");
await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/json", buffer: readFileSync("/tmp/backup.json") });
await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
await page.getByRole("button", { name: "Test my backup" }).click();
await page.getByRole("heading", { name: "You're all set" }).waitFor();
check(true, "the backup opens, and Talon knows it is installed");
const kept = await page.evaluate(async () => ({ kept: await navigator.storage.persisted(), asked: await navigator.storage.persist() }));
console.log("       storage", JSON.stringify(kept));
await page.getByRole("link", { name: "Go to wallet" }).click();
await page.getByRole("heading", { name: "Finish setting up" }).waitFor();
await shot("6-home");
await page.getByRole("link", { name: "Receive" }).click();
await page.getByRole("img", { name: "QR code of your address" }).waitFor();
await shot("7-receive");
adb("shell", "input keyevent KEYCODE_BACK");
await page.getByRole("heading", { name: "Finish setting up" }).waitFor();
check(true, "the phone's back button goes back one screen");
process.exit(0);
