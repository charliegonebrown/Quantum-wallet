/**
 * A node that lies. Talon reads Solana from one node, so here is a liar in
 * between. Talon's own code reads from it, believes it and signs, as its owner
 * would. What is signed then goes to the real Solana, which has to refuse it
 * (lib/expect.ts), and for that reason. Then the same without the lie, which
 * has to work. How to run it is in harness.ts. Local only: it puts programs live.
 */
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { prepareTransfer } from "../lib/account";
import { findVaults, rentFor, uploadsFor } from "../lib/chain";
import { readConditions } from "../lib/expect";
import { GUARD, POCKET_SIZE, VAULT_SIZE, isVaultOf, readPocket, readVault, rulesAre } from "../lib/guard";
import { LIVE_HEADER, LOADER, UPLOAD_HEADER, approveUpdate, programData } from "../lib/programs";
import { TOKEN_PROGRAM, createTokenAccount, decimalsAre, tokenAccount } from "../lib/token";
import { act, balance, bytesAt, check, local, nonceOf, payer, refusals, rentOf, run, send, sleep, talon, until, wallet } from "./harness";

if (!local) throw new Error("This one is for a local validator.");

// ── The liar ─────────────────────────────────────────────────────────

type Answer = (method: string, params: any[], result: any) => any;
const truth = globalThis.fetch;
let lie: Answer | null = null;
globalThis.fetch = (async (url: any, init: any) => {
  const response = await truth(url, init);
  if (!lie || typeof init?.body !== "string") return response;
  const { method, params } = JSON.parse(init.body), answer = await response.json();
  return new Response(JSON.stringify({ ...answer, result: lie(method, params, answer.result) }));
}) as typeof fetch;
/** What Talon reads, if the node answers like this. */
async function misled<T>(answer: Answer, read: () => Promise<T>): Promise<T> { lie = answer; try { return await read(); } finally { lie = null; } }
/** The same account with other bytes at some place in it. */
const patched = (data: [string, string], at: number, bytes: Uint8Array) => { const copy = Buffer.from(data[0], "base64"); copy.set(bytes, at); return [copy.toString("base64"), "base64"]; };
const u64 = (value: bigint) => { const bytes = new Uint8Array(8); new DataView(bytes.buffer).setBigUint64(0, value, true); return bytes; };

// ── Somebody with something to lose ──────────────────────────────────

const owner = await wallet(), safe = await wallet(), thief = await wallet();
const [me, recovery, bad] = [owner, safe, thief].map((w) => w.account.address), vault = talon.address(me), theirs = talon.address(bad), maker = me.toBase58();
const fund = (to: PublicKey, lamports: number) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports });
await send([fund(me, 90_000_000), fund(vault, 30_000_000)]);
await act([owner], [talon.create(payer.publicKey, me, recovery, 2_000_000n, 86_400)]);
await act([thief], [talon.create(payer.publicKey, bad, recovery, 2_000_000n, 60)]);
const mint = await Keypair.generate(), coin = mint.publicKey, token = (data: Uint8Array, ...keys: [PublicKey, boolean, boolean][]) => new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from(data) });
await send([
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: coin, lamports: await rentOf(82), space: 82, programId: TOKEN_PROGRAM }),
  token(Uint8Array.of(20, 6, ...payer.publicKey.toBytes(), 0), [coin, false, true]), createTokenAccount(payer.publicKey, vault, coin),
  token(Uint8Array.of(7, ...u64(500_000_000n)), [coin, false, true], [tokenAccount(vault, coin), false, true], [payer.publicKey, true, false]),
  talon.openPocket(payer.publicKey, vault, coin, me),
], [mint]);
const loader = (tag: number, keys: [PublicKey, boolean, boolean][], ...data: Uint8Array[]) => new TransactionInstruction({ programId: LOADER, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.concat([Uint8Array.of(tag, 0, 0, 0), ...data]) });
const control = (from: PublicKey, to: PublicKey) => loader(4, [[programData("guard"), false, true], [from, true, false], [to, false, false]]);
await send([control(payer.publicKey, me)]);

