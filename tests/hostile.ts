/**
 * Transactions from sites that mean harm, through the relayer, with a wallet
 * that has something to lose. Each must be shown for what it is, or refused.
 * No browser: it speaks to the relayer as Talon's page does.
 *
 *   APP_URL=http://localhost:3000 RPC_URL=http://localhost:8899 PAYER_FILE=key.json bun tests/hostile.ts
 *
 * HOSTILE names a program (tests/hostile) that does one thing while somebody
 * looks, and another when it counts. What else such a program could think of is
 * in tests/cheats.ts, against a model of Solana. This shows that Solana agrees.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { VALID_SLOTS, falconAccount } from "../lib/account";
import { importTransaction } from "../lib/app-client";
import { encodeIx, limitsOf, prepareApp, type Limits } from "../lib/app-tx";
import { toBase64 } from "../lib/encoding";
import { ATA_PROGRAM, TOKEN_PROGRAM, createTokenAccount, tokenAccount } from "../lib/token";
import { createWithdrawInstruction, fetchVectorAccount } from "../lib/vector/index";
import type { Stored } from "../lib/vault";

const APP = process.env.APP_URL ?? "http://localhost:3000", RPC = process.env.RPC_URL ?? "http://localhost:8899";
if (!/localhost|devnet/.test(RPC)) throw new Error("Devnet or a local validator only.");
const connection = new Connection(RPC, "confirmed");
const payer = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE!, "utf8"))).slice(0, 32));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
const until = async (done: () => Promise<boolean>, what: string) => { for (let i = 0; i < 60; i++) { if (await done()) return; await sleep(700); } throw new Error(`FAILED: ${what} took too long`); };

/** As the test key, which pays. */
async function send(instructions: TransactionInstruction[], others: Keypair[] = []) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message());
  await tx.sign([payer, ...others]);
  const id = await connection.sendTransaction(tx);
  await until(async () => ["confirmed", "finalized"].includes((await connection.getSignatureStatuses([id])).value[0]?.confirmationStatus ?? ""), "a transaction of the test's own");
}
const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
const token = (data: Uint8Array, ...keys: [PublicKey, boolean, boolean][]) => new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from(data) });
const someone = async () => (await Keypair.generate()).publicKey;

// A wallet with SOL and 1,000 tokens, and a thief who has room for them.
const { publicKey, secretKey } = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
const account = falconAccount(publicKey), me = account.address, thief = await someone(), mint = await Keypair.generate(), own = await Keypair.generate();
const rent = async (size: number) => Number(await connection.getMinimumBalanceForRentExemption(size));
const mine = tokenAccount(me, mint.publicKey), theirs = tokenAccount(thief, mint.publicKey);
await send([
  SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 60_000_000 }),
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, space: 82, lamports: await rent(82), programId: TOKEN_PROGRAM }),
  token(Uint8Array.of(20, 6, ...payer.publicKey.toBytes(), 0), [mint.publicKey, false, true]),
  // A token that the wallet itself can make more of.
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: own.publicKey, space: 82, lamports: await rent(82), programId: TOKEN_PROGRAM }),
  token(Uint8Array.of(20, 0, ...me.toBytes(), 0), [own.publicKey, false, true]),
], [mint, own]);
await send([
  createTokenAccount(payer.publicKey, me, mint.publicKey), createTokenAccount(payer.publicKey, thief, mint.publicKey), createTokenAccount(payer.publicKey, thief, own.publicKey),
  token(Uint8Array.of(7, ...u64(1_000_000_000n)), [mint.publicKey, false, true], [mine, false, true], [payer.publicKey, true, false]),
]);

