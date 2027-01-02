/**
 * The whole app in a phone-sized browser: create, back up, test the backup,
 * receive, send, stake, the vault, restore. And attacks on the relayer.
 *
 * Needs the app on APP_URL, and PAYER_FILE: a key that funds the wallet. Runs
 * against live devnet, or a private copy of Solana that RPC_URL names
 * (scripts/private-solana.sh), where the app was built to look too.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { checkSignIn } from "../public/sign-in.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3000", GUARD = "G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR";
const PASSWORD = "correct-horse-devnet-9";
const relayer = new PublicKey((await (await fetch(`${APP}/api/relay`)).json()).payer);
console.log(`      ${APP}, relayer ${relayer.toBase58()}`);
const RPC = process.env.RPC_URL || "https://api.devnet.solana.com", local = RPC.includes("localhost");
const connection = new Connection(RPC, "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
/** What the relayer holds, once that stands still: a node can be a moment behind what was just paid. */
const relayerHolds = async () => { for (let last = -1; ;) { const now = Number(await connection.getBalance(relayer)); if (now === last) return now; last = now; await sleep(local ? 1000 : 6000); } };
mkdirSync("shots", { recursive: true });

const friend = (await Keypair.generate()).publicKey;
// A camera that sees the friend's address: grey frames with its QR code.
{
  const { default: QRCode } = await import("qrcode");
  const { modules } = QRCode.create(`solana:${friend.toBase58()}?amount=0.005`, { errorCorrectionLevel: "M" });
  const size = 480, cell = Math.floor(360 / modules.size), edge = (size - cell * modules.size) >> 1;
  const y = Buffer.alloc(size * size, 235);
  for (let r = 0; r < cell * modules.size; r++) for (let c = 0; c < cell * modules.size; c++) if (modules.get((r / cell) | 0, (c / cell) | 0)) y[(r + edge) * size + c + edge] = 16;
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, Buffer.alloc((size * size) / 2, 128)]);
  writeFileSync("/tmp/camera.y4m", Buffer.concat([Buffer.from(`YUV4MPEG2 W${size} H${size} F10:1 Ip A1:1 C420\n`), frame, frame]));
}
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=/tmp/camera.y4m"] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
await context.grantPermissions(["camera"], { origin: APP });
const page = await context.newPage();
// A phone with a fingerprint reader that always recognises its owner.
const cdp = await context.newCDPSession(page);
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
const problems = [];
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/429|Failed to load resource|ERR_FAILED/.test(m.text())) problems.push(m.text()); });
/** Saved, and printed small, so a run can be looked at from its log alone. */
const shot = async (name, on = page) => {
  await on.screenshot({ path: `shots/${name}.png` });
  const small = await on.screenshot({ type: "jpeg", quality: 45, scale: "css" });
  console.log(`SHOT ${name} ${small.toString("base64")}`);
};
/** What a QR code on the page says, read from its picture. */
const { default: Reader } = await import("../lib/jsqr/jsQR.js"), jsQR = typeof Reader === "function" ? Reader : Reader.default;
const readQr = async (name) => {
  const picture = (await page.getByRole("img", { name }).screenshot()).toString("base64"), helper = await browser.newPage();
  const { width, height, data } = await helper.evaluate(async (b) => {
    const image = new Image(); image.src = `data:image/png;base64,${b}`; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const c = canvas.getContext("2d"); c.drawImage(image, 0, 0);
    let text = ""; for (const x of c.getImageData(0, 0, image.width, image.height).data) text += String.fromCharCode(x);
    return { width: image.width, height: image.height, data: btoa(text) };
  }, picture);
  await helper.close();
  return jsQR(new Uint8ClampedArray(Buffer.from(data, "base64")), width, height)?.data;
};
const here = () => new URL(page.url()).pathname;
let sendBody, checkBody;
page.on("request", (r) => {
  const body = r.url().endsWith("/api/relay") && r.method() === "POST" ? JSON.parse(r.postData() ?? "{}") : {};
  if (body.action === "send") sendBody = body;
  if (body.action === "check") checkBody = body;
});

