/**
 * Three people decide about Talon's programs together, each with Talon on a
 * phone of their own, and a fourth only looks on. They give their word, take the
 * programs over, approve a version, wait, and put it live. Then something that
 * nobody expects. What GitHub does in between is scripts/council.ts, as in the
 * workflows.
 *
 * On a private copy of Solana with Squads on it, where the tests' key has two of
 * the programs, and an app that was built with NEXT_PUBLIC_COUNCIL. The council's
 * address comes from the key in CREATE_FILE.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";

const APP = process.env.APP_URL ?? "http://localhost:3000", RPC = process.env.RPC_URL ?? "http://localhost:8899", PASSWORD = "correct-horse-devnet-9", WAITS = 30;
const IDS = { vector: "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn", falcon: "Gix6vAHxfo3KAa1Pym61gEjLkT4PKnJQa1esyAA4G8FE" };
const connection = new Connection(RPC, "confirmed"), payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), long = { timeout: 120_000 };
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
const run = (command, args, env = {}) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NEXT_PUBLIC_RPC_URL: RPC, ...env } }).trim();
const council = (args, env) => { const said = run("bun", ["scripts/council.ts", ...args], env); console.log(said.split("\n").map((l) => `      ${l}`).join("\n")); return said; };
const controls = (name) => /^Authority: (\S+)/m.exec(run("solana", ["program", "show", IDS[name]]))?.[1];
/** Uploads a program for somebody, as Devnet deploy does. */
const handIn = (name, so, to) => { run("solana-keygen", ["new", "--no-bip39-passphrase", "--silent", "--force", "-o", "together-keypair.json"]); run("scripts/hand-in.sh", [name, so, to, "together-keypair.json"]); return run("solana-keygen", ["pubkey", "together-keypair.json"]); };
const there = async (address) => (await connection.getAccountInfo(new PublicKey(address))) !== null;
mkdirSync("shots", { recursive: true });

const browser = await chromium.launch(), problems = [];
/** A phone with Talon on it, and a wallet that is turned on. */
async function person(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true }), page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/429|Failed to load resource|ERR_FAILED/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  await page.goto(APP);
  await page.getByRole("link", { name: "Create wallet" }).click(long);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create wallet" }).click();
  await page.getByText("Save your backup file").waitFor(long);
  const address = (await page.evaluate(() => JSON.parse(localStorage.getItem("quantum-wallet/v1")))).address;
  const gift = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new PublicKey(address), lamports: 60_000_000 })] }).compileToV0Message());
  await gift.sign([payer]); await connection.sendTransaction(gift); await sleep(4000);
  await page.goto(APP);
  for (let i = 0; i < 60 && (await connection.getAccountInfo(new PublicKey(address)))?.owner.toBase58() !== IDS.vector; i++) await sleep(1500);
  const me = {
    name, address, page,
    shot: async (file) => { await page.screenshot({ path: `shots/${file}.png`, fullPage: true }); console.log(`SHOT ${file} ${(await page.screenshot({ type: "jpeg", quality: 45, scale: "css", fullPage: true })).toString("base64")}`); },
    /** Opens the page on updates, through Settings, and gives the card with that name. */
    card: async (label) => { await page.goto(`${APP}/settings`); await page.getByRole("link", { name: /Program updates/ }).click(long); const card = page.getByRole("region", { name: label }).first(); await card.waitFor(long); return card; },
    answer: async (label, button, says) => {
      const card = await me.card(label);
      await card.getByRole("button", { name: button, exact: true }).click(long);
      await card.getByLabel("Wallet password").fill(PASSWORD);
      await card.getByRole("button", { name: button, exact: true }).click();
      await page.getByText(says).waitFor(long);
    },
    word: async () => {
      await page.goto(`${APP}/message`);
      await page.getByLabel("Message").fill("I will approve updates to Talon");
      await page.getByLabel("Wallet password").fill(PASSWORD);
      await page.getByRole("button", { name: "Sign message" }).click();
      return page.getByLabel("Signed message").inputValue(long);
    },
  };
  return me;
}