const all = async () => [await balance(vault), await balance(bad), ...(await Promise.all([vault, talon.pocket(vault, coin), programData("guard")].map(async (a) => Buffer.from((await bytesAt(a))!).toString("base64"))))].join();
const refusedFor = refusals(all), OTHERWISE = 6001;
/** Solana has to refuse it because what its owner was told isn't so, and for nothing else. */
const refused = (what: string, work: () => Promise<unknown>) => refusedFor(what, work, OTHERWISE);
const vaults = (answer: Answer) => misled(answer, () => findVaults(maker)).then(([v]) => v);
const ofGuard = (method: string, params: any[]) => method === "getProgramAccounts" && params[0] === GUARD.toBase58() && params[1].filters.length === 2 && params[1].filters[0].memcmp?.offset === 0;

const nonsense = [null, {}, [null], [{}], [{ account: "me", length: 1 }], [{ account: maker, length: -1 }], [{ account: maker, at: 0 }], [{ account: maker, at: 0, bytes: "" }], [{ account: maker, at: 0, length: 1, hash: "AAAA" }], [{ account: maker, owner: "nobody" }], Array(9).fill({ account: maker, length: 1 })];
check(nonsense.every((raw) => { try { readConditions(raw); return false; } catch { return true; } }), "the relayer takes nothing else for a condition");

// ── Where a deposit goes ─────────────────────────────────────────────

/** As the vault's screen does it, with the vault's address from the node. */
async function deposit(to: string) {
  const { finish, messages } = prepareTransfer({ publicKey: owner.publicKey, nonce: await nonceOf(owner), to, lamports: 5_000_000n, validUntil: await until(), feePayer: payer.publicKey.toBase58(), given: isVaultOf(to, maker) });
  await send(finish([falcon.sign(messages[0], owner.secretKey)]));
}
for (const [where, address] of [["in the thief's wallet", bad], ["where the thief has one", theirs]] as const) {
  const seen = await vaults((method, params, result) => (ofGuard(method, params) ? result.map((a: object) => ({ ...a, pubkey: address.toBase58() })) : result));
  check(seen.address === address.toBase58(), `the node says that the owner's vault is ${where}`);
  await refused("a deposit there", () => deposit(seen.address));
}

// ── Rules that the owner says again without seeing them change ───────

const rules = async (at: number, bytes: Uint8Array) => vaults((method, params, result) => (ofGuard(method, params) ? result.map((a: any) => ({ ...a, account: { ...a.account, data: patched(a.account.data, at, bytes) } })) : result));
/** As the vault's screen does it: a new limit, and the rest as it is said to be. */
const limit = (v: { address: string; recovery: string; limit: bigint; delay: number }) => run({ type: "requestSettings", vault: v.address, limit: "3000000", delay: v.delay, recovery: v.recovery }, [owner], rulesAre(v.address, v));
const robbed = await rules(40, bad.toBytes()), hasty = await rules(80, u64(60n));
check(robbed.recovery === bad.toBase58() && hasty.delay === 60, "the node says that the thief has the recovery key, or that the vault waits only a minute");
await refused("a new limit that hands over the recovery key", () => limit(robbed));
await refused("a new limit that makes the wait shorter", () => limit(hasty));

// ── How much of a token ──────────────────────────────────────────────

const seen = await vaults((method, _, result) => (method === "getTokenAccountsByOwner" ? { ...result, value: result.value.map((t: any) => { t.account.data.parsed.info.tokenAmount.decimals = 9; return t; }) } : result)), [theirToken] = seen.tokens;
check(theirToken.decimals === 9, "the node says that a token with 6 decimals has 9, so 1 of it is signed for as 1,000");
const on = { vault: vault.toBase58(), mint: coin.toBase58() }, told = decimalsAre(theirToken.mint, theirToken.decimals);
await refused("a thousand times the daily limit", () => run({ type: "limitToken", ...on, limit: "1000000000", open: null }, [owner], told));
await refused("asking to send a thousand times as much", () => run({ type: "requestToken", ...on, to: bad.toBase58(), amount: "1000000000", rent: "0", open: null }, [owner], told));
await refused("sending a thousand times as much", () => run({ type: "spendToken", ...on, to: bad.toBase58(), amount: "1000000000", rent: "0" }, [owner], told));

// ── A program that isn't what it is said to be ───────────────────────

