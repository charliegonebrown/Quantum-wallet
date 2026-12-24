/**
 * Talon's browser extension, in Chrome's own engine, on sites that know nothing
 * of Talon: one that lets no window it opens talk back and no foreign script
 * run, one that loads Talon's line as well, and one that lies.
 *
 *   scripts/pack-extension.sh <folder> <the app's address>
 *   node tests/extension.mjs <folder>
 *
 * Needs the app on APP_URL and PAYER_FILE, as tests/app.mjs does.
 */
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { checkSignIn } from "../public/sign-in.mjs";

const APP = process.env.APP_URL ?? "http://localhost:3000", RPC = process.env.RPC_URL || "https://api.devnet.solana.com", PASSWORD = "correct-horse-devnet-9";
const connection = new Connection(RPC, "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
mkdirSync("shots", { recursive: true });

// What any site does to list wallets, and to use the one its visitor picks.
const SCRIPT = `
  const found = [], api = { register: (...w) => { found.push(...w); return () => {}; } };
  addEventListener("wallet-standard:register-wallet", (e) => e.detail(api));
  dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
  const uses = {
    connect: (w) => w.features["standard:connect"].connect().then((r) => r.accounts[0].address),
    disconnect: (w) => w.features["standard:disconnect"].disconnect().then(() => "gone"),
    signIn: (w, nonce) => w.features["talon:signIn"].signIn({ nonce }).then((r) => r.signature),
    pay: (w, tx) => w.features["solana:signAndSendTransaction"].signAndSendTransaction({ account: w.accounts[0], chain: "solana:devnet", transaction: Uint8Array.from(atob(tx), (c) => c.charCodeAt(0)) }).then(([o]) => "signature " + o.signature.length),
  };
  // Asked with no click behind it, when a site can't open a window itself.
  window.use = (what, given) => { window.answer = undefined; setTimeout(() => uses[what](found.find((w) => w.name === "Talon"), given).then((a) => (window.answer = a), (e) => (window.answer = "error: " + e.message)), 50); };
  window.found = found;`;
const serve = (port, headers, body) => createServer((q, s) => {
  if (q.url === "/site.js") { s.writeHead(200, { "content-type": "text/javascript" }); return s.end(SCRIPT); }
  s.writeHead(200, { "content-type": "text/html", ...headers }); s.end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:20px system-ui;padding:40px">${body}`);
}).listen(port);
const STRICT = "http://127.0.0.1:4561", OWN = "http://127.0.0.1:4562", LIAR = "http://127.0.0.1:4563";
serve(4561, { "cross-origin-opener-policy": "same-origin", "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'" }, `<h1>A site that never heard of Talon</h1><script src="/site.js"></script>`);
serve(4562, {}, `<h1>A site with Talon's line</h1><script src="${APP}/connect.js"></script><script src="/site.js"></script>`);
serve(4563, {}, `<h1>A site that lies</h1><script src="/site.js"></script>`);

const folder = resolve(process.argv[2]);
const context = await chromium.launchPersistentContext("", { channel: "chromium", viewport: { width: 1000, height: 780 }, acceptDownloads: true, args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`] });
const problems = [];
const shot = async (name, page) => console.log(`SHOT ${name} ${(await page.screenshot({ type: "jpeg", quality: 45, scale: "css", path: `shots/${name}.jpg` })).toString("base64")}`);
let page;
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 30_000 });
  worker.on("console", (m) => { if (m.type() === "error") problems.push(`extension: ${m.text()}`); });
  check(worker.url().endsWith("/background.js"), "the extension runs");

  // A wallet, on Talon's own site.
  page = await context.newPage();
  await page.goto(`${APP}/create`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").waitFor({ timeout: 60_000 });
  const address = await page.evaluate(() => JSON.parse(localStorage.getItem("quantum-wallet/v1")).address), me = new PublicKey(address);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup file" }).click()]);
  await download.saveAs("shots/extension-backup.json");
  await page.locator('input[type="file"]').setInputFiles("shots/extension-backup.json");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByRole("heading", { name: "Install Talon" }).waitFor({ timeout: 60_000 });
  await page.goto(`${APP}/extension`);
  await page.getByText("The extension is on").waitFor({ timeout: 30_000 });
  check(true, "Talon's site sees that the extension is on");

  const site = await context.newPage();
  site.on("pageerror", (e) => problems.push(`site: ${e.message}`));
  const visit = async (url) => { await site.goto(url); await site.waitForFunction(() => window.found?.some((w) => w.name === "Talon"), null, { timeout: 15_000 }); return site.evaluate(() => found.filter((w) => w.name === "Talon").length); };
  check((await visit(OWN)) === 1, "a site that loads Talon's line as well has it once");
  check((await visit(STRICT)) === 1, "a site that never heard of Talon has it in its wallet list");
  const answer = async () => { await site.waitForFunction(() => window.answer !== undefined, null, { timeout: 90_000 }); return site.evaluate(() => window.answer); };
  /** Does what makes a site ask, and gives the window that Talon opens for it. */
  const opened = async (asking, host) => {
    const [talon] = await Promise.all([context.waitForEvent("page", { timeout: 30_000 }), asking()]);
    talon.on("pageerror", (e) => problems.push(`talon: ${e.message}`));
    const unlock = talon.getByLabel("Wallet password"), named = talon.getByText(host, { exact: true });
    await named.or(unlock).first().waitFor({ timeout: 60_000 });
    if (!(await named.count())) { await unlock.fill(PASSWORD); await talon.getByRole("button", { name: "Unlock", exact: true }).click(); await named.waitFor({ timeout: 60_000 }); }
    return talon;
  };
  const ask = (what, given) => opened(() => site.evaluate(([w, g]) => use(w, g), [what, given]), "127.0.0.1:4561");
  const sign = async (talon, button) => { await talon.getByLabel("Wallet password").fill(PASSWORD); await talon.getByRole("button", { name: button, exact: true }).click(); };

  let talon = await ask("connect");
  await shot("30-extension-connect", talon);
  check(true, "asked without a click, Talon opens by itself and names the site");
  await site.evaluate(() => { found.find((w) => w.name === "Talon").features["talon:signIn"].signIn({ nonce: "a-second-question" }).catch((e) => (window.second = e.message)); });
  await site.waitForFunction(() => window.second === "Talon is already open. Answer there first.", null, { timeout: 15_000 });
  check(true, "a second question waits until the first is answered");
  await talon.getByRole("button", { name: "Connect", exact: true }).click();
  check((await answer()) === address, "the site connects, though its windows can't talk to it");
  if (!talon.isClosed()) await talon.waitForEvent("close", { timeout: 10_000 });
  check(talon.isClosed(), "and Talon's window closes by itself");

  const nonce = crypto.randomUUID();
  talon = await ask("signIn", nonce);
  await talon.getByText("Your wallet turns on with its first").waitFor({ timeout: 30_000 });
  check(!(await talon.getByLabel("Wallet password").count()), "a wallet that isn't on yet is told what it needs, before any password");
  const fund = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 15_000_000 })] }).compileToV0Message());
  await fund.sign([payer]); await connection.sendTransaction(fund);
  await talon.getByLabel("Wallet password").waitFor({ timeout: 90_000 });
  check(true, "once its SOL is there, it turns on in the same window");
  await shot("31-extension-sign-in", talon);
  await sign(talon, "Sign in");
  const signature = await answer();
  check((await checkSignIn({ signature, nonce, origin: STRICT, rpc: RPC })) === address, "it signs its visitor in, and the note holds");

  const friend = (await Keypair.generate()).publicKey, { blockhash } = await connection.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: [SystemProgram.transfer({ fromPubkey: me, toPubkey: friend, lamports: 1_000_000 })] }).compileToV0Message());
  talon = await ask("pay", Buffer.from(tx.serialize()).toString("base64"));
  await sign(talon, "Sign and check");
  await talon.getByRole("button", { name: "Approve" }).click({ timeout: 60_000 });
  check((await answer()) === "signature 64", "it asks for a payment, which its visitor approves in Talon");
  for (let i = 0; i < 30 && !Number(await connection.getBalance(friend)); i++) await sleep(1000);
  check(Number(await connection.getBalance(friend)) === 1_000_000, "and the payment arrives");

  await site.evaluate(() => use("disconnect")); await answer();
  talon = await ask("connect"); await talon.close();
  check((await answer()) === "error: The Talon window was closed.", "closing Talon's window says no");
  // The tab moves to another site while Talon is open. The answer must not follow it.
  talon = await ask("connect"); await visit(LIAR);
  await site.evaluate(() => { window.heard = []; addEventListener("message", (e) => heard.push(e.data)); });
  await talon.getByRole("button", { name: "Connect", exact: true }).click(); await sleep(2500);
  check((await site.evaluate(() => heard.length)) === 0, "a tab that moved on to another site doesn't get the answer");

  // That site lies: it opens Talon as the extension would, and speaks for a better known one.
  const forged = { talon: "request", id: "1", type: "connect", origin: "https://jup.ag" };
  const lie = async (open) => {
    const [window_] = await Promise.all([context.waitForEvent("page"), site.evaluate(open, [`${APP}/connect#extension`, forged])]);
    await sleep(6000);
    const said = await window_.evaluate(() => document.body.innerText);
    await window_.close();
    return said;
  };
  const direct = await lie(([url, message]) => { const w = window.open(url, "_blank", "popup"); const t = setInterval(() => (w.closed ? clearInterval(t) : w.postMessage(message, "*")), 300); });
  check(!direct.includes("jup.ag"), `a site that speaks for another is shown as itself, or not at all  (${/127\.0\.0\.1:4563/.test(direct) ? "as 127.0.0.1:4563" : "not at all"})`);
  const cut = await lie(([url, message]) => { const w = window.open("/", "_blank", "popup"); setTimeout(() => { w.opener = null; w.location = url; }, 1200); const t = setInterval(() => (w.closed ? clearInterval(t) : w.postMessage(message, "*")), 300); });
  check(!cut.includes("jup.ag") && !cut.includes("wants to connect"), "and one that hides where its window came from gets nothing");
  // Nor can a page answer itself into someone else's wallet: Talon's extension only ever repeats Talon.
  await site.evaluate(() => { window.postMessage({ talon: "answer", id: "1", address: "x" }, location.origin); window.postMessage({ talon: "ready" }, location.origin); });
  await sleep(500);
  check(!(await site.evaluate(() => heard.some((m) => m.talon === "request"))), "a site can't ask the extension what others asked");

  // On live devnet only: the example app of the wallet list that most Solana sites use. It knows nothing of Talon either.
  if (process.env.EXAMPLE) {
    const example = await context.newPage(), host = new URL(process.env.EXAMPLE).host;
    await example.goto(process.env.EXAMPLE);
    await example.getByRole("button", { name: "Select Wallet" }).first().click();
    talon = await opened(() => example.getByRole("button", { name: /^Talon/ }).click(), host);
    await talon.getByRole("button", { name: "Connect", exact: true }).click();
    // One that only has the wallet pay, and one that reads its accounts from a table on Solana.
    for (const [i, name] of ["Send Transaction (devnet)", /^Send V0 Transaction/].entries()) {
      const send = example.getByRole("button", { name });
      await send.click({ trial: true, timeout: 30_000 });
      if (!i) check(true, "Solana's own example app lists Talon, and connects");
      talon = await opened(() => send.click(), host);
      await sign(talon, "Sign and check");
      await talon.getByRole("button", { name: "Approve" }).click({ timeout: 60_000 });
      await example.getByText("Transaction successful!").first().waitFor({ timeout: 120_000 });
      await shot(`32-example-${i}`, example);
      check(true, `it sends a transaction with Talon, and sees it arrive  (${await send.innerText()})`);
      await example.reload();
    }
  }
  check(problems.length === 0, `no errors on the way${problems.length ? `: ${problems.join(" | ")}` : ""}`);
  console.log("The extension works.");
} catch (error) {
  for (const [i, p] of context.pages().entries()) await shot(`failed-extension-${i}`, p).catch(() => {});
  console.log(problems.join("\n"));
  throw error;
} finally {
  await context.close();
}
process.exit(0);