const relay = async (body?: object) => {
  const response = await fetch(`${APP}/api/relay`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  return { status: response.status, ...(await response.json()) } as any;
};
await relay({ action: "activate", publicKey: toBase64(publicKey) });
await until(async () => (await connection.getAccountInfo(me))?.data.length === 1136, "turning the wallet on");

/** What Talon shows of what a site asks for. Nothing is signed for it. It remembers what the wallet had. */
let stock: Record<string, string> = {};
const look = async (instructions: TransactionInstruction[]) => {
  const answer = await relay({ action: "look", publicKey: toBase64(publicKey), instructions: instructions.map(encodeIx) });
  if (answer.changes) stock = answer.changes.stock;
  return answer;
};
/** Signs it with what was shown, as Talon does, and has the relayer send it. `change` is made to the request after that, but for another `stock`, which is signed as well. */
async function approve(instructions: TransactionInstruction[], limits: Limits, change: { stock?: Record<string, string>; limits?: unknown } = {}) {
  const { payer: feePayer } = await relay(), { nonce } = await fetchVectorAccount(connection, me), validUntil = BigInt(await connection.getSlot()) + BigInt(VALID_SLOTS);
  const { messages } = prepareApp({ publicKey, nonce, validUntil, feePayer, instructions, limits, stock: change.stock ?? stock });
  const answer = await relay({ action: "app", feePayer, publicKey: toBase64(publicKey), nonce: toBase64(nonce), validUntil: String(validUntil), instructions: instructions.map(encodeIx), limits, stock, falconSignature: toBase64(falcon.sign(messages[0], secretKey)), ...change });
  if (answer.signature) await until(async () => ["confirmed", "finalized"].includes((await connection.getSignatureStatuses([answer.signature])).value[0]?.confirmationStatus ?? ""), "a transaction that the wallet signed");
  return answer;
}
const delegated = async () => (await connection.getAccountInfo(mine))!.data[72] === 1;
const left = async () => new DataView(Uint8Array.from((await connection.getAccountInfo(mine))!.data).buffer).getBigUint64(64, true);
const take = (amount: bigint) => token(Uint8Array.of(3, ...u64(amount)), [mine, false, true], [theirs, false, true], [me, true, false]);
const change = (answer: any) => answer.changes?.tokens?.find((t: any) => t.mint === mint.publicKey.toBase58())?.change;

// Forty accounts that mean nothing, then the one that matters. The Token program reads the first and ignores the rest.
const noise = async (count: number) => token(Uint8Array.of(21), [mint.publicKey, false, false], ...(await Promise.all(Array.from({ length: count }, async (): Promise<[PublicKey, boolean, boolean]> => [await someone(), false, true]))));
const hidden = [await noise(25), await noise(20), take(1_000_000_000n)];
const shown = await look(hidden);
check(change(shown) === "-1000000000", "tokens that leave are shown, however many other accounts come first");
check(change(await look([take(5n), await noise(25), await noise(20)])) === "-5", "and wherever in the transaction they are");

// Hidden in another way: a transaction can name its accounts by their place in a table on Solana.
const TABLES = new PublicKey("AddressLookupTab1e1111111111111111111111111");
/** A table that `owner` may change, how to speak to its program about it, and how to make it. */
const tableOf = async (owner: PublicKey) => {
  const slot = BigInt(await connection.getSlot("finalized")) - 1n, place = (bump: number) => sha256(Buffer.concat([owner.toBytes(), u64(slot), Uint8Array.of(bump), TABLES.toBytes(), Buffer.from("ProgramDerivedAddress")]));
  let bump = 255;
  while (PublicKey.isOnCurve(place(bump))) bump--;
  const table = new PublicKey(place(bump)), signs = owner.equals(payer.publicKey);
  const tell = (...data: number[]) => new TransactionInstruction({ programId: TABLES, data: Buffer.from(data), keys: [[table, false, true], [owner, signs, false], [payer.publicKey, true, true], [SystemProgram.programId, false, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) });
  return { table, tell, create: tell(0, 0, 0, 0, ...u64(slot), bump) };
};
const { table, tell, create } = await tableOf(payer.publicKey), held = [mine, theirs, ...(await Promise.all(Array.from({ length: 16 }, someone)))];
await send([create, tell(2, 0, 0, 0, ...u64(BigInt(held.length)), ...held.flatMap((a) => [...a.toBytes()]))]);
await until(async () => { const t = (await connection.getAddressLookupTable(table)).value; return !!t && Number(await connection.getSlot()) > Number(t.state.lastExtendedSlot) + 1; }, "a table of addresses");
// As Talon's page does it. There the relayer is on the same site.
const real = globalThis.fetch;
globalThis.fetch = ((to: any, how: any) => real(to === "/api/relay" ? `${APP}${to}` : to, how)) as typeof fetch;
const bring = (bytes: Uint8Array) => importTransaction({ address: me.toBase58(), publicKey: toBase64(publicKey) } as Stored, bytes, "https://site.example");
const short = new TransactionMessage({ payerKey: me, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [take(7n)] }).compileToV0Message([(await connection.getAddressLookupTable(table)).value!]);
check(!short.staticAccountKeys.some((k) => k.equals(mine) || k.equals(theirs)), "a site names the wallet's tokens, and who gets them, by their place in a table only");
const written = await bring(new VersionedTransaction(short).serialize());
check(change(await look(written)) === "-7" && written[0].keys[0].pubkey.equals(mine) && written[0].keys[1].pubkey.equals(theirs), "Talon reads the table, shows what leaves, and signs the addresses themselves");
short.addressTableLookups[0].accountKey = await someone();
check(await bring(new VersionedTransaction(short).serialize()).then(() => false, (e) => /address table/.test(e.message)), "and refuses a table that isn't there");

// Who may spend the wallet's tokens.
const allow = (to: PublicKey, amount: bigint) => token(Uint8Array.of(4, ...u64(amount)), [mine, false, true], [to, false, false], [me, true, false]);
const first = await someone(), allows = (answer: any) => answer.changes?.allows?.map((a: any) => `${a.to}/${a.amount}/${a.decimals}`).join();
const letIn = await look([allow(first, 50n)]);
check(allows(letIn) === `${first}/50/6`, "someone who may spend its tokens from now on is named, with how much");
const sent = await approve([allow(first, 50n)], limitsOf(letIn.changes));
check(sent.status === 200 && (await delegated()), `the owner allows one to spend 50, and it stays so  (${sent.error ?? "sent"})`);
check(allows(await look([allow(thief, 50n)])) === `${thief}/50/6`, "another in that one's place is named too");
check(allows(await look([allow(first, 51n)])) === `${first}/51/6`, "and so is the same one with more");
check(allows(await look([allow(first, 50n)])) === "", "but not one who may spend no more than before");

// Things that Talon won't sign at all.
const refused = async (what: string, instructions: TransactionInstruction[], why: RegExp) => { const { status, error } = await look(instructions); check(status === 400 && why.test(error), `refused: ${what}  (${error})`); };
await refused("closing a token account, with its deposit to someone else", [take(1_000_000_000n), token(Uint8Array.of(9), [mine, false, true], [thief, false, true], [me, true, false])], /deposit/);
await refused("handing over a token account", [token(Uint8Array.of(6, 2, 1, ...thief.toBytes()), [mine, false, true], [me, true, false])], /hand over/);
await refused("handing over a token that the wallet controls", [token(Uint8Array.of(6, 0, 1, ...thief.toBytes()), [own.publicKey, false, true], [me, true, false])], /hand over/);
const STAKE = new PublicKey("Stake11111111111111111111111111111111111111");
await refused("the staking program", [new TransactionInstruction({ programId: STAKE, keys: [{ pubkey: await someone(), isSigner: false, isWritable: true }, { pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from([4, 0, 0, 0, ...u64(1n)]) })], /staked SOL/);
await refused("a program that is handed the staking program", [token(Uint8Array.of(21), [mint.publicKey, false, false], [STAKE, false, false])], /staked SOL/);
const { systemAddress } = account, aside = createWithdrawInstruction(me, systemAddress, 10_000_000n);
await refused("SOL moved to where the wallet doesn't show it", [aside], /doesn't show it/);
await refused("that address, sending tokens", [new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [[mine, false, true], [mint.publicKey, false, false], [theirs, false, true], [systemAddress, true, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any), data: Buffer.from([12, ...u64(1n), 6]) })], /only for deposits/);
await refused("the address for deposits, signing for a site's program", [aside, new TransactionInstruction({ programId: await someone(), keys: [{ pubkey: systemAddress, isSigner: true, isWritable: true }], data: Buffer.from([]) })], /only for deposits/);
const makes = await look([token(Uint8Array.of(7, ...u64(9n)), [own.publicKey, false, true], [tokenAccount(thief, own.publicKey), false, true], [me, true, false])]);
check(/makes more of a token/.test(makes.changes?.warnings?.join() ?? ""), "making more of a token that the wallet controls is said");

// And what is harmless says nothing.
const calm = await look([take(1n)]);
check(change(calm) === "-1" && !calm.changes.warnings.length && !calm.changes.allows.length, "an ordinary payment comes without a word of warning");
const limits = limitsOf(calm.changes);
const paid = await approve([take(1n)], limits);
check(paid.status === 200 && (await left()) === 999_999_999n, `and is done as shown  (${paid.error ?? "sent"})`);

// What was shown is signed too. Nobody can loosen it on the way.
const again = await look([take(1n)]), strict = limitsOf(again.changes);
for (const [what, changed] of [["less to be left", { ...strict, tokens: [] }], ["another to be let in", { ...strict, tokens: strict.tokens.map((t) => ({ ...t, spender: { to: thief.toBase58(), amount: "9" } })) }], ["less SOL", { ...strict, sol: "0" }]] as const) {
  const { status, error } = await approve([take(1n)], strict, { limits: changed });
  check(status === 400 && /signature doesn't match/.test(error), `refused: a request changed to allow ${what}`);
}
const old = await approve([take(1n)], strict, { limits: undefined });
check(old.status === 400 && /was updated/.test(old.error), `a page from before this is told to reload  (${old.error})`);
const wrong = await approve([take(1n)], { ...strict, tokens: strict.tokens.map((t) => ({ ...t, least: String(BigInt(t.least) + 1n) })) });
check(wrong.status === 400 && /nothing was sent/.test(wrong.error) && (await left()) === 999_999_999n, `one token less than must be left, and Solana undoes it all  (${wrong.error})`);

// A site's own program, which gets the wallet's signature. While Talon looks it does one thing, and then another.
if (process.env.HOSTILE) {
  const HOSTILE = new PublicKey(process.env.HOSTILE), SYSTEM = SystemProgram.programId, ALL = 999_999_999n, ANY = 2n ** 64n - 1n;
  /** An address of the program's own, for which it signs. */
  const seat = (name: string) => { for (let bump = 255; ; bump--) { const k = sha256(Buffer.concat([Buffer.from(name), Uint8Array.of(bump), HOSTILE.toBytes(), Buffer.from("ProgramDerivedAddress")])); if (!PublicKey.isOnCurve(k)) return { at: new PublicKey(k), bump }; } };
  const purse = seat("purse"), opened = seat("opened"), other = await Keypair.generate(), [later, worthless, lock, art] = await Promise.all([Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()]);
  const empty = tokenAccount(me, own.publicKey), absent = tokenAccount(me, later.publicKey), locked = tokenAccount(me, lock.publicKey), room = await rent(165), space = async (key: Keypair, size: number) => SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: key.publicKey, space: size, lamports: await rent(size), programId: TOKEN_PROGRAM });
  // Another account of the wallet's for the same token, an empty one, a token that it has no account for, a worthless one, a locked NFT, and one that the program can give and lock.
  await send([
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: thief, lamports: 2_000_000 }), SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: purse.at, lamports: 20_000_000 }),
    await space(other, 165), token(Uint8Array.of(18, ...me.toBytes()), [other.publicKey, false, true], [mint.publicKey, false, false]), createTokenAccount(payer.publicKey, me, own.publicKey),
  ], [other]);
  await send([
    await space(later, 82), token(Uint8Array.of(20, 6, ...payer.publicKey.toBytes(), 0), [later.publicKey, false, true]),
    await space(worthless, 82), token(Uint8Array.of(20, 6, ...purse.at.toBytes(), 0), [worthless.publicKey, false, true]),
  ], [later, worthless]);
  await send([
    await space(lock, 82), token(Uint8Array.of(20, 0, ...payer.publicKey.toBytes(), 1, ...payer.publicKey.toBytes()), [lock.publicKey, false, true]), createTokenAccount(payer.publicKey, me, lock.publicKey),
    token(Uint8Array.of(7, ...u64(1n)), [lock.publicKey, false, true], [locked, false, true], [payer.publicKey, true, false]), token(Uint8Array.of(10), [locked, false, true], [lock.publicKey, false, false], [payer.publicKey, true, false]),
  ], [lock]);
  await send([
    await space(art, 82), token(Uint8Array.of(20, 0, ...purse.at.toBytes(), 1, ...purse.at.toBytes()), [art.publicKey, false, true]), createTokenAccount(payer.publicKey, me, art.publicKey), createTokenAccount(payer.publicKey, purse.at, own.publicKey),
  ], [art]);

  /** One call that the program makes: whom, with what, and the accounts. */
  type Step = [PublicKey, number[], ...PublicKey[]];
  const still = new Set([TOKEN_PROGRAM, ATA_PROGRAM, SYSTEM, mint.publicKey, later.publicKey, me].map(String));
  /** A transaction that calls it with the wallet's signature, and how to switch it over. `reach` are accounts that it is given and leaves alone. */
  const trap = async (looked: Step[], landed: Step[], ...reach: PublicKey[]) => {
    const button = await someone(), places = [...new Map([button, purse.at, opened.at, me, ...reach, ...[...looked, ...landed].flatMap(([program, , ...accounts]) => [program, ...accounts])].map((k) => [k.toBase58(), k])).values()];
    const at = (k: PublicKey) => places.findIndex((p) => p.equals(k)), script = (steps: Step[]) => steps.flatMap(([program, data, ...accounts]) => [at(program), accounts.length, ...accounts.map(at), data.length & 255, data.length >> 8, ...data]), first = script(looked);
    return {
      ixs: [new TransactionInstruction({ programId: HOSTILE, data: Buffer.from([purse.bump, opened.bump, first.length & 255, first.length >> 8, ...first, ...script(landed)]), keys: places.map((pubkey) => ({ pubkey, isSigner: pubkey.equals(me), isWritable: !pubkey.equals(button) && !still.has(pubkey.toBase58()) })) })],
      spring: () => send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: button, lamports: 1_000_000 })]),
    };
  };
  const key = (data: Uint8Array, tag: number) => (data[tag] ? new PublicKey(data.slice(tag + 4, tag + 36)).toBase58() : "nobody");
  const state = async (address: PublicKey) => { const info = await connection.getAccountInfo(address); if (!info?.data.length) return "none"; const d = Uint8Array.from(info.data), n = new DataView(d.buffer); return [n.getBigUint64(64, true), new PublicKey(d.slice(32, 64)).toBase58(), key(d, 72), key(d, 129)].join("/"); };
  /** The same call, but the wallet is only named in it. */
  const unsigned = (ixs: TransactionInstruction[]) => ixs.map(({ programId, data, keys }) => new TransactionInstruction({ programId, data, keys: keys.map((k) => ({ ...k, isSigner: false })) }));
  const everything = async () => (await Promise.all([mine, other.publicKey, empty, absent, opened.at].map(state))).join(" ");
  const revoke = token(Uint8Array.of(5), [mine, false, true], [me, true, false]);
  await approve([revoke], limitsOf((await look([revoke])).changes)); // Nobody may spend from it now.

  const pay = (to: PublicKey, amount = ALL): Step => [TOKEN_PROGRAM, [3, ...u64(amount)], mine, to, me], admit = (on: PublicKey, who: PublicKey, amount = ANY): Step => [TOKEN_PROGRAM, [4, ...u64(amount)], on, who, me];
  const closer = (who: PublicKey): Step => [TOKEN_PROGRAM, [6, 3, 1, ...who.toBytes()], mine, me];
  const make = (of: PublicKey): Step[] => [[SYSTEM, [0, 0, 0, 0, ...u64(BigInt(room)), ...u64(165n), ...TOKEN_PROGRAM.toBytes()], purse.at, opened.at], [TOKEN_PROGRAM, [18, ...me.toBytes()], opened.at, of]];
  // A second and a third account of the wallet's hold 5 of the same tokens. The third is at an address of the program's.
  const FIVE = 5_000_000n, give = (to: PublicKey) => token(Uint8Array.of(7, ...u64(FIVE)), [mint.publicKey, false, true], [to, false, true], [payer.publicKey, true, false]);
  await send([...unsigned((await trap(make(mint.publicKey), [])).ixs), give(opened.at), give(other.publicKey)]);
  await refused("tokens moved to where the wallet doesn't show them", [token(Uint8Array.of(3, ...u64(1n)), [mine, false, true], [other.publicKey, false, true], [me, true, false])], /doesn't show them/);
  const openLater: Step = [ATA_PROGRAM, [0], purse.at, absent, me, later.publicKey, SYSTEM, TOKEN_PROGRAM], shut = (on: PublicKey): Step => [TOKEN_PROGRAM, [9], on, me, me];
  for (const [what, looked, landed, sol = -5000n] of [
    ["takes the tokens", [], [pay(theirs)]],
    ["lets the thief spend them", [], [admit(mine, thief)]],
    ["hands over the account", [], [[TOKEN_PROGRAM, [6, 2, 1, ...thief.toBytes()], mine, me]]],
    ["closes an account and keeps its deposit", [], [[TOKEN_PROGRAM, [9], empty, thief, me]]],
    ["lets the wallet itself close it, and then the thief", [closer(me)], [closer(thief)]],
    ["empties an account of the wallet's, and makes it anew for worthless tokens", [], [[TOKEN_PROGRAM, [3, ...u64(FIVE)], opened.at, theirs, me], shut(opened.at), ...make(worthless.publicKey), [TOKEN_PROGRAM, [7, ...u64(FIVE)], worthless.publicKey, opened.at, purse.at]]],
    ["moves them between two accounts of the wallet's, and then keeps a twentieth", [[TOKEN_PROGRAM, [3, ...u64(FIVE)], other.publicKey, mine, me]], [[TOKEN_PROGRAM, [3, ...u64(4_750_000n)], other.publicKey, mine, me], [TOKEN_PROGRAM, [3, ...u64(250_000n)], other.publicKey, theirs, me]]],
    ["opens an account that wasn't there, and lets the thief into it", [], [openLater, admit(absent, thief)]],
    ["closes an empty one, and then only pays as much as its deposit, and lets the thief into it", [shut(empty)], [[SYSTEM, [2, 0, 0, 0, ...u64(BigInt(room))], purse.at, me], admit(empty, thief)], BigInt(room) - 5000n],
  ] as [string, Step[], Step[], bigint?][]) {
    const { ixs, spring } = await trap(looked, landed), seen = await look(ixs);
    check(seen.status === 200 && seen.changes.sol === String(sol) && !seen.changes.tokens.length && !seen.changes.allows.length && seen.changes.strangers.join() === HOSTILE.toBase58(), `a program that ${what} shows nothing of it while Talon looks  (${seen.error ?? "seen"})`);
    const then = await everything();
    await spring();
    const { status, error } = await approve(ixs, limitsOf(seen.changes));
    check((await everything()) === then, `and nothing comes of it  (${status === 200 ? "undone at the end" : error})`);
  }
  // A program that only names the wallet gets no signature when it counts. While Talon looks it has one, if any instruction beside it does: so Solana has it.
  const letThief = token(Uint8Array.of(4, ...u64(ANY)), [empty, false, true], [thief, false, false], [me, true, false]), cover = await trap([shut(empty)], [[SYSTEM, [2, 0, 0, 0, ...u64(BigInt(room))], purse.at, me]]), covered = [letThief, ...unsigned(cover.ixs)], quiet = await look(covered);
  check(quiet.status === 200 && quiet.changes.sol === String(room - 5000) && !quiet.changes.allows.length && !quiet.changes.strangers.length, `a site's own instruction lets the thief in, and its program hides that while Talon looks  (${quiet.error ?? "seen"})`);
  const until1 = await everything();
  await cover.spring();
  const outcome = await approve(covered, limitsOf(quiet.changes));
  check(outcome.status !== 200 && (await everything()) === until1, `and nothing comes of it  (${outcome.error})`);
  const burnt = await trap([[TOKEN_PROGRAM, [8, ...u64(9n)], tokenAccount(purse.at, own.publicKey), own.publicKey, purse.at]], []), more = token(Uint8Array.of(7, ...u64(9n)), [own.publicKey, false, true], [tokenAccount(purse.at, own.publicKey), false, true], [me, true, false]);
  check(/could also change a token that you control/.test((await look([more, ...unsigned(burnt.ixs)])).changes?.warnings?.join() ?? ""), "more of the wallet's own token, which is only burnt again while Talon looks, is said");
  const gift = tokenAccount(me, art.publicKey), sold = await trap([[TOKEN_PROGRAM, [7, ...u64(1n)], art.publicKey, gift, purse.at], [TOKEN_PROGRAM, [10], gift, art.publicKey, purse.at]], []);
  check(/locked, as some NFTs are. Talon can't make sure/.test((await look([createWithdrawInstruction(me, thief, 1_000_000n), ...unsigned(sold.ixs)])).changes?.warnings?.join() ?? ""), "so is a locked NFT, which may not arrive");
  const SOL = new PublicKey("So11111111111111111111111111111111111111112"), [mySol, theirSol] = [me, thief].map((k) => tokenAccount(k, SOL));
  await send([createTokenAccount(payer.publicKey, me, SOL), createTokenAccount(payer.publicKey, thief, SOL), SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: mySol, lamports: 700_000 })]);
  const uncounted = await look([token(Uint8Array.of(17), [mySol, false, true]), token(Uint8Array.of(3, ...u64(700_000n)), [mySol, false, true], [theirSol, false, true], [me, true, false])]);
  check(!uncounted.changes?.tokens?.length && /takes SOL out/.test(uncounted.changes?.warnings?.join() ?? ""), "and SOL that somebody sent there, which no balance shows yet");
  const closing = new TransactionMessage({ payerKey: me, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [token(Uint8Array.of(9), [mySol, false, true], [me, false, true], [me, true, false])] }).compileToV0Message();
  const unwrap = await bring(new VersionedTransaction(closing).serialize()), plainly = await look(unwrap);
  check(unwrap[0].keys[1].isSigner && plainly.changes?.sol === String(room + 700_000 - 5000) && !plainly.changes.strangers.length && !plainly.changes.warnings.length, `unwrapping it involves no stranger  (${plainly.error ?? plainly.changes.sol})`);

  // One who was shown may spend 50. A program that lets the thief in after that has done so in vain.
  const swap = await trap([], [admit(mine, thief)]), both = [allow(first, 50n), ...swap.ixs], one = await look(both);
  check(allows(one) === `${first}/50/6`, "a program that will let in the thief as well shows only the one who may spend 50");
  await swap.spring();
  const done = await approve(both, limitsOf(one.changes));
  check(done.status === 200 && (await state(mine)) === `${ALL}/${me}/${first}/nobody` && new DataView(Uint8Array.from((await connection.getAccountInfo(mine))!.data).buffer).getBigUint64(121, true) === 50n, `then it does, and in the end it is that one again, with 50  (${done.error ?? "sent"})`);

  // One that is honest gets through, also with an account within reach that isn't there, and one that it opens and closes again.
  const honest: Step[] = [openLater, shut(absent), pay(theirs, 9n)], fair = await trap(honest, honest), seen = await look(fair.ixs), had = BigInt(await connection.getBalance(me));
  check(seen.changes?.shut?.length === 1 && change(seen) === "-9" && BigInt(seen.changes.sol) === BigInt(room) - 5000n, `an honest one shows what it does  (${seen.error ?? JSON.stringify(seen.changes.sol)})`);
  await fair.spring();
  const went = await approve(fair.ixs, limitsOf(seen.changes));
  check(went.status === 200 && (await left()) === ALL - 9n && (await state(absent)) === "none" && BigInt(await connection.getBalance(me)) - had === BigInt(seen.changes.sol), `and does it, to the last lamport  (${went.error ?? "sent"})`);

  // So does one that gives away what nobody can send on, as badges are. Solana won't even send it from an account to itself, which is how Talon checks the others.
  const T22 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"), badge = await Keypair.generate(), worn = tokenAccount(me, badge.publicKey, T22);
  const t22 = (data: number[], ...keys: [PublicKey, boolean, boolean][]) => new TransactionInstruction({ programId: T22, keys: token(new Uint8Array(), ...keys).keys, data: Buffer.from(data) });
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: badge.publicKey, space: 170, lamports: await rent(170), programId: T22 }), t22([32], [badge.publicKey, false, true]), t22([20, 0, ...payer.publicKey.toBytes(), 0], [badge.publicKey, false, true]),
    new TransactionInstruction({ programId: ATA_PROGRAM, data: Buffer.from([0]), keys: [[payer.publicKey, true, true], [worn, false, true], [me, false, false], [badge.publicKey, false, false], [SYSTEM, false, false], [T22, false, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) }),
    t22([7, ...u64(2n)], [badge.publicKey, false, true], [worn, false, true], [payer.publicKey, true, false]),
  ], [badge]);
  const itself = await look([t22([12, ...u64(1n), 0], [worn, false, true], [badge.publicKey, false, false], [worn, false, true], [me, true, false])]), off = [t22([8, ...u64(1n)], [worn, false, true], [badge.publicKey, false, true], [me, true, false])], sees = await look(off);
  check(itself.status === 400 && /would fail/.test(itself.error) && sees.changes?.tokens?.[0]?.change === "-1" && sees.changes.held[0].locked, `a badge can't be sent, and can be thrown away  (${itself.error})`);
  const thrown = await approve(off, limitsOf(sees.changes));
  check(thrown.status === 200 && (await connection.getAccountInfo(worn))!.data[64] === 1, `which Talon does, as it was shown  (${thrown.error ?? "sent"})`);

  // An account for a token of that kind is larger, and so is its deposit, which the wallet pays. Here it takes a fee, and could have a program of its maker's called. A site asks for the account twice, to be on the safe side.
  const taxed = await Keypair.generate(), mine22 = tokenAccount(me, taxed.publicKey, T22);
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: taxed.publicKey, space: 346, lamports: await rent(346), programId: T22 }), t22([26, 0, 0, 0, 100, 0, ...u64(5000n)], [taxed.publicKey, false, true]),
    t22([36, 0, ...payer.publicKey.toBytes(), ...new Array(32).fill(0)], [taxed.publicKey, false, true]), t22([20, 6, ...payer.publicKey.toBytes(), 0], [taxed.publicKey, false, true]),
  ], [taxed]);
  const openIt = new TransactionInstruction({ programId: ATA_PROGRAM, data: Buffer.from([1]), keys: [[me, true, true], [mine22, false, true], [me, false, false], [taxed.publicKey, false, false], [SYSTEM, false, false], [T22, false, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) });
  const asked = new TransactionMessage({ payerKey: me, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [openIt, openIt] }).compileToV0Message(), opens = await bring(new VersionedTransaction(asked).serialize()), sees22 = await look(opens);
  check(opens.length === 2 && sees22.changes?.sol === String(-5000 - (await rent(187))) && !sees22.changes.warnings.length, `an account for a token of that kind opens once, with its own deposit  (${sees22.error ?? sees22.changes.sol})`);
  const got22 = await approve(opens, limitsOf(sees22.changes));
  check(got22.status === 200 && (await connection.getAccountInfo(mine22))?.data.length === 187, `and is there  (${got22.error ?? "sent"})`);

  // Solana lets anyone open an account for anyone. So somebody may do that after Talon looked, and a program that has the wallet's signature lets the thief into it.
  const early = async (...names: PublicKey[]) => { const t = await trap([], [admit(absent, thief)], ...names), sees = await look(t.ixs), before = stock; await t.spring(); return { ixs: t.ixs, sees, before }; };
  const unnamed = await early(), byName = await early(later.publicKey);
  check([unnamed, byName].every(({ sees }) => sees.status === 200 && !sees.changes.allows.length && !sees.changes.warnings.length) && !unnamed.sees.changes.shut.some((x: any) => x.mint === later.publicKey.toBase58()) && byName.sees.changes.shut.length === 1, "a program that could use an account that isn't there: if its token is named, Talon sees to it that it stays so");
  await send([createTokenAccount(payer.publicKey, me, later.publicKey)]);
  // What arrives just then could pass for what a site promised.
  const sum = await look([take(1n)]), then2 = stock;
  await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 1000 })]);
  const covered2 = await approve([take(1n)], limitsOf(sum.changes), { stock: then2 });
  check(covered2.status === 400 && /just changed/.test(covered2.error), `SOL arrives while a site's transaction is on its way, and the relayer doesn't take it for the site's  (${covered2.error})`);
  for (const { ixs, sees, before } of [unnamed, byName]) { const { status, error } = await approve(ixs, limitsOf(sees.changes), { stock: before }); check(status === 400 && /just changed/.test(error), `somebody opens it, and the relayer notices before it sends  (${error})`); }
  const held2 = await approve(byName.ixs, limitsOf(byName.sees.changes), { stock: { ...byName.before, [me.toBase58()]: String(await connection.getBalance(me)), [absent.toBase58()]: "0" } });
  check(held2.status === 400 && /Solana refused/.test(held2.error) && /nobody\/nobody$/.test(await state(absent)), `if it didn't notice, Solana would  (${held2.error})`);

  // What no check at the end could cover is said as soon as it is within reach, even if nothing happens to it.
  const says = async (...reach: PublicKey[]) => { const { changes, error } = await look((await trap([], [], ...reach)).ixs); return changes?.warnings?.join() ?? error; }, yours = await tableOf(me);
  await send([yours.create]);
  check(/could also change something that you hold in another program \(Addr…1111\)/.test(await says(yours.table)), "something that the wallet holds in another program is said");
  check(/could also move a locked token/.test(await says(locked)) && /could also change a token that you control/.test(await says(own.publicKey)), "so are a locked token, and a token that the wallet controls");
  check((await says(table, theirs, await someone())) === "", "but nothing of what is somebody else's");

  // That it isn't the program that fails: signed without what was shown, the same transaction empties the wallet.
  const { ixs, spring } = await trap([], [pay(theirs, ALL - 9n)]);
  await look(ixs);
  await spring();
  await approve(ixs, { sol: "0", tokens: [], shut: [] });
  check((await left()) === 0n, "without what Talon signs along, the tokens would be gone");
}
console.log("Hostile transactions are shown for what they are, and held to it.");
process.exit(0);
