/**
 * The whole app in a phone-sized browser, against live devnet: create, back up,
 * test the backup, receive, send, restore. Then attacks on the relayer.
 *
 * Needs the app on APP_URL, and TEST_PAYER: a devnet key that funds the wallet.
 */
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const PASSWORD = "correct-horse-devnet-9";
const relayer = new PublicKey((await (await fetch(`${APP}/api/relay`)).json()).payer);
console.log(`      ${APP}, relayer ${relayer.toBase58()}`);
const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
mkdirSync("shots", { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = await context.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/429|Failed to load resource|ERR_FAILED/.test(m.text())) problems.push(m.text()); });
/** Saved, and printed small, so a run can be looked at from its log alone. */
const shot = async (name) => {
  await page.screenshot({ path: `shots/${name}.png`, fullPage: true });
  const small = await page.screenshot({ type: "jpeg", quality: 45, scale: "css", fullPage: true });
  console.log(`SHOT ${name} ${small.toString("base64")}`);
};
let sendBody;
page.on("request", (r) => { if (r.url().endsWith("/api/relay") && r.method() === "POST" && r.postData()?.includes('"send"')) sendBody = JSON.parse(r.postData()); });

try {
  await page.goto(APP);
  await page.getByText("A Solana wallet held by a post-quantum key").waitFor();
  await shot("1-welcome");

  await page.getByRole("link", { name: "Create wallet" }).click();
  await page.getByLabel("Password", { exact: true }).fill("aaaaaaaaaaaaaa");
  await page.getByText("Too easy to guess").waitFor();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await shot("2-create");
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").waitFor({ timeout: 60_000 });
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
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByText("Your backup works").waitFor({ timeout: 60_000 });
  check(true, "the backup opens with its password");
  await page.getByText(/An ordinary key can|with a Falcon-512 signature|Locked forever/).waitFor({ timeout: 60_000 });
  console.log(`      programs: ${await page.getByText(/An ordinary key can|with a Falcon-512 signature|Locked forever/).innerText()}`);
  await shot("3-security");

  const csp = (await page.request.get(APP)).headers()["content-security-policy"];
  check(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/.test(csp), "only this page's own scripts may run");
  const ran = await page.evaluate(() => { const s = document.createElement("div"); s.innerHTML = "<img src=x onerror='window.hacked=1'>"; document.body.append(s); return new Promise((r) => setTimeout(() => r(window.hacked === 1), 1500)); });
  check(!ran, "injected code doesn't run");
  problems.length = 0; // The browser reports the injection it just blocked.

  await page.goto(APP);
  await page.getByText("Add SOL").waitFor({ timeout: 90_000 });
  await page.getByText("Your balance shows here").waitFor({ timeout: 90_000 });
  await shot("3b-home-empty");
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
  await page.locator("svg[shape-rendering]").waitFor();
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
  await page.getByText(/\+0\.02325/).waitFor({ timeout: 90_000 });
  await shot("5-home");

  const friend = (await Keypair.generate()).publicKey;
  await page.goto(`${APP}/send`);
  await page.getByText("Available 0.02 SOL").waitFor({ timeout: 90_000 });
  await page.getByPlaceholder("0", { exact: true }).fill("0.005");
  await page.getByLabel("Recipient").fill(friend.toBase58());
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByLabel("Wallet password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await page.getByText("Wrong password").waitFor({ timeout: 60_000 });
  check(!sendBody, "a wrong password signs nothing");
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await shot("6-review");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await page.getByText("0.005 SOL sent").waitFor({ timeout: 120_000 });
  await shot("7-sent");
  check(Number(await connection.getBalance(friend)) === 5_000_000, "the Falcon-signed transfer arrives in full");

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
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.goto(`${APP}/send`);
  await page.getByText("Available 0.015 SOL").waitFor({ timeout: 90_000 });
  await page.getByPlaceholder("0", { exact: true }).fill("1,500");
  await page.getByText("Enter an amount in SOL").waitFor();
  check(true, "an ambiguous amount is refused");
  await page.getByPlaceholder("0", { exact: true }).fill("0.002");
  await page.getByLabel("Recipient").fill("4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("isn't a wallet").waitFor({ timeout: 60_000 });
  check(true, "sending to a program is refused");
  await page.getByLabel("Recipient").fill(friend.toBase58());
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByText("You send").waitFor({ timeout: 60_000 });
  await page.getByLabel("Wallet password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign and send" }).click();
  await page.getByText("0.002 SOL sent").waitFor({ timeout: 120_000 });
  check(Number(await connection.getBalance(friend)) === 7_000_000, "a lost answer is recognised as sent, so nobody pays twice");
  await page.unroute("**/api/relay");

  await page.goto(`${APP}/activity`);
  await page.getByText("−0.005").waitFor({ timeout: 90_000 });
  await shot("8-activity");

  await page.goto(`${APP}/create`);
  await page.getByRole("button", { name: "Remove wallet from this device" }).click();
  await page.getByRole("button", { name: "Remove from this device" }).click();
  await page.getByRole("button", { name: "I have a backup file" }).click();
  await page.locator('input[type="file"]').setInputFiles(backup);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Restore wallet" }).click();
  await page.getByText("Your backup works").waitFor({ timeout: 60_000 });
  check((await stored()).address === address, "the wallet comes back from its backup");
  check(problems.length === 0, `no errors in the page${problems.length ? `: ${problems.join(" | ")}` : ""}`);
  console.log("\nThe app works on devnet.");
} catch (error) {
  await shot("failed").catch(() => {});
  console.log(problems.join("\n"));
  throw error;
} finally {
  await browser.close();
}
process.exit(0);