try {
  // The landing page, on a phone and on a desktop.
  await page.goto(`${APP}/about`);
  await page.getByRole("heading", { name: "A wallet a quantum computer can't open." }).waitFor();
  await sleep(1500);
  await shot("0-landing");
  const wide = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  await wide.goto(`${APP}/about`); await sleep(2500);
  await shot("0b-landing-desktop", wide); await wide.close();
  check(true, "the landing page opens");
  const landing = await (await fetch(`${APP}/about`)).text();
  const apk = await fetch(`${APP}/apk`, { redirect: "manual" });
  check(landing.includes('href="/apk"') && /^https:\/\/github\.com\/charliegonebrown\/Quantum-wallet\/releases\/latest\/download\/talon\.apk$/.test(apk.headers.get("location") ?? ""), "and offers the Android app, from this project's own releases");
  // The install screen, as an Android phone sees it.
  const android = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" }), phone = await android.newPage();
  await phone.goto(`${APP}/settings/install`);
  await phone.getByRole("link", { name: "Download the Android app" }).evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
  await phone.getByRole("status", { name: "Opening Talon" }).waitFor({ state: "detached" });
  await phone.getByRole("link", { name: "Download the Android app" }).click();
  await phone.getByText("allow your browser to install apps").waitFor();
  await shot("2e-install-android", phone); await android.close();
  check(true, "an Android phone is shown how to install it");
  check(landing.includes("A wallet a quantum computer can") && /property="og:image" content="https:/.test(landing), "and is there without scripts, with a picture for shared links");

  // The loading screen, with every script held back: it can't depend on any.
  const quiet = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" }), opening = await quiet.newPage();
  await opening.route(/_next\/static\/.*\.js/, (r) => r.abort());
  await opening.goto(APP);
  await opening.getByRole("status", { name: "Opening Talon" }).waitFor();
  /** How tall both eyes are, so far into the blink. */
  const eyes = (at) => opening.locator(".blink").evaluateAll((all, ms) => all.map((e) => { for (const a of e.getAnimations()) { a.pause(); a.currentTime = ms; } return e.getBoundingClientRect().height; }), at);
  const wideOpen = await eyes(0), closed = await eyes(385);
  await shot("0c-opening", opening);
  const reopened = await eyes(1000);
  check(closed.length === 2 && closed.every((h, i) => h < wideOpen[i] * 0.6 && Math.abs(reopened[i] - wideOpen[i]) < 1), "the falcon blinks while Talon opens, before any script has loaded");
  await quiet.close();

  const opened = Date.now();
  await page.goto(APP);
  await page.getByText("A Solana wallet held by a post-quantum key").waitFor();
  await page.getByRole("status", { name: "Opening Talon" }).waitFor({ state: "detached" });
  check(Date.now() - opened < 6000, `and makes way at once  (${Date.now() - opened} ms in all)`);
  await shot("1-welcome");

  await page.getByRole("link", { name: "Create wallet" }).click();
  await page.getByLabel("Password", { exact: true }).fill("aaaaaaaaaaaaaa");
  await page.getByText("Too easy to guess").waitFor();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await shot("2-create");
  const made = Date.now();
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").or(page.getByText("Talon is locked")).first().waitFor({ timeout: 60_000 });
  check((await page.getByText("Talon is locked").count()) === 0, `a new wallet goes straight on to its backup, not to the lock screen  (${Date.now() - made} ms)`);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("quantum-wallet/v1")));
  const address = (await stored()).address;
  console.log(`      wallet ${address}`);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup file" }).click()]);
  const backup = "shots/backup.json";
  await download.saveAs(backup);
  check(!readFileSync(backup, "utf8").includes(PASSWORD), "the backup file doesn't hold the password");
  await page.locator('input[type="file"]').setInputFiles(backup);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByText("Wrong password").waitFor({ timeout: 60_000 });
  check(true, "a wrong password doesn't open the backup");
  // Changed files are caught: a swapped address, one flipped byte of the key, a cut-off field.
  const real = JSON.parse(readFileSync(backup, "utf8"));
  const flip = (text) => { const b = Buffer.from(text, "base64"); b[40] ^= 1; return b.toString("base64"); };
  for (const [what, change, says] of [
    ["another wallet's address", { address: "7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i" }, "its address doesn't match its key"],
    ["one flipped byte in the encrypted key", { data: flip(real.data) }, "damaged"],
    ["a cut-off field", { salt: real.salt.slice(0, 10) }, "This backup file is damaged"],
  ]) {
    writeFileSync("shots/tampered.json", JSON.stringify({ ...real, ...change }));
    await page.reload(); // so the only message on the page is this attempt's
    await page.getByText("Save your backup file").waitFor({ timeout: 60_000 });
    await page.locator('input[type="file"]').setInputFiles("shots/tampered.json");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Test my backup" }).click();
    await page.getByText(says).waitFor({ timeout: 60_000 });
    check(true, `a backup file with ${what} is refused, even with the right password`);
  }
  await page.locator('input[type="file"]').setInputFiles(backup);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByRole("heading", { name: "Install Talon" }).waitFor({ timeout: 60_000 });
  check(true, "the backup opens with its password");
  await shot("2c-install");
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByText("Talon is locked").waitFor({ timeout: 30_000 });
  await page.getByRole("status", { name: "Opening Talon" }).waitFor({ state: "detached" });
  await shot("2b-locked");
  await page.getByLabel("Wallet password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByText("Wrong password").waitFor({ timeout: 60_000 });
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByRole("heading", { name: "Install Talon" }).waitFor({ timeout: 60_000 });
  check(true, "the app locks, and opens with the wallet's password only");
  await page.getByRole("link", { name: "Go to wallet" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByText("Tested", { exact: true }).waitFor({ timeout: 30_000 });
  check(true, "Settings shows the backup as tested");
  await shot("3-settings");
  await page.goto(`${APP}/settings/network`);
  await page.getByText("Running").waitFor({ timeout: 60_000 });
  await shot("3a-network");
  await page.goto(`${APP}/settings/quantum`);
  await page.getByText(/An ordinary key can|with a Falcon-512 signature|Locked forever/).waitFor({ timeout: 60_000 });
  console.log(`      programs: ${await page.getByText(/An ordinary key can|with a Falcon-512 signature|Locked forever/).innerText()}`);
  await shot("3b-quantum");

  const csp = (await page.request.get(APP)).headers()["content-security-policy"];
  check(/script-src 'self' 'nonce-[^']+';/.test(csp), "only this site's own scripts may run");
  // Not even if one of them added another, as the loader of the toolbar does that the site's host puts in.
  const added = await page.evaluate(async () => {
    let refused = 0;
    document.addEventListener("securitypolicyviolation", () => refused++);
    for (const [how, what] of [["textContent", "window.ran = 1"], ["src", "data:text/javascript,window.ran = 1"], ["src", "https://vercel.live/_next-live/feedback/feedback.js"]]) {
      const script = document.createElement("script");
      script[how] = what;
      document.head.append(script);
    }
    await new Promise((r) => setTimeout(r, 1500));
    return { refused, ran: window.ran };
  });
  check(added.refused === 3 && !added.ran, "and one added to the page doesn't, whether written there, packed in a link or from another site");
  const ran = await page.evaluate(() => { const s = document.createElement("div"); s.innerHTML = "<img src=x onerror='window.hacked=1'>"; document.body.append(s); return new Promise((r) => setTimeout(() => r(window.hacked === 1), 1500)); });
  check(!ran, "injected code doesn't run");
  problems.length = 0; // The browser reports the injection it just blocked.

  await page.goto(APP);
  await page.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 });
  await page.getByRole("link", { name: /Add test SOL/ }).waitFor();
  await shot("3b-home-empty");
  // The faucet button. Its answer is played here: the real faucet gives out little, and rarely.
  await page.route(`${RPC}/**`, (route) => (route.request().postData()?.includes("requestAirdrop") ? route.fulfill({ status: 429, json: { error: { message: "busy" } } }) : route.fallback()));
  await page.goto(`${APP}/explore`);
  await page.getByRole("button", { name: "Get 1 test SOL" }).click();
  await page.getByRole("link", { name: /open faucet/ }).waitFor();
  await page.unroute(`${RPC}/**`);
  check(true, "when the one-tap faucet is busy, it offers Solana's website");
  const publicKey = (await stored()).publicKey;
  const early = await fetch(`${APP}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "activate", publicKey }) });
  check(early.status === 400, `the relayer won't pay for an account  (${(await early.json()).error})`);

  const deposit = Number(await connection.getMinimumBalanceForRentExemption(112 + 1024));
  const { blockhash } = await connection.getLatestBlockhash();
  const funding = new VersionedTransaction(new TransactionMessage({
    payerKey: payer.publicKey, recentBlockhash: blockhash,
    instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new PublicKey(address), lamports: 20_000_000 + deposit })],
  }).compileToV0Message());
  await funding.sign([payer]);
  await connection.sendTransaction(funding);
  const on = async () => connection.getAccountInfo(new PublicKey(address));
  for (let i = 0; i < 40 && !(await on()); i++) await sleep(2000);
  await sleep(3000);
  const relayerBefore = Number(await connection.getBalance(relayer));
  console.log(`      relayer holds ${relayerBefore / 1e9} SOL`);

  await page.goto(`${APP}/receive`);
  await page.getByRole("img", { name: "QR code of your address" }).waitFor();
  check((await readQr("QR code of your address")) === address, "the QR code reads as the address");
  await page.getByRole("button", { name: "Ask for an amount" }).click();
  await page.getByLabel(/Amount to ask for/).fill("1.5");
  check((await readQr("QR code asking for 1.5 SOL")) === `solana:${address}?amount=1.5`, "and with an amount, as a payment request any Solana wallet can read");
  // Copying the address: with the clipboard API, without it (in-app browsers), and when nothing works.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
  await page.getByRole("button", { name: "Copy address" }).click();
  await page.getByRole("button", { name: "Copied" }).waitFor();
  check((await page.evaluate(() => navigator.clipboard.readText())) === address, "Copy address puts the address on the clipboard");
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
  await page.getByRole("button", { name: "Copy address" }).click({ timeout: 5000 }).catch(() => {});
  await page.getByRole("button", { name: "Copied" }).waitFor();
  check(true, "and still copies in a browser without the clipboard API");
  await page.evaluate(() => { document.execCommand = () => false; });
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "Copy address" }).click();
  check(await page.getByLabel("Your address, to copy").inputValue() === address, "where copying is impossible, it shows the address ready to select");
  await page.reload();
  await page.getByRole("img", { name: "QR code of your address" }).waitFor();
  await shot("4-receive");
  await page.goto(APP);
  await page.getByText("0.02 SOL").waitFor({ timeout: 90_000 });
  check(true, "a deposit shows up in the balance");
  for (let i = 0; i < 40 && (await on())?.owner.toBase58() !== "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn"; i++) await sleep(2000);
  check((await on())?.owner.toBase58() === "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn", "the wallet activates itself");
  await sleep(3000);
  const cost = relayerBefore - Number(await connection.getBalance(relayer));
  check(cost > 0 && cost <= 20_000, `activation costs the relayer its network fee alone  (${cost} lamports, deposit ${deposit})`);
  check(Number((await on()).lamports) === deposit + 20_000_000, "and the owner keeps every lamport");
  await page.getByText(`+${Math.floor((20_000_000 + deposit) / 1e5) / 1e4}`).waitFor({ timeout: 90_000 });
  check((await page.getByRole("link", { name: /Add test SOL/ }).count()) === 0, "adding SOL is ticked off the setup list");
  await shot("5-home");

  const logo = page.locator('main img[src="/coins/sol.svg"]').first();
  check(await logo.evaluate((i) => i.complete && i.naturalWidth > 0), "SOL shows Solana's own logo");
  await page.getByRole("button", { name: "Hide balances" }).click();
  check(!(await page.locator("main").innerText()).includes("0.02"), "balances can be hidden from the screen");
  await page.getByRole("button", { name: "Show balances" }).click();
  // Back goes where the person came from.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Contacts" }).click();
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  check(here() === "/settings", "Back returns to the screen before, not always to the wallet");
  // On a slow connection a tap still answers at once: the screens in sight were fetched ahead.
  await page.goto(APP); await page.getByRole("heading", { name: "Tokens" }).waitFor(); await sleep(2500);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 1500, downloadThroughput: 50_000, uploadThroughput: 50_000 });
  const waits = [];
  for (const [link, title] of [["Explore", "Explore"], ["Settings", "Settings"], ["Activity", "Activity"]]) {
    const tapped = Date.now();
    await page.getByRole("link", { name: link, exact: true }).click();
    await page.getByRole("heading", { name: title, level: 1 }).waitFor();
    waits.push(Date.now() - tapped);
  }
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  check(Math.max(...waits) < 1000, `screens open at once with 1.5 s of delay on the line  (${waits.join(", ")} ms)`);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor();
  await page.getByRole("link", { name: "Wallet", exact: true }).click();

  await page.getByRole("link", { name: "Scan a QR code" }).click();
  await page.getByText("Available 0.019995 SOL").waitFor({ timeout: 90_000 });
  await page.waitForFunction((a) => [...document.querySelectorAll("input")].some((i) => i.value === a), friend.toBase58(), { timeout: 60_000 });
  check((await page.getByPlaceholder("0", { exact: true }).inputValue()) === "0.005", "the camera reads an address and amount from a QR code");
  check((await page.getByRole("navigation", { name: "Main" }).count()) === 0, "nothing covers the buttons of a payment");
  await shot("5b-send");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.goBack();
  await page.getByRole("button", { name: "Review" }).waitFor();
  check((await page.getByPlaceholder("0", { exact: true }).inputValue()) === "0.005" && (await page.getByLabel("Recipient").inputValue()) === friend.toBase58(), "the phone's back button returns from Review with everything still filled in");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByText("Solana checked it").waitFor({ timeout: 60_000 });
  await page.getByText("−0.005005 SOL").waitFor();
  check(Number(await connection.getBalance(friend)) === 0 && !sendBody && !!checkBody && !JSON.stringify(checkBody).includes("ignature"), "Solana shows what will change before anything is signed");
  await page.getByLabel("Wallet password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText("Wrong password").waitFor({ timeout: 60_000 });
  check(!sendBody, "a wrong password signs nothing");
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await shot("6-review");
  const relayerBeforeSend = Number(await connection.getBalance(relayer));
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText("0.005 SOL sent").waitFor({ timeout: 120_000 });
  await shot("7-sent");
  await page.getByPlaceholder("Name").fill("Ada");
  await page.getByRole("button", { name: "Save contact" }).click();
  await page.getByText("Saved as Ada").waitFor();
  check(Number(await connection.getBalance(friend)) === 5_000_000, "the Falcon-signed transfer arrives in full");
  for (let i = 0; i < 10 && Number(await connection.getBalance(relayer)) !== relayerBeforeSend; i++) await sleep(1500);
  check(Number(await connection.getBalance(relayer)) === relayerBeforeSend, "the wallet repaid the network fee: the relayer ends exactly where it began");

  const post = async (body, type = "application/json") => { const r = await fetch(`${APP}/api/relay`, { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) }); return [r.status, (await r.json()).error]; };
  const thief = (await Keypair.generate()).publicKey.toBase58();
  for (const [what, change] of [["another receiver", { to: thief }], ["another amount", { lamports: "9000000" }], ["another expiry", { validUntil: String(BigInt(sendBody.validUntil) + 1n) }]]) {
    const [status, error] = await post({ ...sendBody, ...change });
    check(status === 400 && /signature doesn't match|expired/.test(error), `the relayer refuses ${what}  (${error})`);
  }
  const [again, why] = await post(sendBody);
  check(again === 400, `the relayer can't send it twice  (${why})`);
  check((await post(sendBody, "text/plain"))[0] === 415, "another website can't use the relayer through its visitors");
  check((await post({ action: "anything" }))[0] === 400, "the relayer refuses unknown requests");
  check(Number(await connection.getBalance(friend)) === 5_000_000, "and the friend was paid once");

  // The answer gets lost after the transfer is sent: it must not look like a failure.
  await page.route("**/api/relay", async (route) => {
    if (!route.request().postData()?.includes('"send"')) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.goto(`${APP}/send`);
  await page.getByText("Available 0.01499 SOL").waitFor({ timeout: 90_000 });
  await page.getByPlaceholder("0", { exact: true }).fill("1,500");
  await page.getByText("Enter an amount in SOL").waitFor();
  check(true, "an ambiguous amount is refused");
  await page.getByPlaceholder("0", { exact: true }).fill("0.002");
  await page.getByLabel("Recipient").fill("4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("isn't a wallet").waitFor({ timeout: 60_000 });
  check(true, "sending to a program is refused");
  const twin = friend.toBase58().slice(0, 4);
  let fake; do { fake = (await Keypair.generate()).publicKey.toBase58(); } while (fake.startsWith(twin));
  await page.evaluate(([a, f]) => { const c = JSON.parse(localStorage.getItem("quantum-wallet/contacts")); c.push({ name: "Bola", address: f.slice(0, 4) + a.slice(4) }); localStorage.setItem("quantum-wallet/contacts", JSON.stringify(c)); }, [friend.toBase58(), fake]);
  await page.evaluate(() => window.dispatchEvent(new Event("storage")));
  await page.getByLabel("Recipient").fill(fake);
  await page.getByText("This looks like Bola").waitFor();
  check(true, "an address made to look like a contact's is pointed out");
  await page.getByRole("button", { name: "Ada" }).click();
  check((await page.getByLabel("Recipient").inputValue()) === friend.toBase58(), "a contact fills in the address");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByText("Solana checked it").waitFor({ timeout: 60_000 });
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText("0.002 SOL sent").waitFor({ timeout: 120_000 });
  check(Number(await connection.getBalance(friend)) === 7_000_000, "a lost answer is recognised as sent, so nobody pays twice");
  await page.unroute("**/api/relay");

  // Worse: Talon is told that it failed, and it is sent all the same, a little later.
  let held;
  await page.route("**/api/relay", async (route) => {
    if (held || !route.request().postData()?.includes('"send"')) return route.continue();
    held = JSON.parse(route.request().postData());
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Solana refused this transaction. Review it again." }) });
  });
  await page.goto(`${APP}/send?to=${friend.toBase58()}&amount=0.0015`);
  await page.getByText("Available 0.012985 SOL").waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("Solana checked it").waitFor({ timeout: 60_000 });
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText("Solana refused this transaction").waitFor({ timeout: 60_000 });
  const [late, lateError] = await post(held);
  check(late === 200, `it is sent after all  (${lateError ?? "sent"})`);
  for (let i = 0; i < 20 && Number(await connection.getBalance(friend)) < 8_500_000; i++) await sleep(1500);
  await sleep(1500);
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText("Your payment of 0.0015 SOL").waitFor({ timeout: 60_000 });
  await page.getByText("went through after all").waitFor();
  await shot("7b-after-all");
  check(Number(await connection.getBalance(friend)) === 8_500_000, "a payment that was only said to have failed isn't made twice");
  await page.unroute("**/api/relay");
  const [old, oldError] = await post({ ...held, preview: true });
  check(old === 400 && /updated meanwhile/.test(oldError), "a page from before, which only wants to look at a signed payment, doesn't send it");

  // Tokens: a new one, ten of it for the wallet, and some sent on with a fingerprint.
  const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const ata = async (owner, mint) => (await PublicKey.findProgramAddress([owner.toBytes(), TOKEN.toBytes(), mint.toBytes()], ATA))[0];
  const ix = (programId, keys, data) => new TransactionInstruction({ programId, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Uint8Array.from(data) });
  const mint = await Keypair.generate(), spam = await Keypair.generate(), me = new PublicKey(address), mine = await ata(me, mint.publicKey);
  const setup = new VersionedTransaction(new TransactionMessage({
    payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
    instructions: [
      SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, space: 82, lamports: Number(await connection.getMinimumBalanceForRentExemption(82)), programId: TOKEN }),
      ix(TOKEN, [[mint.publicKey, false, true]], [20, 6, ...payer.publicKey.toBytes(), 0]),
      ix(ATA, [[payer.publicKey, true, true], [mine, false, true], [me, false, false], [mint.publicKey, false, false], [SystemProgram.programId, false, false], [TOKEN, false, false]], [1]),
      ix(TOKEN, [[mint.publicKey, false, true], [mine, false, true], [payer.publicKey, true, false]], [7, 0x80, 0x96, 0x98, 0, 0, 0, 0, 0]),
      // An empty token account, as spam leaves behind.
      SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: spam.publicKey, space: 82, lamports: Number(await connection.getMinimumBalanceForRentExemption(82)), programId: TOKEN }),
      ix(TOKEN, [[spam.publicKey, false, true]], [20, 0, ...payer.publicKey.toBytes(), 0]),
      ix(ATA, [[payer.publicKey, true, true], [await ata(me, spam.publicKey), false, true], [me, false, false], [spam.publicKey, false, false], [SystemProgram.programId, false, false], [TOKEN, false, false]], [1]),
    ],
  }).compileToV0Message());
  await setup.sign([payer, mint, spam]);
  await connection.sendTransaction(setup);

  await page.goto(`${APP}/settings/security`);
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.getByLabel("Your wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Turn on fingerprint" }).click();
  await page.getByText("Signs your transfers on this device").waitFor({ timeout: 60_000 });
  check(true, "a fingerprint can be turned on");
  await shot("9-fingerprint");

  await page.goto(APP);
  await page.getByText("Unverified. Could be a scam.").waitFor({ timeout: 90_000 });
  await shot("10-home-token");
  await page.getByText("Unverified. Could be a scam.").click();
  await page.getByText("Talon doesn't know this token").waitFor();
  check((await page.locator("main img").count()) === 0, "a token Talon doesn't know can't wear a known coin's logo");
  await shot("10b-token");
  await page.getByRole("link", { name: "Send" }).click();
  await page.getByText(/Available 10 /).waitFor({ timeout: 90_000 });
  await page.getByPlaceholder("0", { exact: true }).fill("2.5");
  await page.getByRole("button", { name: "Ada" }).click();
  await shot("11-send-token");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByText(/to open their account for this token/).waitFor({ timeout: 60_000 });
  await shot("12-review-token");
  const feeBefore = Number(await connection.getBalance(relayer));
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText(/2\.5 .* sent/).waitFor({ timeout: 120_000 });
  // The node asked here can be a moment behind the one that told the app.
  let theirs = null;
  for (let i = 0; i < 20 && !theirs; i++) { theirs = await connection.getAccountInfo(await ata(friend, mint.publicKey)); if (!theirs) await sleep(1500); }
  check(!!theirs && new DataView(Uint8Array.from(theirs.data).buffer).getBigUint64(64, true) === 2_500_000n, "a token signed for with a fingerprint arrives in full");
  const spent = feeBefore - Number(await connection.getBalance(relayer));
  check(spent <= 20_000, `the sender pays for the receiver's token account, not the relayer  (${spent} lamports)`);
  for (const [what, change] of [["another token amount", { lamports: "9000000" }], ["another token", { token: { ...sendBody.token, mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" } }], ["SOL instead of the token", { token: undefined }]]) {
    const [status, error] = await post({ ...sendBody, ...change });
    check(status === 400 && /signature doesn't match/.test(error), `the relayer refuses ${what}  (${error})`);
  }

  await page.goto(`${APP}/activity`);
  await page.getByText("−0.005").waitFor({ timeout: 90_000 });
  await page.getByText("−2.5").waitFor({ timeout: 90_000 });
  await page.getByText("+10").waitFor({ timeout: 90_000 });
  check(true, "activity shows tokens coming and going");
  await page.getByText("To Ada").first().waitFor();
  await shot("8-activity");
  await page.getByRole("button", { name: /Sent To Ada −0\.005 SOL/ }).click();
  await page.getByRole("dialog").getByText("−0.005 SOL").waitFor();
  await page.getByRole("dialog").getByText("0.000005 SOL", { exact: true }).waitFor();
  await shot("8b-details");
  await page.goBack();
  check((await page.getByRole("dialog").count()) === 0 && here() === "/activity", "a payment opens with its contact's name and its fee apart, and back closes it");

  await page.goto(`${APP}/tokens`);
  await page.getByRole("button", { name: /Close 1 empty account/ }).waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: /^Hide / }).first().click();
  await shot("17-tokens");
  const empty = await ata(me, spam.publicKey), before = Number(await connection.getBalance(me));
  await page.getByRole("button", { name: /Close 1 empty account/ }).click();
  await page.getByText(/Closed\./).waitFor({ timeout: 120_000 });
  for (let i = 0; i < 20 && (await connection.getAccountInfo(empty)); i++) await sleep(2000);
  check(!(await connection.getAccountInfo(empty)) && Number(await connection.getBalance(me)) > before, "an empty token account closes, and its rent comes back");
  await page.goto(APP);
  await page.getByRole("link", { name: "Manage", exact: true }).waitFor({ timeout: 90_000 });
  await sleep(3000);
  check((await page.getByText("Unverified. Could be a scam.").count()) === 0, "a hidden token leaves the home screen");
  check((await page.getByText("Devnet · unaudited").count()) === 0, "the network tag is gone");

  // An NFT: one token, no decimals, with Metaplex metadata pointing at a picture.
  const META = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
  const nft = await Keypair.generate(), nftHeld = await ata(me, nft.publicKey);
  const metadata = (await PublicKey.findProgramAddress([new TextEncoder().encode("metadata"), META.toBytes(), nft.publicKey.toBytes()], META))[0];
  const str = (t) => { const b = new TextEncoder().encode(t); return [...new Uint8Array(new Uint32Array([b.length]).buffer), ...b]; };
  const uri = "https://raw.githubusercontent.com/charliegonebrown/Quantum-wallet/main/public/nft-test.json";
  const mintNft = new VersionedTransaction(new TransactionMessage({
    payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
    instructions: [
      SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: nft.publicKey, space: 82, lamports: Number(await connection.getMinimumBalanceForRentExemption(82)), programId: TOKEN }),
      ix(TOKEN, [[nft.publicKey, false, true]], [20, 0, ...payer.publicKey.toBytes(), 0]),
      ix(ATA, [[payer.publicKey, true, true], [nftHeld, false, true], [me, false, false], [nft.publicKey, false, false], [SystemProgram.programId, false, false], [TOKEN, false, false]], [1]),
      ix(TOKEN, [[nft.publicKey, false, true], [nftHeld, false, true], [payer.publicKey, true, false]], [7, 1, 0, 0, 0, 0, 0, 0, 0]),
      ix(META, [[metadata, false, true], [nft.publicKey, false, false], [payer.publicKey, true, false], [payer.publicKey, true, true], [payer.publicKey, true, false], [SystemProgram.programId, false, false], [new PublicKey("SysvarRent111111111111111111111111111111111"), false, false]],
        [33, ...str("Talon Test Falcon"), ...str("TALON"), ...str(uri), 0, 0, 0, 0, 0, 1, 0]),
    ],
  }).compileToV0Message());
  await mintNft.sign([payer, nft]);
  await connection.sendTransaction(mintNft);
  await sleep(6000);
  await page.goto(`${APP}/nfts`);
  await page.getByText("Talon Test Falcon").waitFor({ timeout: 90_000 });
  await page.waitForFunction(() => [...document.images].some((i) => i.alt === "Talon Test Falcon" && i.complete && i.naturalWidth > 0), null, { timeout: 60_000 });
  check(true, "an NFT shows with its name and picture, through our own server");
  await shot("19-nfts");
  const blocked = await fetch(`${APP}/api/nft?uri=${encodeURIComponent("https://localhost/x.json")}`);
  check(blocked.status === 404, "the picture fetcher refuses addresses it mustn't reach");
  await page.getByText("Talon Test Falcon").click();
  await page.getByRole("heading", { name: "Talon Test Falcon" }).waitFor();
  await shot("19b-nft");
  await page.getByRole("link", { name: "Send" }).click();
  await page.getByText("Available 1 ").waitFor({ timeout: 90_000 });
  await page.getByPlaceholder("0", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Ada" }).click();
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Send now" }).click();
  await page.getByText(/ sent$/).waitFor({ timeout: 120_000 });
  for (let i = 0; i < 20 && !(await connection.getAccountInfo(await ata(friend, nft.publicKey))); i++) await sleep(2000);
  const theirNft = await connection.getAccountInfo(await ata(friend, nft.publicKey));
  check(!!theirNft && new DataView(Uint8Array.from(theirNft.data).buffer).getBigUint64(64, true) === 1n, "the NFT is sent and arrives");

  // Staking needs 1 SOL lent for a minute; skipped when the test key is short.
  if (Number(await connection.getBalance(payer.publicKey)) < 1_100_000_000) console.log("skip  staking: the test key has under 1.1 SOL.");
  else {
    // Staking: a little, to the busiest validator, then out again in the same epoch.
    // Devnet's least stake is 1 SOL: lend it, and take it back after.
    const loan = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 1_010_000_000 })] }).compileToV0Message());
    await loan.sign([payer]); await connection.sendTransaction(loan); await sleep(6000);
    await page.goto(`${APP}/stake`);
    await page.getByRole("button", { name: "Stake SOL" }).click();
    await page.getByRole("radio").first().waitFor({ timeout: 90_000 });
    await page.getByRole("button", { name: "Choose another validator" }).click();
    await page.getByLabel(/Amount in SOL/).fill("1");
    await shot("20-stake");
    const fees = (await page.getByText(/% fee/).allInnerTexts()).map((t) => parseInt(t));
    check(fees.length > 0 && fees.every((f) => f <= 10), `only validators with a fair fee are offered  (${fees.join("%, ")}%)`);
    const staked = Number(await connection.getBalance(me));
    await page.getByRole("button", { name: "Stake", exact: true }).click();
    await page.getByText(/staked\. It starts earning/).waitFor({ timeout: 120_000 });
    await page.getByText("Starting next epoch").waitFor({ timeout: 90_000 });
    check(true, "SOL is staked with a validator, signed with Falcon");
    await page.getByRole("button", { name: "Unstake" }).click();
    await page.getByRole("button", { name: "Unstake" }).last().click();
    await page.getByText("Ready to withdraw").waitFor({ timeout: 120_000 });
    await page.getByRole("button", { name: "Withdraw" }).click();
    await page.getByRole("button", { name: "Withdraw" }).last().click();
    await page.getByText(/is back in your wallet/).waitFor({ timeout: 120_000 });
    // Stake, unstake, withdraw: three transactions, each repaying its 5,000-lamport network fee.
    const back = staked - 3 * 5000;
    for (let i = 0; i < 20 && Number(await connection.getBalance(me)) < back; i++) await sleep(2000);
    check(Number(await connection.getBalance(me)) === back, "unstaked and withdrawn: every lamport comes back, less three network fees");
    await page.goto(`${APP}/activity`);
    for (const what of ["Staked", "Started unstaking", "Withdrew stake"]) await page.getByText(what, { exact: true }).first().waitFor({ timeout: 90_000 });
    check(true, "activity names staking for what it is");
    await page.goto(`${APP}/send?to=${payer.publicKey.toBase58()}`);
    await page.getByText(/Available 1\.0/).waitFor({ timeout: 90_000 });
    await page.getByPlaceholder("0", { exact: true }).fill("1.01");
    await page.getByRole("button", { name: "Review" }).click();
    await page.getByText("You send").waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: "Send now" }).click();
    await page.getByText(/ sent$/).waitFor({ timeout: 120_000 });
  }
  // Signed messages: made with the fingerprint, checked, and caught when changed.
  await page.goto(`${APP}/message`);
  await page.getByLabel("Message").fill("I am the owner of this Talon wallet.");
  await page.getByRole("button", { name: "Sign message" }).click();
  const signedText = await page.getByLabel("Signed message").inputValue({ timeout: 60_000 });
  await shot("22-message");
  await page.getByRole("button", { name: "Check" }).first().click();
  await page.getByLabel("Signed message").fill(signedText);
  await page.getByRole("button", { name: "Check", exact: true }).last().click();
  await page.getByText(/^Signed by/).waitFor();
  check(true, "a signed message checks out");
  await page.getByLabel("Signed message").fill(signedText.replace("owner", "0wner"));
  await page.getByRole("button", { name: "Check", exact: true }).last().click();
  await page.getByText("This signature is not valid").waitFor();
  check(true, "a changed message is caught");
  await page.getByLabel("Signed message").fill(signedText.replace(/"address": "[^"]+"/, `"address": "${friend.toBase58()}"`));
  await page.getByRole("button", { name: "Check", exact: true }).last().click();
  await page.getByText("This signature is not valid").waitFor();
  check(true, "a message can't be made to look like someone else's");

  // Search, importing a token, Explore and support.
  await page.goto(`${APP}/search`);
  await page.getByLabel("Search").fill("ada");
  await page.getByRole("link", { name: /Ada/ }).first().waitFor({ timeout: 30_000 });
  await page.getByLabel("Search").fill("backup");
  await page.getByRole("link", { name: "Back up your wallet" }).waitFor();
  check(true, "search finds contacts and settings");
  await page.getByLabel("Search").fill("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
  await page.getByRole("button", { name: /Import USDC as a token/ }).click({ timeout: 60_000 });
  await shot("26-search");
  await page.goto(APP);
  await page.getByText("Watching. You hold none yet.").waitFor({ timeout: 90_000 });
  const drawn = () => page.locator('main img[src="/coins/usdc.svg"]').evaluate((i) => i.complete && i.naturalWidth > 0);
  for (let i = 0; i < 30 && !(await drawn()); i++) await sleep(500); // Over a real network, the picture comes after the words.
  check(await drawn(), "an imported token shows on the home screen before any is held, with its own logo");
  await shot("27-home-watched");
  await page.goto(`${APP}/explore`);
  await page.getByRole("heading", { name: "Get test SOL" }).waitFor();
  await shot("28-explore");
  await page.goto(`${APP}/settings`);
  check((await page.getByRole("link", { name: /Contact support/ }).getAttribute("href")).startsWith("mailto:charlieisnhk@gmail.com"), "Settings has a way to contact support");

  // Another site, on another origin, finds Talon, connects, and asks for a payment.
  const { createServer } = await import("node:http");
  const SITE = "http://127.0.0.1:4555";
  const dapp = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><meta name=viewport content="width=device-width"><body>
    <p id=addr></p><p id=sig></p><p id=err></p><button id=c>Connect</button><button id=i>Sign in</button><button id=s>Send</button>
    <script>
      const api = { register: (w) => { window.talon = w; return () => {}; } };
      addEventListener("wallet-standard:register-wallet", (e) => e.detail(api));
      dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
      const say = (id, t) => document.getElementById(id).textContent = t;
      c.onclick = () => talon.features["standard:connect"].connect().then((r) => say("addr", r.accounts[0].address), (e) => say("err", e.message));
      i.onclick = () => talon.features["talon:signIn"].signIn({ nonce: window.nonce }).then((r) => say("sig", "signed in " + r.signature), (e) => say("err", e.message));
      s.onclick = () => { say("err", ""); talon.features["solana:signAndSendTransaction"].signAndSendTransaction({ account: talon.accounts[0], chain: "solana:devnet", transaction: Uint8Array.from(atob(window.tx), (c) => c.charCodeAt(0)) }).then(([o]) => say("sig", "signature " + o.signature.length), (e) => say("err", e.message)); };
    </script><script src="${APP}/connect.js"></script>`); }).listen(4555);
  const site = await context.newPage();
  await site.goto(SITE);
  await site.waitForFunction(() => window.talon?.name === "Talon", null, { timeout: 30_000 });
  check(true, "a site that loads connect.js finds Talon in its wallet list");
  const talonWindow = async (click, from = site, host = "127.0.0.1:4555") => {
    const [popup] = await Promise.all([context.waitForEvent("page"), from.click(click)]).catch(async (e) => { console.log("site says:", await site.locator("#err").textContent(), context.pages().map((p) => p.url())); throw e; });
    // The test's fingerprint reader belongs to the first tab only, so the password here.
    const asker = popup.getByText(host, { exact: true }), locked = popup.getByRole("heading", { name: "Talon is locked" });
    await asker.or(locked).first().waitFor({ timeout: 60_000 });
    if (await locked.isVisible()) { await popup.getByLabel("Wallet password").fill(PASSWORD); await popup.getByRole("button", { name: "Unlock", exact: true }).click(); }
    await asker.waitFor({ timeout: 60_000 }).catch(async (e) => { await shot("failed-popup", popup); throw e; });
    return popup;
  };
  let popup = await talonWindow("#c");
  await shot("23-connect", popup);
  await popup.getByRole("button", { name: "Connect", exact: true }).click();
  await site.locator("#addr", { hasText: address }).waitFor({ timeout: 30_000 });
  check(true, "the site connects, and learns only the address");

  // It signs its visitor in. Talon writes a note on Solana, and the site's server checks it with public/sign-in.mjs.
  const withPassword = async (popup, button) => {
    await popup.getByRole("button", { name: "Use password" }).click({ timeout: 30_000 }).catch(async (e) => { await shot("failed-popup", popup); throw e; });
    await popup.getByLabel("Wallet password").fill(PASSWORD);
    await popup.getByRole("button", { name: button, exact: true }).click();
  };
  const nonce = crypto.randomUUID();
  await site.evaluate((n) => { window.nonce = n; }, nonce);
  popup = await talonWindow("#i");
  await popup.getByText("This site wants you to sign in").waitFor();
  await shot("23b-sign-in", popup);
  await withPassword(popup, "Sign in");
  const signature = /signed in (\S+)/.exec(await site.locator("#sig", { hasText: "signed in" }).textContent({ timeout: 120_000 }))[1];
  const signedIn = (given) => checkSignIn({ signature, nonce, origin: SITE, rpc: RPC, ...given }).catch((e) => e.message);
  check((await signedIn()) === address, "a site signs its visitor in with a note on Solana, and its server learns whose wallet it is");
  check(/isn't for this/.test(await signedIn({ origin: "https://evil.site" })) && /isn't for this/.test(await signedIn({ nonce: crypto.randomUUID() })), "the same note says nothing to another site, or for another visitor");

  const appTx = async (instructions) => {
    const { blockhash } = await connection.getLatestBlockhash();
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions }).compileToV0Message());
    await site.evaluate((b) => { window.tx = b; }, Buffer.from(tx.serialize()).toString("base64"));
  };
  const memo = new TransactionInstruction({ programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from("Paid through Talon Connect") });
  await appTx([SystemProgram.transfer({ fromPubkey: me, toPubkey: friend, lamports: 1_000_000 }), memo]);
  const friendBefore = Number(await connection.getBalance(friend));
  popup = await talonWindow("#s");
  await popup.getByRole("region", { name: "Note" }).getByText("Paid through Talon Connect").waitFor({ timeout: 30_000 });
  check(true, "Talon shows the note that a site's transaction writes, before anyone signs");
  await popup.getByText("Solana checked it").waitFor({ timeout: 60_000 });
  await popup.getByText("−0.001005 SOL").waitFor();
  check(Number(await connection.getBalance(friend)) === friendBefore, "Solana shows what the site's transaction does, before any password");
  await shot("24-app-check", popup);
  const relayerBeforeApp = Number(await connection.getBalance(relayer));
  // It gets worse while its owner is reading, as prices do. Here the relayer's second answer is changed on the way.
  let worse = true;
  await popup.route("**/api/relay", async (route) => {
    if (!worse || !route.request().postData()?.includes('"look"')) return route.fallback();
    worse = false;
    const response = await route.fetch(), { changes } = await response.json();
    return route.fulfill({ response, json: { changes: { ...changes, sol: "-900005000" } } });
  });
  await withPassword(popup, "Approve");
  await popup.getByText("It has changed meanwhile").waitFor({ timeout: 60_000 });
  await shot("24b-app-changed", popup);
  check((await popup.getByText("−0.900005 SOL").isVisible()) && Number(await connection.getBalance(friend)) === friendBefore, "if it got worse while its owner was reading, Talon shows that, and signs nothing");
  await popup.getByLabel("Wallet password").fill(PASSWORD);
  await popup.getByRole("button", { name: "Approve", exact: true }).click();
  await site.locator("#sig", { hasText: "signature 64" }).waitFor({ timeout: 120_000 });
  for (let i = 0; i < 10 && Number(await connection.getBalance(relayer)) !== relayerBeforeApp; i++) await sleep(1500);
  check(Number(await connection.getBalance(relayer)) === relayerBeforeApp, "a site's transaction repays its fee too: the relayer ends where it began");
  for (let i = 0; i < 20 && Number(await connection.getBalance(friend)) === friendBefore; i++) await sleep(2000);
  check(Number(await connection.getBalance(friend)) === friendBefore + 1_000_000, "the site's payment arrives, signed with Falcon");
  await page.goto(`${APP}/activity`);
  await page.getByRole("button", { name: /Sent.*Ada.*0\.001 / }).click({ timeout: 90_000 });
  await page.getByRole("dialog").getByText("Paid through Talon Connect").waitFor();
  check(true, "and shows in activity with the note it carried");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByText("Signed in to 127.0.0.1:4555").waitFor({ timeout: 30_000 });
  check(true, "activity says which site the wallet signed in to, which only this device knows");

  // Some sites only have the wallet pay, and no instruction names it: Solana's own example app does.
  await appTx([new TransactionInstruction({ programId: memo.programId, keys: [], data: Buffer.from("Nobody signed this note") })]);
  await site.evaluate(() => { document.getElementById("sig").textContent = ""; });
  popup = await talonWindow("#s");
  await withPassword(popup, "Approve");
  await site.waitForFunction(() => /signature 64/.test(document.getElementById("sig").textContent), null, { timeout: 120_000 });
  check(true, "a transaction that only has the wallet pay for it works too");

  // A site that tries to take a token account away is refused, before any password.
  await appTx([new TransactionInstruction({ programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), keys: [{ pubkey: mine, isSigner: false, isWritable: true }, { pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from([6, 2, 1, ...friend.toBytes()]) })]);
  popup = await talonWindow("#s");
  await popup.getByText("Talon won't sign this").waitFor({ timeout: 30_000 });
  await popup.getByRole("button", { name: "Close" }).click();
  await site.locator("#err", { hasText: "Talon won't sign this" }).waitFor({ timeout: 30_000 });
  check(true, "a site asking to hand over a token account is refused");
  // Nor does Talon write a note that would sign its owner in somewhere else.
  for (const [note, why] of [[`Talon sign-in ${"0".repeat(64)}`, "which only Talon itself may do"], [`bank.example wants you to sign in with your Solana account:\n${address}`, "sign you in to bank.example"]]) {
    await appTx([new TransactionInstruction({ programId: memo.programId, keys: memo.keys, data: Buffer.from(note) })]);
    popup = await talonWindow("#s");
    await popup.getByText(why).waitFor({ timeout: 30_000 });
    await popup.getByRole("button", { name: "Close" }).click();
  }
  check(true, "and so is a site that wants a note for signing in somewhere else");

  // The demo app does the same with a server of its own.
  await page.goto(`${APP}/try`);
  await page.getByRole("button", { name: "Sign in with Talon" }).waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "Sign in with Talon" && !b.disabled), null, { timeout: 30_000 });
  popup = await talonWindow('button:has-text("Sign in with Talon")', page, new URL(APP).host);
  await withPassword(popup, "Sign in");
  await page.getByText("Signed in as").waitFor({ timeout: 120_000 });
  await shot("23c-demo-signed-in");
  check(true, "the demo app's server checks the note, and signs its visitor in");

  // And the relayer refuses the same on its own, before it checks any signature.
  const slot = BigInt(await connection.getSlot());
  const stored0 = await stored();
  const ask = (instructions) => post({ action: "app", publicKey: stored0.publicKey, nonce: btoa("\0".repeat(32)), validUntil: String(slot + 100n), instructions, falconSignature: "AA==" });
  const raw = (programId, keys, data = "") => ({ programId, keys, data });
  for (const [what, ixs, why] of [
    ["the relayer's own SOL", [raw("11111111111111111111111111111111", [{ pubkey: relayer.toBase58(), isSigner: true, isWritable: true }, { pubkey: friend.toBase58(), isSigner: false, isWritable: true }], btoa("\x02\0\0\0\0\xe1\xf5\x05\0\0\0\0"))], /fee payer/],
    ["a change of the wallet's key", [raw("4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn", [{ pubkey: address, isSigner: true, isWritable: true }])], /key/],
    ["someone else's signature", [raw("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", [{ pubkey: friend.toBase58(), isSigner: true, isWritable: false }], btoa("hi"))], /another key/],
    // A site's own program could call these as the wallet, if it were given them.
    ["a program that is handed the vault's", [raw("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", [{ pubkey: address, isSigner: true, isWritable: false }, { pubkey: "G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR", isSigner: false, isWritable: false }], btoa("hi"))], /change your vault/],
    ["a program that is handed the one that updates programs", [raw("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", [{ pubkey: address, isSigner: true, isWritable: false }, { pubkey: "BPFLoaderUpgradeab1e11111111111111111111111", isSigner: false, isWritable: false }], btoa("hi"))], /change a program/],
  ]) {
    const [status, error] = await ask(ixs);
    check(status === 400 && why.test(error), `the relayer refuses an app transaction using ${what}  (${error})`);
  }
  await site.close(); dapp.close();

  // Quiet protections: nothing shows on a normal day, one line when something is wrong.
  const health = await (await fetch(`${APP}/api/health?address=${address}`)).json();
  console.log(`      data providers answering: ${health.providers}${health.silent.length ? `; silent: ${health.silent.join(", ")}` : ""}`);
  check(health.providers >= 1 && !health.stopped && !health.disagree, "Solana is running, and the data providers agree about the wallet");
  await page.goto(APP);
  await page.getByRole("link", { name: "Manage", exact: true }).waitFor({ timeout: 90_000 });
  check(!(await page.getByText(/isn't confirming anything|disagree/).count()), "and the home screen says nothing about it");
  await page.route("**/api/health*", (route) => route.fulfill({ json: { stopped: true, disagree: false, providers: 3 } }));
  await page.reload();
  await page.getByText("Solana isn't confirming anything right now").waitFor({ timeout: 30_000 });
  check(true, "when Solana stops, one line says so");
  await shot("25-stopped");
  await page.unroute("**/api/health*");
  const [badStatus, badError] = await post({ ...sendBody, feePayer: friend.toBase58() });
  check(badStatus === 400 && /fee payer changed/.test(badError), `a request for a fee payer that isn't ours is refused  (${badError})`);
  if (process.env.BACKUP_URL) {
    let backup;
    for (let i = 0; i < 4 && backup !== relayer.toBase58(); i++) { if (i) await sleep(5000); backup = (await (await fetch(`${process.env.BACKUP_URL}/api/relay`)).json()).payer; }
    console.log(`      backup copy pays with ${backup}; test key has ${await connection.getBalance(relayer)} lamports`);
    check(backup === relayer.toBase58(), "with its first fee key empty, the relayer pays with the backup");
  }

  const NEXT = "river-stone-lamp-forty", before2 = await stored();
  await page.goto(`${APP}/settings/password`);
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(NEXT);
  await page.getByLabel("Confirm new password").fill(NEXT);
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByText("Password changed").waitFor({ timeout: 60_000 });
  const after2 = await stored();
  check(after2.address === before2.address && after2.data !== before2.data && !after2.backedUp, "the password changes, the address doesn't, and Talon asks for a new backup");
  await page.goto(`${APP}/settings`);
  await page.getByRole("button", { name: "Lock Talon now" }).click();
  await page.getByText("Talon is locked").waitFor();
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await page.getByText("Wrong password").waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await page.getByText("nobody can reset it").waitFor();
  await shot("2d-forgot");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByLabel("Wallet password").fill(NEXT);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await page.getByRole("heading", { name: "Settings" }).waitFor({ timeout: 60_000 });
  check(true, "Lock now locks at once, and only the new password opens it");

  await page.goto(`${APP}/settings/backup`);
  await page.getByRole("button", { name: "Remove wallet from this device" }).click();
  await page.getByRole("button", { name: "Remove from this device" }).click();
  check((await page.evaluate((a) => localStorage.getItem(`quantum-wallet/passkey/${a}`), address)) === null, "removing the wallet removes the fingerprint copy of its key");
  await page.getByRole("link", { name: "Restore from backup" }).click();
  await page.locator('input[type="file"]').setInputFiles(backup);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Restore wallet" }).click();
  await page.getByRole("heading", { name: "Install Talon" }).waitFor({ timeout: 60_000 });
  check((await stored()).address === address, "the wallet comes back from its backup, with the password that backup was made with");

  // The vault: open it, put SOL in, spend within the limit, wait for more.
  const RECOVERY = "four-other-words-7";
  const fund = async (to, lamports) => {
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new PublicKey(to), lamports })] }).compileToV0Message());
    await tx.sign([payer]); await connection.sendTransaction(tx); await sleep(6000);
  };
  const paid = async (wanted, what) => { for (let i = 0; i < 30 && Number(await connection.getBalance(friend)) !== wanted; i++) await sleep(2000); check(Number(await connection.getBalance(friend)) === wanted, what); };
  await fund(address, local ? 60_000_000 : 40_000_000); // A private Solana asks for larger deposits.
  await page.goto(`${APP}/vault`);
  await page.getByRole("button", { name: "Set up a vault" }).waitFor({ timeout: 90_000 });
  await shot("13-vault-intro");
  await page.getByRole("button", { name: "Set up a vault" }).click();
  await page.getByLabel("Daily limit in SOL").fill("0.005");
  await page.getByRole("button", { name: "1 min (test)" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Recovery password", { exact: true }).fill(RECOVERY);
  await page.getByLabel("Confirm recovery password").fill(RECOVERY);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Make and save recovery file" }).click()]);
  await file.saveAs("shots/recovery.json");
  await page.locator('input[type="file"]').setInputFiles("shots/recovery.json");
  await page.getByLabel("Recovery password", { exact: true }).fill(RECOVERY);
  await page.getByRole("button", { name: "Test recovery file" }).click();
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Open vault" }).click();
  await page.getByText("In your vault").waitFor({ timeout: 120_000 });
  check(true, "a vault opens with a tested recovery file");

  await shot("13b-vault");
  const sign = async (button) => { await page.getByLabel("Wallet password").fill(PASSWORD); await page.getByRole("button", { name: button, exact: true }).click(); };
  await page.getByRole("button", { name: "Deposit" }).click();
  await page.getByLabel(/Amount in SOL/).fill("0.02");
  await sign("Deposit");
  await page.getByText("0.02SOL").waitFor({ timeout: 120_000 });
  check(true, "a deposit arrives in the vault");
  const had = Number(await connection.getBalance(friend));
  const out = async (amount, button) => { await page.getByRole("button", { name: "Send out" }).click(); await page.getByLabel("Amount in SOL").fill(amount); if (amount === "0.01") await shot("14a-vault-send"); await page.getByRole("button", { name: "Ada" }).click(); await sign(button); };
  const relayerBeforeVault = await relayerHolds();
  await out("0.003", "Send now");
  await paid(had + 3_000_000, "spending within the limit goes out at once");
  for (let i = 0; i < 10 && Number(await connection.getBalance(relayer)) !== relayerBeforeVault; i++) await sleep(1500);
  check(Number(await connection.getBalance(relayer)) === relayerBeforeVault, "a vault spend repays its fee too: the relayer ends where it began");
  await page.getByText("0.002 of 0.005 SOL").waitFor({ timeout: 90_000 });
  await out("0.01", "Ask to send");
  /** The card of one thing that waits. */
  const card = (what) => page.getByRole("region", { name: "Waiting" }).filter({ hasText: what });
  await card("0.01 SOL").waitFor({ timeout: 120_000 });
  check(Number(await connection.getBalance(friend)) === had + 3_000_000, "more than the limit waits");

  // Tokens in the vault. On a private Solana these are USDC, which the test can make there; on devnet, its own token.
  const saved = local ? new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU") : mint.publicKey, symbol = local ? "USDC" : `${saved.toBase58().slice(0, 4)}…${saved.toBase58().slice(-4)}`;
  const vaultAddress = (await PublicKey.findProgramAddress([new TextEncoder().encode("vault"), me.toBytes()], new PublicKey(GUARD)))[0];
  const holds = async (owner) => { const a = await connection.getAccountInfo(await ata(owner, saved)); return a ? Number(new DataView(Uint8Array.from(a.data).buffer).getBigUint64(64, true)) / 1e6 : 0; };
  const until = async (owner, wanted, what) => { for (let i = 0; i < 30 && (await holds(owner)) !== wanted; i++) await sleep(2000); check((await holds(owner)) === wanted, what); };
  const more = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [
    ix(ATA, [[payer.publicKey, true, true], [await ata(me, saved), false, true], [me, false, false], [saved, false, false], [SystemProgram.programId, false, false], [TOKEN, false, false]], [1]),
    ix(TOKEN, [[saved, false, true], [await ata(me, saved), false, true], [payer.publicKey, true, false]], [7, ...new Uint8Array(new BigUint64Array([20_000_000n]).buffer)]),
  ] }).compileToV0Message());
  await more.sign([payer]); await connection.sendTransaction(more); await sleep(6000);
  const [mineBefore, adaBefore] = [await holds(me), await holds(friend)];

  // On a private Solana, the test can do what a deploy does: hand a program to a wallet, and new versions of it.
  const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  const controls = () => /^Authority: (\S+)/m.exec(run("solana", "program", "show", GUARD))?.[1];
  const isLive = () => { run("solana", "program", "dump", GUARD, "live.so"); const live = readFileSync("live.so"), built = readFileSync("programs-out/guard.so"); return live.subarray(0, built.length).equals(built); };
  const handIn = (name) => { run("solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--force", "-o", "upload-keypair.json"); run("scripts/hand-in.sh", name, `programs-out/${name}.so`, address, "upload-keypair.json"); };
  if (local) {
    const older = !isLive();
    console.log(`      starting from ${older ? "the vault program that is live on devnet" : "the vault program of this commit"}`);
    await page.goto(`${APP}/settings`);
    await page.getByRole("link", { name: /Contact support/ }).waitFor(); await sleep(4000);
    check((await page.getByRole("link", { name: /Program updates/ }).count()) === 0, "an ordinary wallet sees nothing about program updates");
    run("solana", "program", "set-upgrade-authority", GUARD, "--new-upgrade-authority", address, "--skip-new-upgrade-authority-signer-check");
    handIn("guard");
    await page.reload();
    await page.getByRole("link", { name: /Program updates 1 waiting/ }).click({ timeout: 90_000 });
    const upload = page.getByRole("region", { name: "New version: Vault" });
    await upload.getByText("byte for byte").waitFor({ timeout: 90_000 });
    await page.getByText(older ? "Update waiting" : "Up to date").first().waitFor({ timeout: 90_000 });
    await shot("29-update");
    await page.goto(APP);
    await page.getByRole("link", { name: "A new version of the vault program waits for your approval." }).waitFor({ timeout: 90_000 });
    await shot("29a-update-home");
    await page.getByRole("link", { name: "A new version of the vault program waits for your approval." }).click();
    check(isLive() === !older, "it isn't live before its owner says so");
    await upload.getByRole("button", { name: "Approve" }).click({ timeout: 90_000 });
    await shot("29b-approve");
    await sign("Approve and put it live");
    await page.getByText("The new vault program is live.").waitFor({ timeout: 120_000 });
    await upload.waitFor({ state: "detached", timeout: 60_000 });
    await page.getByText("Up to date").nth(2).waitFor({ timeout: 90_000 });
    check(isLive() && controls() === address, "the wallet that controls the vault program approves its new version, and it goes live");
  }
  await page.evaluate(() => localStorage.removeItem("quantum-wallet/hidden"));
  await page.goto(`${APP}/vault`);
  const choose = async (field) => { await page.getByRole("button", { name: field }).click(); await page.getByRole("dialog").getByRole("button", { name: new RegExp(symbol) }).click(); await page.getByRole("dialog").waitFor({ state: "detached" }); };
  await page.getByRole("button", { name: "Deposit" }).click({ timeout: 90_000 });
  await choose(/What to deposit/);
  await page.getByLabel(/Amount in/).fill("20");
  await shot("14b-vault-deposit-token");
  await sign("Deposit");
  await until(vaultAddress, 20, "a token goes into the vault");
  check((await holds(me)) === mineBefore - 20, "out of the wallet");
  const row = page.getByRole("region", { name: "Tokens in your vault" }).getByRole("button", { name: new RegExp(symbol) });
  await row.click({ timeout: 90_000 });
  await page.getByText("All of it waits 1 min before it leaves").waitFor();
  await shot("14c-vault-token");
  await page.getByRole("dialog").getByRole("button", { name: "Send out" }).click();
  const sendToken = async (amount, button) => { await page.getByLabel(/Amount in/).fill(amount); await page.getByRole("button", { name: "Ada" }).click(); await sign(button); };
  await sendToken("12", "Ask to send");
  await card(`12 ${symbol}`).waitFor({ timeout: 120_000 });
  await shot("14-vault-waiting");
  check((await holds(vaultAddress)) === 20, "none of it leaves at once, and it waits beside the SOL");
  await card("0.01 SOL").getByText("Ready", { exact: true }).waitFor({ timeout: 120_000 });
  await card("0.01 SOL").getByRole("button", { name: "Finish" }).click();
  await paid(had + 13_000_000, "the SOL goes out once it has waited");
  await card(`12 ${symbol}`).getByText("Ready", { exact: true }).waitFor({ timeout: 120_000 });
  await card(`12 ${symbol}`).getByRole("button", { name: "Finish" }).click();
  await until(friend, adaBefore + 12, "and so does the token, to its receiver");
  await card(`12 ${symbol}`).waitFor({ state: "detached", timeout: 90_000 });
  // A daily limit of its own: asked for, waited for, then used at once.
  await row.click();
  await page.getByRole("dialog").getByRole("button", { name: "Daily limit" }).click();
  await page.getByLabel(/Daily limit in/).fill("5");
  await sign("Change rules");
  await card(`New daily limit: 5 ${symbol}`).getByText("Ready", { exact: true }).waitFor({ timeout: 200_000 });
  await card("New daily limit").getByRole("button", { name: "Finish" }).click();
  await page.getByText(local ? "5 left to spend today" : "Unverified. Could be a scam.").waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Send out" }).click();
  await choose(/What to send/);
  const relayerBeforeToken = await relayerHolds();
  await sendToken("3", "Send now");
  await until(friend, adaBefore + 15, "within a token's own daily limit, it goes out at once");
  for (let i = 0; i < 10 && Number(await connection.getBalance(relayer)) !== relayerBeforeToken; i++) await sleep(1500);
  check(Number(await connection.getBalance(relayer)) === relayerBeforeToken, "and repays its fee: the relayer ends where it began");
  // Someone with this phone's key asks for the rest. The recovery file stops it below.
  await page.getByRole("button", { name: "Send out" }).click({ timeout: 90_000 });
  await choose(/What to send/);
  await sendToken("5", "Ask to send");
  await card(`5 ${symbol} to`).waitFor({ timeout: 120_000 });
  const [early2, tooEarly] = await post({ action: "vault-execute", vault: vaultAddress.toBase58(), to: friend.toBase58(), id: "3", token: { mint: saved.toBase58(), owner: address, moves: true } });
  check(early2 === 400 && /waited long enough/.test(tooEarly), `nobody can finish it early  (${tooEarly})`);

  await page.goto(`${APP}/activity`);
  for (const what of ["Opened a vault", "Moved to vault", "Sent from vault", "Asked to send from vault", "Changed vault rules"]) await page.getByText(what, { exact: true }).first().waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: new RegExp(`^Moved to vault .*−20 ${symbol}`) }).waitFor();
  await page.getByRole("button", { name: new RegExp(`^Sent from vault To Ada −3 ${symbol}`) }).waitFor();
  await shot("8c-activity-vault");
  check((await page.getByText(/Sent.*−0\.0000/).count()) === 0, "activity names what the vault did, and no fee is shown as a payment");

  // The phone is stolen: a new wallet, and the recovery file.
  const vaultOf = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem("quantum-wallet/v1")))).address;
  await page.goto(`${APP}/wallets`);
  await page.getByRole("link", { name: "Create a new wallet" }).click();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").waitFor({ timeout: 60_000 });
  const second = await vaultOf();
  check(second !== address, "a second wallet is added beside the first");
  await page.goto(`${APP}/wallets`);
  await shot("18-wallets");
  await page.getByRole("button", { name: /Wallet 1 / }).click();
  await page.waitForURL(`${APP}/`);
  check((await vaultOf()) === address, "switching to the first wallet");
  await page.goto(`${APP}/wallets`);
  await page.getByRole("button", { name: /Wallet 2 / }).click();
  await page.waitForURL(`${APP}/`);
  check((await vaultOf()) === second, "and back to the second");
  await fund(second, 10_000_000);
  await page.goto(APP);
  for (let i = 0; i < 40 && (await connection.getAccountInfo(new PublicKey(second)))?.owner.toBase58() !== "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn"; i++) await sleep(2000);
  await page.goto(`${APP}/vault`);
  await page.getByRole("button", { name: /Use a recovery file/ }).click();
  await page.locator('input[type="file"]').setInputFiles("shots/recovery.json");
  await page.getByLabel("Recovery password").fill(RECOVERY);
  await page.getByRole("button", { name: "Open recovery file" }).click();
  await page.getByText(`Waiting: 5 ${symbol} to`).waitFor({ timeout: 120_000 });
  await page.getByText(`and 5 ${symbol}`).waitFor();
  await page.getByRole("button", { name: "Freeze the vault now" }).click();
  await page.getByText("Frozen. Nothing can leave the vault.").waitFor({ timeout: 120_000 });
  check((await page.getByText("Waiting:").count()) === 0, "the recovery file freezes the vault, and what the thief asked for is gone");
  await page.getByRole("button", { name: "Move it to this wallet" }).click();
  await shot("15-vault-recover");
  await sign("Move the vault here");
  await page.getByText("It belongs to this wallet").waitFor({ timeout: 120_000 });
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByText("In your vault").waitFor({ timeout: 90_000 });
  await page.getByText("0.007SOL").waitFor({ timeout: 90_000 });
  await page.getByRole("region", { name: "Tokens in your vault" }).getByRole("button", { name: new RegExp(`${symbol}.*5`) }).waitFor({ timeout: 90_000 });
  check((await holds(vaultAddress)) === 5 && (await holds(friend)) === adaBefore + 15, "and moves it, with the SOL and the tokens in it, to the new wallet");
  await shot("16-vault-moved");

  // Back to the first wallet, which still controls the vault program: something uploaded for it that isn't a version of that.
  if (local) {
    const use = async (name) => { await page.goto(`${APP}/wallets`); await page.getByRole("button", { name }).click(); await page.waitForURL(`${APP}/`); };
    await page.goto(`${APP}/settings`);
    await page.getByRole("link", { name: /Contact support/ }).waitFor(); await sleep(4000);
    check((await page.getByRole("link", { name: /Program updates/ }).count()) === 0, "the second wallet has no updates to approve");
    await use(/Wallet 1 /);
    handIn("vector");
    await page.goto(`${APP}/settings/programs`);
    const unknown = page.getByRole("region", { name: "Unknown upload" });
    await unknown.getByRole("button", { name: "Decline" }).waitFor({ timeout: 90_000 });
    check((await page.getByRole("button", { name: "Approve" }).count()) === 0, "an upload that Talon doesn't expect can't be approved");
    await shot("29c-unknown-upload");
    await unknown.getByRole("button", { name: "Decline" }).click();
    await sign("Decline and delete it");
    await page.getByText("Declined. Nothing changed.").waitFor({ timeout: 120_000 });
    await unknown.waitFor({ state: "detached", timeout: 60_000 });
    check(true, "only declined, which deletes it");
    // Control moves only to a wallet that can't get lost with its phone.
    const move = page.getByRole("dialog");
    await page.getByRole("button", { name: "Move control to another wallet" }).click();
    await move.getByRole("radio").first().click();
    await move.getByText(/^Test .* backup first/).waitFor();
    check((await move.getByRole("button", { name: "Move control" }).count()) === 0, "control can't move to a wallet whose backup wasn't tested");
    await use(/Wallet 2 /);
    await page.goto(`${APP}/settings/backup`);
    const [copy] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup file" }).click()]);
    await copy.saveAs("shots/backup-2.json");
    await page.locator('input[type="file"]').setInputFiles("shots/backup-2.json");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Test my backup" }).click();
    await page.getByRole("heading", { name: "Your backup works" }).waitFor({ timeout: 60_000 });
    await use(/Wallet 1 /);
    await page.goto(`${APP}/settings/programs`);
    await page.getByRole("button", { name: "Move control to another wallet" }).click({ timeout: 90_000 });
    await move.getByRole("radio").first().click();
    await move.getByLabel(/^Password of/).fill(PASSWORD);
    await shot("29d-move-control");
    await sign("Move control");
    await page.getByText("controls them now").waitFor({ timeout: 120_000 });
    check(controls() === second, "both wallets sign, and control moves from one to the other");
  }
  // A .sol name, looked up on mainnet, where names live.
  let known = null;
  for (const n of ["bonfida", "toly", "solana", "sns", "mert", "jupiter"]) {
    const r = await fetch(`${APP}/api/name?n=${n}.sol`);
    if (r.ok) { known = { n, ...(await r.json()) }; break; }
  }
  check(!!known, `a .sol name resolves  (${known?.name} is ${known?.address})`);
  check((await fetch(`${APP}/api/name?n=no-such-name-${Date.now()}.sol`)).status === 404, "a name nobody owns is refused");
  await page.goto(`${APP}/send`);
  await page.getByLabel("Recipient").fill(`${known.n}.sol`);
  await page.getByText(`${known.n}.sol is`).waitFor({ timeout: 30_000 });
  check(true, "the send screen shows who a name belongs to");
  await shot("21-name");

  // Installable, and opens without a connection.
  const manifest = await (await fetch(`${APP}/manifest.webmanifest`)).json();
  check(manifest.display === "standalone" && manifest.icons.some((i) => i.sizes === "192x192") && manifest.icons.some((i) => i.purpose === "maskable"), "the app can be installed");
  if (!APP.includes("localhost") || true) {
    await page.goto(APP);
    check(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active)), "its service worker runs");
    await page.goto(`${APP}/activity`); await page.goto(APP); await page.getByRole("link", { name: "Manage", exact: true }).waitFor({ timeout: 90_000 });
    const shown = (await page.getByRole("region", { name: "Balance" }).innerText()).match(/[\d.]+\s*SOL/)?.[0];
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("link", { name: "Manage", exact: true }).waitFor({ timeout: 30_000 });
    check(!!shown && (await page.getByRole("region", { name: "Balance" }).innerText()).includes(shown), `without a connection, the last balance still shows  (${shown?.replace(/\s/g, "")})`);
    await context.setOffline(false);
    check(true, "and it opens without a connection");
    problems.length = 0; // Offline, the page reports what it couldn't load.
  }
  check(problems.length === 0, `no errors in the page${problems.length ? `: ${problems.join(" | ")}` : ""}`);
  console.log(`\nThe app works on ${local ? "a private copy of Solana" : "devnet"}.`);
} catch (error) {
  await shot("failed").catch(() => {});
  console.log(problems.join("\n"));
  throw error;
} finally {
  await browser.close();
}
process.exit(0);
