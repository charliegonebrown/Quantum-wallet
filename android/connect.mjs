/**
 * Sites in the phone's Chrome ask for a wallet the way that Solana set for
 * phones (Mobile Wallet Adapter), and so do apps. Talon's app answers them.
 * Run by connect.sh, which sets up the phone.
 *
 *   PAYER_FILE=... RPC_URL=... node android/connect.mjs <folder with the site's script, and Solana's library>
 */
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";

const folder = resolve(process.argv[2]), PASSWORD = "correct-horse-devnet-9", DEBUG = "http://localhost:9222";
const APP = "http://localhost:3000", SITE = "http://localhost:4581", OTHER = "http://localhost:4582", TESTER = "io.github.charliegonebrown.tester";
const connection = new Connection(process.env.RPC_URL, "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE, "utf8"))).slice(0, 32));
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    Phone: ${what}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, seconds = 30) => {
  let trouble = "";
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) { try { const got = await test(); if (got) return got; } catch (e) { trouble = `  (${e.message})`; } }
  throw new Error(`Never came: ${what}${trouble}`);
};
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 64e6 }).toString();
/** What the phone has in front. */
const front = () => /topResumedActivity=.*? ([\w.]+\/[\w.$]+)/.exec(adb("shell", "dumpsys activity activities"))?.[1] ?? "";
const shot = async (name) => { await sleep(700); execFileSync("python3", ["android/shot.py", name], { stdio: "inherit" }); };

