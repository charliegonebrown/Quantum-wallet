// Temporary: a short walk through the live site, on devnet, with the tests' own wallet paying.
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
const APP = "https://quantum-wallet-green.vercel.app", RPC = "https://api.devnet.solana.com", PASSWORD = "correct-horse-devnet-9", RECOVERY = "four-other-words-7";
const connection = new Connection(RPC, "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
mkdirSync("shots", { recursive: true });
console.log(`      the tests hold ${Number(await connection.getBalance(payer.publicKey)) / 1e9} SOL`);
const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true }), page = await context.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/429|Failed to load resource|ERR_FAILED/.test(m.text())) problems.push(m.text()); });
const shot = async (name) => console.log(`SHOT ${name} ${(await page.screenshot({ type: "jpeg", quality: 45, scale: "css" })).toString("base64")}`);
const sign = async (button) => { await page.getByLabel("Wallet password").fill(PASSWORD); await page.getByRole("button", { name: button, exact: true }).click(); };
try {
  await page.goto(APP);
  await page.getByRole("link", { name: "Create wallet" }).click();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").waitFor({ timeout: 60_000 });
  const address = await page.evaluate(() => JSON.parse(localStorage.getItem("quantum-wallet/v1")).address), me = new PublicKey(address);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup file" }).click()]);
  await download.saveAs("shots/backup.json");
  await page.locator('input[type="file"]').setInputFiles("shots/backup.json");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Test my backup" }).click();
  await page.getByRole("heading", { name: "Install Talon" }).waitFor({ timeout: 60_000 });
  check(true, `a wallet is made on the live site  (${address})`);

  // SOL to turn it on, and three of a token that only this run knows.
  const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const ix = (programId, keys, data) => new TransactionInstruction({ programId, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Uint8Array.from(data) });
  const mint = await Keypair.generate(), mine = (await PublicKey.findProgramAddress([me.toBytes(), TOKEN.toBytes(), mint.publicKey.toBytes()], ATA))[0];
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 14_000_000 }),
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, space: 82, lamports: Number(await connection.getMinimumBalanceForRentExemption(82)), programId: TOKEN }),
    ix(TOKEN, [[mint.publicKey, false, true]], [20, 0, ...payer.publicKey.toBytes(), 0]),
    ix(ATA, [[payer.publicKey, true, true], [mine, false, true], [me, false, false], [mint.publicKey, false, false], [SystemProgram.programId, false, false], [TOKEN, false, false]], [1]),
    ix(TOKEN, [[mint.publicKey, false, true], [mine, false, true], [payer.publicKey, true, false]], [7, 3, 0, 0, 0, 0, 0, 0, 0]),
  ] }).compileToV0Message());
  await tx.sign([payer, mint]); await connection.sendTransaction(tx);
  await page.goto(APP);
  for (let i = 0; i < 60 && (await connection.getAccountInfo(me))?.owner.toBase58() !== "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn"; i++) await sleep(2000);
  await page.getByText("Unverified. Could be a scam.").waitFor({ timeout: 90_000 });
  await shot("1-home");
  check(true, "it is turned on, and shows the token");

  await page.goto(`${APP}/vault`);
  await page.getByRole("button", { name: "Set up a vault" }).click({ timeout: 90_000 });
  await page.getByLabel("Daily limit in SOL").fill("0.001");
  await page.getByRole("button", { name: "1 min (test)" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Recovery password", { exact: true }).fill(RECOVERY);
  await page.getByLabel("Confirm recovery password").fill(RECOVERY);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Make and save recovery file" }).click()]);
  await file.saveAs("shots/recovery.json");
  await page.locator('input[type="file"]').setInputFiles("shots/recovery.json");
  await page.getByLabel("Recovery password", { exact: true }).fill(RECOVERY);
  await page.getByRole("button", { name: "Test recovery file" }).click();
  await sign("Open vault");
  await page.getByText("In your vault").waitFor({ timeout: 150_000 });
  check(true, "a vault opens, with the vault program that is live now");
  const symbol = `${mint.publicKey.toBase58().slice(0, 4)}…${mint.publicKey.toBase58().slice(-4)}`;
  await page.getByRole("button", { name: "Deposit" }).click();
  await page.getByRole("button", { name: /What to deposit/ }).click({ timeout: 90_000 });
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(symbol) }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByLabel(/Amount in/).fill("2");
  await shot("2-deposit");
  await sign("Deposit");
  await page.getByRole("region", { name: "Tokens in your vault" }).getByRole("button", { name: new RegExp(`${symbol}.*2`) }).waitFor({ timeout: 150_000 });
  check(true, "a token goes in, and shows in the vault");
  await page.getByRole("button", { name: "Deposit" }).click();
  await page.getByLabel(/Amount in SOL/).fill("0.002");
  await sign("Deposit");
  await page.getByText("0.002SOL").waitFor({ timeout: 150_000 });
  await shot("3-vault");
  check(true, "SOL goes in");
  await page.getByRole("button", { name: "Send out" }).click();
  await page.getByLabel("Amount in SOL").fill("0.0006");
  await page.getByLabel("Recipient").fill(payer.publicKey.toBase58());
  await sign("Send now");
  await page.getByText("0.0014SOL").waitFor({ timeout: 150_000 });
  check(true, "and out, within the daily limit");
  await page.goto(`${APP}/settings`);
  await page.getByRole("link", { name: /Contact support/ }).waitFor(); await sleep(5000);
  check((await page.getByRole("link", { name: /Program updates/ }).count()) === 0, "an ordinary wallet sees nothing about program updates");
  await page.goto(`${APP}/settings/programs`);
  await page.getByText("Another key controls Talon's programs").waitFor({ timeout: 90_000 });
  await page.getByText("Up to date").nth(2).waitFor({ timeout: 90_000 });
  await shot("4-programs");
  check(problems.length === 0, `no errors in the page${problems.length ? `: ${problems.join(" | ")}` : ""}`);
} catch (error) { await shot("failed").catch(() => {}); console.log(problems.join("\n")); throw error; } finally { await browser.close(); }
process.exit(0);