try {
  const [ada, bola, chidi, onlooker] = [await person("Ada"), await person("Bola"), await person("Chidi"), await person("Onlooker")];
  console.log(`      ${[ada, bola, chidi].map((p) => `${p.name} ${p.address}`).join(", ")}`);
  // Ada decides alone, as the owner does today.
  for (const name of Object.keys(IDS)) run("solana", ["program", "set-upgrade-authority", IDS[name], "--new-upgrade-authority", ada.address, "--skip-new-upgrade-authority-signer-check"]);
  await ada.page.goto(`${APP}/settings/programs`);
  await ada.page.getByText("can't change without this wallet").waitFor(long);
  check((await ada.page.getByRole("region", { name: "Wallets that decide" }).count()) === 0, "a council that is named, but not there yet, changes nothing");

  // Each signs the same words in Talon, and GitHub makes the council out of these.
  council(["make", `${WAITS}`], { PROOF_1: await ada.word(), PROOF_2: await bola.word(), PROOF_3: await chidi.word() });
  const seat = council(["seat"]);
  council(["take", ...Object.keys(IDS)]);
  const takes = "Who decides: These wallets, together";
  await ada.card(takes);
  await ada.page.getByRole("region", { name: "Wallets that decide" }).getByText("Then it waits 30 s").waitFor(long);
  await ada.shot("30-council-asked");
  await ada.answer(takes, "Approve", "Approved. Another wallet has to approve it too.");
  check(controls("vector") === ada.address, "one of three approves, and nothing happens");
  // The other one is told at home.
  await bola.card(takes);
  await bola.page.goto(APP);
  await bola.page.getByRole("link", { name: "A change in who decides about Talon's programs waits for your approval." }).waitFor(long);
  await bola.shot("31-council-home");
  await bola.answer(takes, "Approve", "Approved. It can go live after 30 s.");
  const waiting = await ada.card(takes);
  await waiting.getByText(/^\d+ s left$/).waitFor(long);
  check((await waiting.getByRole("button", { name: "Hand over" }).count()) === 0, "two approve, and now it has to wait");
  await ada.shot("32-council-waits");
  await waiting.getByText("Ready", { exact: true }).waitFor(long);
  check((await (await bola.card(takes)).getByRole("button", { name: "Hand over" }).count()) === 0, "then it is up to the one who has the programs");
  await ada.answer(takes, "Hand over", "These wallets decide from now on.");
  check(Object.keys(IDS).every((name) => controls(name) === seat), "and they belong to the three together");
  await ada.page.getByText("Nobody can change Talon's").waitFor(long);
  check((await ada.page.getByRole("button", { name: "Move control to another wallet" }).count()) === 0, "which one of them can't undo");

  // A new version. Everyone can see it, and what it waits for.
  const upload = handIn("vector", "programs-out/vector.so", seat), update = "New version: Wallet";
  council(["propose", "vector", upload]);
  await onlooker.page.goto(`${APP}/settings`);
  await onlooker.page.getByRole("link", { name: /Program updates Proposed/ }).waitFor(long);
  const seen = await onlooker.card(update);
  await seen.getByText("byte for byte").waitFor();
  check((await seen.getByRole("button").count()) === 0, "somebody who has no say sees what is proposed, and nothing to press");
  await bola.answer(update, "Approve", "Approved. Another wallet has to approve it too.");
  check((await (await bola.card(update)).getByRole("button", { name: "Approve" }).count()) === 0, "nobody can approve twice");
  await chidi.answer(update, "Approve", "Approved. It can go live after 30 s.");
  await onlooker.page.goto(`${APP}/settings`);
  await onlooker.page.getByRole("link", { name: /Program updates On its way/ }).waitFor(long);
  await (await onlooker.card(update)).getByText(/^Approved\. It can go live from/).waitFor(long);
  await onlooker.shot("33-council-onlooker");
  // And if it were something that Talon doesn't know: here one byte of it arrives changed.
  const blind = onlooker.page;
  await blind.goto(`${APP}/about`);
  await blind.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.endsWith("/alarm")) localStorage.removeItem(k); });
  await blind.route(`${RPC}/**`, async (r) => {
    const asked = JSON.parse(r.request().postData() ?? "{}");
    // The votes on a proposal, and what it would do.
    if (asked.method !== "getMultipleAccounts" || asked.params[0].length !== 2 || asked.params[1].dataSlice) return r.continue();
    const response = await r.fetch(), body = await response.json(), what = body.result.value[1];
    if (what) { const bytes = Buffer.from(what.data[0], "base64"); bytes[bytes.length - 20] ^= 1; what.data[0] = bytes.toString("base64"); }
    return r.fulfill({ response, json: body });
  });
  await blind.goto(APP);
  const alarm = blind.getByRole("link", { name: /was approved that Talon doesn't know. It can happen from/ });
  await alarm.waitFor(long);
  await onlooker.shot("34-council-alarm");
  await alarm.click();
  await blind.getByRole("region", { name: "Unknown change" }).getByText("move your money out of Talon before that").waitFor(long);
  check(true, "what was approved and isn't known is said on everybody's home screen, with when it can happen");
  await blind.unrouteAll({ behavior: "ignoreErrors" });
  await (await chidi.card(update)).getByText("Ready", { exact: true }).waitFor(long);
  await chidi.shot("35-council-ready");
  await chidi.answer(update, "Put it live", "Done. It is live.");
  run("solana", ["program", "dump", IDS.vector, "together.so"]);
  const live = readFileSync("together.so"), built = readFileSync("programs-out/vector.so");
  check(live.subarray(0, built.length).equals(built) && !(await there(upload)), "two approved it, it waited, and any of the three puts it live");

  // Somebody with GitHub's key proposes another program. And two change their minds about a good one.
  const odd = handIn("vector", "programs-out/falcon.so", seat);
  let said = ""; try { council(["propose", "vector", odd]); } catch (e) { said = String(e.stderr); }
  check(/Talon doesn't read number/.test(said), "GitHub says that nobody could approve this one");
  const unknown = await ada.card("Unknown change");
  check((await unknown.getByRole("button", { name: "Approve" }).count()) === 0, "nor does Talon let anybody");
  await ada.shot("36-council-unknown");
  await ada.answer("Unknown change", "Decline", "Declined. Another wallet has to decline it too");
  await bola.answer("Unknown change", "Decline", "Declined. Nothing changes.");
  const again = handIn("falcon", "programs-out/falcon.so", seat), second = "New version: Signature check";
  council(["propose", "falcon", again]);
  await ada.answer(second, "Approve", "Approved. Another wallet has to approve it too.");
  await chidi.answer(second, "Approve", "Approved. It can go live after 30 s.");
  await bola.answer(second, "Stop it", "Another wallet has to say so too.");
  await ada.answer(second, "Stop it", "Stopped. Nothing changes.");
  await ada.page.getByRole("region", { name: second }).waitFor({ state: "detached", ...long });
  await sleep(WAITS * 1000);
  council(["finish"]);
  check(await there(again), "an update that was approved is stopped while it waits");
  check(problems.length === 0, `no errors on any of the four phones${problems.length ? `:\n${problems.join("\n")}` : ""}`);
  console.log("\nThree people decide together, in the open.");
} catch (error) {
  console.log(problems.join("\n"));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) console.log(`SHOT failed-${i} ${(await p.screenshot({ type: "jpeg", quality: 45, scale: "css" })).toString("base64")}`);
  throw error;
} finally {
  await browser.close();
}
process.exit(0);
