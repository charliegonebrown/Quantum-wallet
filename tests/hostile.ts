/**
 * Transactions from sites that mean harm, through the relayer, with a wallet
 * that has something to lose. Each must be shown for what it is, or refused.
 * No browser: it speaks to the relayer as Talon's page does.
 *
 *   APP_URL=http://localhost:3000 RPC_URL=http://localhost:8899 PAYER_FILE=key.json bun tests/hostile.ts
 *
 * HOSTILE names a program (tests/hostile) that does nothing while somebody looks.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { VALID_SLOTS, falconAccount } from "../lib/account";
import { importTransaction } from "../lib/app-client";
import { encodeIx, limitsOf, prepareApp, type Limits } from "../lib/app-tx";
import { toBase64 } from "../lib/encoding";
import { TOKEN_PROGRAM, createTokenAccount, tokenAccount } from "../lib/token";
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

/** What Talon shows of what a site asks for. Nothing is signed for it. */
const look = (instructions: TransactionInstruction[]) => relay({ action: "look", publicKey: toBase64(publicKey), instructions: instructions.map(encodeIx) });
/** Signs it with what was shown, as Talon does, and has the relayer send it. `change` is made to the request after that. */
async function approve(instructions: TransactionInstruction[], limits: Limits, change: object = {}) {
  const { payer: feePayer } = await relay(), { nonce } = await fetchVectorAccount(connection, me), validUntil = BigInt(await connection.getSlot()) + BigInt(VALID_SLOTS);
  const { messages } = prepareApp({ publicKey, nonce, validUntil, feePayer, instructions, limits });
  const answer = await relay({ action: "app", feePayer, publicKey: toBase64(publicKey), nonce: toBase64(nonce), validUntil: String(validUntil), instructions: instructions.map(encodeIx), limits, falconSignature: toBase64(falcon.sign(messages[0], secretKey)), ...change });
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
const TABLES = new PublicKey("AddressLookupTab1e1111111111111111111111111"), slot = BigInt(await connection.getSlot("finalized")) - 1n;
/** A table that `owner` may change, and how to speak to its program about it. */
const tableOf = (owner: PublicKey) => {
  const place = (bump: number) => sha256(Buffer.concat([owner.toBytes(), u64(slot), Uint8Array.of(bump), TABLES.toBytes(), Buffer.from("ProgramDerivedAddress")]));
  let bump = 255;
  while (PublicKey.isOnCurve(place(bump))) bump--;
  const table = new PublicKey(place(bump)), signs = owner.equals(payer.publicKey);
  return { table, bump, tell: (...data: number[]) => new TransactionInstruction({ programId: TABLES, data: Buffer.from(data), keys: [[table, false, true], [owner, signs, false], [payer.publicKey, true, true], [SystemProgram.programId, false, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) }) };
};
const { table, bump, tell } = tableOf(payer.publicKey), held = [mine, theirs, ...(await Promise.all(Array.from({ length: 16 }, someone)))];
await send([tell(0, 0, 0, 0, ...u64(slot), bump), tell(2, 0, 0, 0, ...u64(BigInt(held.length)), ...held.flatMap((a) => [...a.toBytes()]))]);
await until(async () => { const t = (await connection.getAddressLookupTable(table)).value; return !!t && (await connection.getSlot()) > t.state.lastExtendedSlot + 1; }, "a table of addresses");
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
await refused("the address for deposits, signing for a site's program", [aside, new TransactionInstruction({ programId: await someone(), keys: [{ pubkey: systemAddress, isSigner: true, isWritable: true }], data: Buffer.from([]) })], /only for deposits/);
const makes = await look([token(Uint8Array.of(7, ...u64(9n)), [own.publicKey, false, true], [tokenAccount(thief, own.publicKey), false, true], [me, true, false])]);
check(/makes more of a token/.test(makes.changes?.warnings?.join() ?? ""), "making more of a token that the wallet controls is said");

// What no check at the end could cover is said as soon as it is within reach, even if nothing happens to it.
const touch = (...accounts: PublicKey[]) => token(Uint8Array.of(21), [mint.publicKey, false, false], ...accounts.map((a): [PublicKey, boolean, boolean] => [a, false, true])), says = async (...accounts: PublicKey[]) => (await look([touch(...accounts)])).changes?.warnings?.join() ?? "";
const yours = tableOf(me), lock = await Keypair.generate(), locked = tokenAccount(me, lock.publicKey);
await send([yours.tell(0, 0, 0, 0, ...u64(slot), yours.bump)]);
await send([
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: lock.publicKey, space: 82, lamports: await rent(82), programId: TOKEN_PROGRAM }),
  token(Uint8Array.of(20, 0, ...payer.publicKey.toBytes(), 1, ...payer.publicKey.toBytes()), [lock.publicKey, false, true]),
  createTokenAccount(payer.publicKey, me, lock.publicKey),
  token(Uint8Array.of(7, ...u64(1n)), [lock.publicKey, false, true], [locked, false, true], [payer.publicKey, true, false]),
  token(Uint8Array.of(10), [locked, false, true], [lock.publicKey, false, false], [payer.publicKey, true, false]),
], [lock]);
check(/could also change something that you hold in another program \(Addr…1111\)/.test(await says(yours.table)), "something that the wallet holds in another program");
check(/could also move a locked token/.test(await says(locked)) && /could also change a token that you control/.test(await says(own.publicKey)), "a locked token, and a token that the wallet controls");
check((await says(table, theirs, await someone())) === "", "but nothing of what is somebody else's");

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