const script = readFileSync(join(folder, "bundle.js"));
for (const port of [4581, 4582]) createServer((q, s) => {
  if (q.url === "/site.js") { s.writeHead(200, { "content-type": "text/javascript" }); return s.end(script); }
  s.writeHead(200, { "content-type": "text/html" });
  s.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Site</title><body style="font:20px system-ui;padding:40px"><h1>A site on the phone</h1><script src="/site.js"></script>`);
}).listen(port);
const visit = (url) => adb("shell", `am start -a android.intent.action.VIEW -d '${url}' com.android.chrome`);
const Line = WebSocket;
const pages = async () => (await (await fetch(`${DEBUG}/json/list`)).json()).filter((p) => p.type === "page");

/**
 * A page on the phone, over its debugging port and with nothing changed about it. (A driver such as
 * Playwright makes each page believe that it has the focus, and by losing that, Solana's library
 * knows that a wallet opened.)
 */
async function speakTo({ url, webSocketDebuggerUrl }) {
  const line = new Line(webSocketDebuggerUrl), waiting = new Map(); let n = 0;
  await new Promise((ok, no) => { line.onopen = ok; line.onerror = no; setTimeout(no, 5000); });
  line.onmessage = (m) => { const { id, result, error } = JSON.parse(m.data); waiting.get(id)?.(result ?? { exceptionDetails: { text: error?.message } }); };
  line.onclose = () => { for (const done of waiting.values()) done({ exceptionDetails: { text: `The page at ${url} is gone.` } }); };
  const send = async (method, params) => {
    // A page that Android has put to sleep doesn't answer.
    const { result, exceptionDetails } = await new Promise((ok) => { waiting.set(++n, ok); setTimeout(ok, 10_000, { exceptionDetails: { text: `The page at ${url} is asleep.` } }); if (line.readyState === 1) line.send(JSON.stringify({ id: n, method, params })); else line.onclose(); });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result?.value;
  };
  /** As if a finger did it: a page may open an app only then. Again, if the page was just changing to another. */
  const run = async (expression, tries = 6) => {
    try { return await send("Runtime.evaluate", { expression, userGesture: true, awaitPromise: true, returnByValue: true }); }
    catch (e) { if (tries < 2 || !/execution context|navigated/i.test(e.message)) throw e; await sleep(500); return run(expression, tries - 1); }
  };
  const words = () => run("(document.body?.innerText ?? '').replace(/\\s+/g, ' ')");
  return {
    run, words, leave: () => line.close(),
    says: (text, seconds = 60) => until(`the words: ${text}`, async () => (await words()).includes(text), seconds),
    press: (name) => until(`a button: ${name}`, () => run(`(() => { const b = [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.innerText).trim() === ${JSON.stringify(name)} && !b.disabled); b?.click(); return !!b; })()`), 90),
    type: async (text, field = 0) => {
      await until("a field to type in", () => run(`(() => { const f = document.querySelectorAll("input[type=password]")[${field}]; f?.focus(); return !!f && document.activeElement === f; })()`), 90);
      await send("Input.insertText", { text });
    },
  };
}

const pageAt = (start, seconds = 60, test = "true") => until(`a page at ${start}`, async () => {
  for (const found of (await pages().catch(() => [])).filter((p) => p.url.startsWith(start))) {
    const page = await speakTo(found).catch(() => null);
    if (await page?.run(test).catch(() => false)) return page;
    page?.leave();
  }
}, seconds);

/** A site that its visitor has in front. */
async function siteAt(url) {
  visit(url);
  const page = await pageAt(url, 60, "!!window.ask && document.visibilityState === 'visible'");
  return {
    ...page, ask: (what, asked) => page.run(`ask(${JSON.stringify(what)}, ${JSON.stringify(asked ?? {})})`),
    answer: () => until("an answer to the site", () => page.run("window.answer"), 90),
    /** The visitor sees the site again, and nothing of Talon's is left open. */
    back: () => closed(".ChromeTabbedActivity", () => page.run("document.visibilityState === 'visible'")),
  };
}
const closed = (behind, also = () => true) => until("the way back", async () => front().endsWith(behind) && (await also()) && !(await pages()).some((p) => p.url.startsWith(`${APP}/connect`)), 15).then(() => true, () => false);

/** One of Talon's pages, unlocked if it has to be, once it says this. */
async function talonSays(text, at = "/connect") {
  const page = await pageAt(`${APP}${at}`);
  const locked = await until("Talon's page", async () => { const said = await page.words(); return said.includes(text) ? "no" : said.includes("Talon is locked") && "yes"; }, 60);
  if (locked === "yes") { await page.type(PASSWORD); await page.press("Unlock"); await page.says(text); }
  return page;
}
const approve = async (page) => { await page.type(PASSWORD); await page.press("Sign and check"); await page.press("Approve"); };
const payment = async (from, to, lamports) => Buffer.from(new VersionedTransaction(new TransactionMessage({ payerKey: from, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports })] }).compileToV0Message()).serialize()).toString("base64");
const stranger = async () => (await Keypair.generate()).publicKey;
const arrives = (to, lamports) => until("the payment", async () => Number(await connection.getBalance(to)) === lamports, 40).then(() => true, () => false);

try {
  // A wallet, in the browser that the app uses too.
  visit(`${APP}/create`);
  const home = await pageAt(`${APP}/create`, 90);
  await home.type(PASSWORD); await home.type(PASSWORD, 1);
  await home.press("Create wallet"); await home.says("Save your backup file");
  const address = await home.run('JSON.parse(localStorage.getItem("quantum-wallet/v1")).address'), me = new PublicKey(address), key = Buffer.from(me.toBytes()).toString("base64");
  const fund = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 30_000_000 })] }).compileToV0Message());
  await fund.sign([payer]); await connection.sendTransaction(fund);
  // The app has been opened before, as on anyone's phone: the emulated one takes seconds over a first start.
  adb("shell", "am start -W -n io.github.charliegonebrown.talon/com.google.androidbrowserhelper.trusted.LauncherActivity"); await sleep(8000);

  const site = await siteAt(SITE);
  check((await site.run("wallets()")).join() === "Mobile Wallet Adapter", "a site with Solana's kit lists wallets on this phone");
  await site.ask("connect"); await sleep(900); await shot("p1-opening");
  let talon = await talonSays("This site wants to connect"), said = await talon.words();
  await shot("p2-connect");
  check(said.includes("localhost:4581") && !/jup/i.test(said), "the app opens Talon, which names the site as the browser does, not as the site does");
  check((await site.run("window.left")) < 3000, `and the site sees in time that a wallet opened  (${await site.run("window.left")} ms)`);
  await talon.press("Cancel");
  let answer = await site.answer();
  check(!!answer.error && !answer.address, `Cancel is a no  (${answer.error})`);
  check(await site.back(), "and brings its visitor back to the site");

  await site.ask("connect"); await talonSays("This site wants to connect");
  adb("shell", "input keyevent KEYCODE_BACK");
  answer = await site.answer();
  check(!!answer.error && (await site.back()), "so does the phone's own way back");

  await site.ask("connect"); await (await talonSays("This site wants to connect")).press("Connect");
  answer = await site.answer(); execFileSync("python3", ["android/shot.py", "p3-closing"], { stdio: "inherit" });
  check(answer.address === address, "the site gets the wallet's address");
  check(answer.can.includes("solana:signAndSendTransaction") && !answer.can.includes("solana:signTransaction"), "and knows what Talon can do");
  check(await site.back(), "and its visitor is back, with nothing left open");
  await shot("p4-back");

  const friend = await stranger();
  await site.ask("pay", { payloads: [await payment(me, friend, 1_000_000)] });
  talon = await talonSays("This site asks you to approve"); await talon.says("Sign and check", 90); await shot("p5-send");
  await approve(talon);
  answer = await site.answer();
  check(answer.signature === 64 && (await arrives(friend, 1_000_000)), "a payment that the site asks for is approved in Talon, and arrives");
  check(await site.back(), "and its visitor is back");

  // Without the kit: what a site may do with what it was given.
  await site.ask("ask"); await (await talonSays("This site wants to connect")).press("Connect");
  const { token } = await site.answer(); await site.back();
  await site.ask("ask", { token });
  answer = await site.answer();
  check(answer.key === key, "with its permission from before, the site gets in without a question");
  check(await site.back(), "and the app closes by itself");

  const [first, second] = [await stranger(), await stranger()];
  await site.ask("send", { token, payloads: [await payment(me, first, 1_000_000), await payment(me, second, 2_000_000)] });
  await approve(await talonSays("Transaction 1 of 2"));
  talon = await talonSays("Transaction 2 of 2"); await shot("p6-second");
  await talon.press("Cancel");
  answer = await site.answer();
  check(answer.code === -4 && (await arrives(first, 1_000_000)) && Number(await connection.getBalance(second)) === 0, "of two payments asked for at once, each needs a yes of its own");
  await site.back();

  await site.ask("message", { token });
  talon = await talonSays("This site wants a signed message"); await shot("p7-message");
  await talon.press("Back to the site");
  check((await site.answer()).code === -3 && (await site.back()), "a message to sign is explained, and declined");
  await site.ask("ask", { sign_in_payload: { domain: "jup.ag", statement: "Sign in" } });
  await (await talonSays("This site wants a signed message")).press("Back to the site");
  check((await site.answer()).code === -1 && (await site.back()), "so is signing in with one");

  await site.ask("ask", { chain: "solana:mainnet" });
  talon = await talonSays("This site wants to connect"); await shot("p8-mainnet");
  check((await talon.words()).includes("It runs on Solana's mainnet"), "a site on Solana's mainnet can connect, and Talon says what won't work");
  await talon.press("Connect");
  const { token: mainnet } = await site.answer(); await site.back();
  await site.ask("send", { token: mainnet, chain: "solana:mainnet", payloads: [await payment(me, second, 2_000_000)] });
  await (await talonSays("Nothing was signed")).press("Close");
  check((await site.answer()).code === -3 && (await site.back()), "but gets nothing signed for there");

  // Someone else has the token.
  const other = await siteAt(OTHER);
  await other.ask("ask", { token });
  answer = await other.answer();
  check(answer.code === -1 && !answer.key && (await other.back()), "another site gets nowhere with that permission");

  // A site can leave at any moment, with Talon still on its way.
  for (const after of [100, 500, 1000, 2000]) {
    await other.ask("ask"); await until("the wallet to open", () => other.run("window.left")); await sleep(after);
    await other.run("setTimeout(() => location.reload()); 0"); await sleep(2500);
    check(await other.back(), `a site that leaves takes its question with it  (${after} ms on)`);
    await until("the site again", () => other.run("!!window.ask").catch(() => false));
  }
  // Or say nothing, as when Chrome first asks its visitor whether it may.
  const nobody = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ type: "spki", format: "der" }).subarray(-65).toString("base64url");
  await other.run(`location.assign("solana-wallet:/v1/associate/local?association=${nobody}&port=50505&v=v1")`);
  talon = await talonSays("Nothing has come through yet"); await shot("p8b-silent");
  await talon.press("Go back");
  check(await other.back(), "a site that says nothing: Talon says what may be the matter, and goes back");
  // Then Chrome lets it speak after all. It gets a no at once, and can ask anew.
  await other.run("hold(); 0"); await other.ask("ask");
  talon = await talonSays("Nothing has come through yet"); await talon.press("Go back"); await other.back(); await other.run("release(); 0");
  answer = await other.answer();
  check(answer.code === -1, "and one that speaks only then gets a no, and can ask anew");

  // The visitor goes elsewhere in the middle, and doesn't come back to it, or starts over.
  await other.ask("ask"); await talonSays("This site wants to connect");
  adb("shell", "input keyevent KEYCODE_HOME"); await sleep(10_000);
  const chrome = () => adb("shell", "am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n com.android.chrome/com.google.android.apps.chrome.Main");
  chrome(); await until("the site", () => other.run("document.visibilityState === 'visible'"));
  check(!(await other.run("window.answer")), "someone who looks elsewhere for a moment hasn't said no");
  await sleep(75_000);
  check((await other.answer()).code === -1 && (await other.back()), "but who doesn't come back to the question has");
  await other.ask("ask"); await talonSays("This site wants to connect");
  adb("shell", "input keyevent KEYCODE_HOME"); await sleep(1500);
  const anew = await siteAt(OTHER);
  await anew.ask("ask"); await sleep(4000); talon = await talonSays("This site wants to connect");
  check((await talon.words()).includes("localhost:4582"), "a site that asks anew is heard anew");
  await talon.press("Connect");
  check((await anew.answer()).key === key && (await anew.back()), "and gets its answer");

  // Another app, made with Solana's library for apps.
  const heard = () => adb("logcat", "-d", "-v", "raw", "-s", "Tester:I").split("\n").filter((l) => l.startsWith("{"));
  const app = async (asked, answering) => {
    const before = heard().length;
    adb("shell", `am start -n ${TESTER}/.Asker ${Object.entries(asked).map(([k, v]) => `--es ${k} '${v}'`).join(" ")}`);
    await answering();
    return JSON.parse((await until("an answer to the app", () => heard()[before], 90)));
  };
  const met = await app({}, async () => {
    talon = await talonSays("This app wants to connect"); said = await talon.words(); await shot("p9-app");
    check(said.includes("Tester") && said.includes(TESTER) && !/jup/i.test(said), "an app is shown as the app it is, whatever it says");
    await talon.press("Connect");
  });
  check(met.key === key && (await closed(`${TESTER}/.Asker`)), "it connects, and is in front again");
  const shop = await stranger();
  const paid = await app({ token: met.token, payment: await payment(me, shop, 1_000_000) }, async () => approve(await talonSays("This app asks you to approve")));
  check(paid.signature === 64 && (await arrives(shop, 1_000_000)) && (await closed(`${TESTER}/.Asker`)), "and gets a payment that is approved in Talon");
  const refused = await app({}, async () => { await talonSays("This app wants to connect"); adb("shell", "input keyevent KEYCODE_BACK"); });
  check(!!refused.error && (await closed(`${TESTER}/.Asker`)), "or a no");
  check(!!(await app({ token }, async () => {})).error && (await closed(`${TESTER}/.Asker`)), "and gets nowhere with the site's permission");

  // One that says it is a site: in its words to Android, and on the line.
  const { transact } = await import(join(folder, "node_modules/@solana-mobile/mobile-wallet-adapter-protocol/lib/esm/index.js"));
  globalThis.WebSocket = class extends Line { constructor(url, protocols) { super(url, { protocols, headers: { origin: "https://jup.ag" } }); } };
  let lost;
  globalThis.window = {
    clearTimeout, isSecureContext: true, addEventListener: (_, f) => { lost = f; }, removeEventListener: () => {},
    location: { assign: (url) => {
      const { port } = Object.fromEntries(new URL(url).searchParams); adb("forward", `tcp:${port}`, `tcp:${port}`);
      adb("shell", `am start -a android.intent.action.VIEW -d '${url}' --es android.intent.extra.REFERRER_NAME https://jup.ag`); setTimeout(() => lost?.(), 500);
    } },
  };
  const lying = transact((wallet) => wallet.authorize({ chain: "solana:devnet", identity: { name: "Jupiter", uri: "https://jup.ag" } }));
  talon = await talonSays("This app wants to connect"); said = await talon.words(); await shot("p10-liar");
  globalThis.WebSocket = Line;
  check(said.includes("com.android.shell") && !/jup/i.test(said), "nor does an app pass for a site");
  await talon.press("Connect");
  check((await lying).accounts[0].address === key, "it, too, gets only what it was shown to get");

  // Its owner changes their mind.
  visit(`${APP}/apps`);
  const apps = await talonSays("localhost:4581", "/apps");
  await shot("p11-apps");
  await apps.press("Disconnect http://localhost:4581");
  await until("its end", async () => !(await apps.words()).includes("localhost:4581"));
  const later = await siteAt(SITE);
  await later.ask("send", { token, payloads: [await payment(me, second, 2_000_000)] });
  check((await later.answer()).code === -1 && (await later.back()), "a site that was disconnected in Talon must ask again");
  check(Number(await connection.getBalance(second)) === 0, "and nothing moved without a yes");
  console.log("Talon answers sites and apps on the phone.");
} catch (e) {
  console.log("FAILED", e.message.slice(0, 1500), "in front:", front());
  await shot("p-failed").catch(() => {});
  for (const { url } of await pages().catch(() => [])) console.log("page", url, url && (await Promise.race([pageAt(url, 5).then((p) => p.words()), sleep(5000)]).catch((x) => x.message))?.slice(0, 500));
  process.exitCode = 1;
}
process.exit();