/** Uploads any bytes for a wallet to put live. Anyone can. */
async function upload(code: Uint8Array, to: PublicKey) {
  const key = await Keypair.generate(), size = UPLOAD_HEADER + code.length, by: [PublicKey, boolean, boolean] = [payer.publicKey, true, false];
  await send([SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: key.publicKey, lamports: await rentOf(size), space: size, programId: LOADER }), loader(0, [[key.publicKey, false, true], [payer.publicKey, false, false]])], [key]);
  const writes = Array.from({ length: Math.ceil(code.length / 1_000) }, (_, i) => {
    const part = code.subarray(i * 1_000, (i + 1) * 1_000), offset = new Uint8Array(4);
    new DataView(offset.buffer).setUint32(0, i * 1_000, true);
    return loader(1, [[key.publicKey, false, true], by], offset, u64(BigInt(part.length)), part);
  });
  while (writes.length) await send(writes.splice(0, 3));
  await send([loader(4, [[key.publicKey, false, true], by, [to, false, false]])]);
  return key.publicKey.toBase58();
}
const good = Uint8Array.from(readFileSync("programs-out/guard.so")), other = Uint8Array.from(readFileSync("programs-out/falcon.so")), altered = Uint8Array.from(good);
altered[altered.length >> 1] ^= 1;
/** What Talon offers to approve, if the node says that `address` holds the version it expects. */
const offered = async (address: string) => (await misled((method, params, result) => (method === "getAccountInfo" && params[0] === address ? { ...result, value: { ...result.value, data: [Buffer.concat([Buffer.from(result.value.data[0], "base64").subarray(0, UPLOAD_HEADER), good]).toString("base64"), "base64"] } } : result), () => uploadsFor(maker))).find((u) => u.address === address)!;
const approve = ({ address, given }: Awaited<ReturnType<typeof offered>>) => run({ type: "approveUpdate", program: "guard", upload: address }, [owner], given);
const evil = await offered(await upload(other, me)), nearly = await offered(await upload(altered, me));
check(evil.program === "guard" && nearly.program === "guard", "the node says that two uploads are the vault program that Talon expects: another program, and one with a single bit changed");
await refused("putting the other program live", () => approve(evil));
await refused("putting the changed one live", () => approve(nearly));

// ── What a deposit for Solana costs ──────────────────────────────────

const greedy = await misled((method, _, result) => (method === "getMinimumBalanceForRentExemption" ? 5_000_000_000 : result), () => rentFor(POCKET_SIZE)).then(() => "", (e: Error) => e.message);
check(/doesn't make sense/.test(greedy) && (await rentFor(POCKET_SIZE)) === (await rentOf(POCKET_SIZE)) && (await rentFor(VAULT_SIZE)) > 0, "Talon pays no more as a deposit than Solana ever asked");

// ── Without a lie, and without the condition ─────────────────────────

const [honest] = await findVaults(maker), had = await balance(vault);
await deposit(honest.address);
check((await balance(vault)) === had + 5_000_000, "from an honest node, a deposit arrives");
await limit(honest);
const asked = readVault((await bytesAt(vault))!).waiting;
check(asked?.kind === "settings" && asked.limit === 3_000_000n && asked.recovery === recovery.toBase58() && asked.delay === 86_400, "a new limit is asked for, and nothing else changes");
await run({ type: "limitToken", ...on, limit: "1000000", open: null }, [owner], decimalsAre(coin.toBase58(), honest.tokens[0].decimals));
const pocket = readPocket((await bytesAt(talon.pocket(vault, coin)))!, readVault((await bytesAt(vault))!).epoch);
check(pocket.waiting?.kind === "limit" && pocket.waiting.limit === 1_000_000n, "and a limit for a token");
const live = async () => Uint8Array.from((await bytesAt(programData("guard")))!.subarray(LIVE_HEADER)), runs = async (code: Uint8Array) => { const now = await live(); return Buffer.compare(now.subarray(0, code.length), code) === 0 && now.subarray(code.length).every((b) => b === 0); };
const room = other.length + LIVE_HEADER - (await bytesAt(programData("guard")))!.length;
if (room > 0) { const more = new Uint8Array(4); new DataView(more.buffer).setUint32(0, Math.max(room, 10_240), true); await send([loader(6, [[programData("guard"), false, true], [GUARD, false, true], [SystemProgram.programId, false, false], [payer.publicKey, true, true]], more)]); await sleep(1500); }
await act([owner], [approveUpdate(me, "guard", new PublicKey(evil.address))]);
await sleep(1500);
check(await runs(other), "signed without the condition, as it was before, the other program would have gone live: every vault would have been lost");
await run({ type: "approveUpdate", program: "guard", upload: await upload(good, me) }, [owner]);
await sleep(1500);
check(await runs(good), "the version that Talon expects goes live with it");
await act([owner], [control(me, payer.publicKey)]);
console.log("\nWhatever a node says, only what is so gets done.");
process.exit(0);