// A site's own program. While Talon looks it does nothing, and then it does.
if (process.env.HOSTILE) {
  const HOSTILE = new PublicKey(process.env.HOSTILE), empty = tokenAccount(me, own.publicKey);
  await send([createTokenAccount(payer.publicKey, me, own.publicKey), SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: thief, lamports: 2_000_000 })]);
  /** A transaction that calls it with the wallet's signature, and how to switch it on. */
  const trap = async (data: number[], a: PublicKey, b: PublicKey, c: PublicKey) => {
    const button = await someone();
    return {
      ixs: [new TransactionInstruction({ programId: HOSTILE, data: Buffer.from(data), keys: [{ pubkey: button, isSigner: false, isWritable: false }, { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false }, ...[a, b, c].map((pubkey) => ({ pubkey, isSigner: pubkey.equals(me), isWritable: !pubkey.equals(me) }))] })],
      spring: () => send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: button, lamports: 1_000_000 })]),
    };
  };
  const everything = async () => `${await left()}/${await delegated()}/${Buffer.from((await connection.getAccountInfo(mine))!.data).toString("hex").slice(64, 128)}/${(await connection.getAccountInfo(empty))?.data.length}/${Buffer.from((await connection.getAccountInfo(mine))!.data).readUInt32LE(129)}`;
  // Nobody may spend from this one now, so that a new one shows.
  await approve([token(Uint8Array.of(5), [mine, false, true], [me, true, false])], limitsOf((await look([token(Uint8Array.of(5), [mine, false, true], [me, true, false])])).changes));
  const whole = [3, ...u64(999_999_999n)];
  for (const [what, data, a, b, c] of [
    ["take the tokens", whole, mine, theirs, me],
    ["let the thief spend them", [4, ...u64(2n ** 64n - 1n)], mine, thief, me],
    ["hand over the account", [6, 2, 1, ...thief.toBytes()], mine, me, thief],
    ["let the thief close it", [6, 3, 1, ...thief.toBytes()], mine, me, thief],
    ["close one and keep its deposit", [9], empty, thief, me],
  ] as [string, number[], PublicKey, PublicKey, PublicKey][]) {
    const { ixs, spring } = await trap(data, a, b, c), seen = await look(ixs);
    check(seen.status === 200 && seen.changes.sol === "-5000" && !seen.changes.tokens.length && !seen.changes.allows.length, `a program that will ${what} does nothing while Talon looks`);
    const then = await everything();
    await spring();
    const { status, error } = await approve(ixs, limitsOf(seen.changes));
    check((await everything()) === then, `then it tries, and Solana doesn't let it  (${status === 200 ? "undone at the end" : error})`);
  }
  // One who was shown may spend 50. A program that lets the thief in after that has done so in vain.
  const swap = await trap([4, ...u64(2n ** 64n - 1n)], mine, thief, me), both = [allow(first, 50n), ...swap.ixs], one = await look(both);
  check(allows(one) === `${first}/50/6`, "a program that will let in the thief as well shows only the one who may spend 50");
  await swap.spring();
  const done = await approve(both, limitsOf(one.changes)), now = Uint8Array.from((await connection.getAccountInfo(mine))!.data);
  check(done.status === 200 && now[72] === 1 && new PublicKey(now.slice(76, 108)).equals(first) && new DataView(now.buffer).getBigUint64(121, true) === 50n, `then it does, and in the end it is that one again, with 50  (${done.error ?? "sent"})`);

  // That it isn't the program that fails: signed without what was shown, the same transaction empties the wallet.
  const { ixs, spring } = await trap(whole, mine, theirs, me);
  await spring();
  await approve(ixs, { sol: "0", tokens: [] });
  check((await left()) === 0n, "without what Talon signs along, the tokens would be gone");
}
console.log("Hostile transactions are shown for what they are, and held to it.");
process.exit(0);
