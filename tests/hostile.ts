/**
 * Transactions from sites that mean harm, through the relayer, with a wallet
 * that has something to lose. Each must be shown for what it is, or refused.
 * No browser: it speaks to the relayer as Talon's page does.
 *
 *   APP_URL=http://localhost:3000 RPC_URL=http://localhost:8899 PAYER_FILE=key.json bun tests/hostile.ts
 *
 * PROVE=1 also sends what the first one shows, and says what is left.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { VALID_SLOTS, falconAccount } from "../lib/account";
import { encodeIx, prepareApp } from "../lib/app-tx";
import { toBase64 } from "../lib/encoding";
import { TOKEN_PROGRAM, createTokenAccount, tokenAccount } from "../lib/token";
import { fetchVectorAccount } from "../lib/vector/index";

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

/** Signs what a site asks for, as Talon does, and has the relayer show it or send it. */
async function ask(instructions: TransactionInstruction[], preview = true) {
  const { payer: feePayer } = await relay(), { nonce } = await fetchVectorAccount(connection, me), validUntil = BigInt(await connection.getSlot()) + BigInt(VALID_SLOTS);
  const { messages } = prepareApp({ publicKey, nonce, validUntil, feePayer, instructions });
  return relay({ action: "app", ...(preview && { preview }), feePayer, publicKey: toBase64(publicKey), nonce: toBase64(nonce), validUntil: String(validUntil), instructions: instructions.map(encodeIx), falconSignature: toBase64(falcon.sign(messages[0], secretKey)) });
}
const left = async () => new DataView(Uint8Array.from((await connection.getAccountInfo(mine))!.data).buffer).getBigUint64(64, true);
const take = (amount: bigint) => token(Uint8Array.of(3, ...u64(amount)), [mine, false, true], [theirs, false, true], [me, true, false]);
const change = (answer: any) => answer.changes?.tokens?.find((t: any) => t.mint === mint.publicKey.toBase58())?.change;

// Forty accounts that mean nothing, then the one that matters. The Token program reads the first and ignores the rest.
const noise = async (count: number) => token(Uint8Array.of(21), [mint.publicKey, false, false], ...(await Promise.all(Array.from({ length: count }, async (): Promise<[PublicKey, boolean, boolean]> => [await someone(), false, true]))));
const hidden = [await noise(25), await noise(20), take(1_000_000_000n)];
const shown = await ask(hidden);
console.log(`      behind 45 other accounts, Talon is told: ${JSON.stringify(shown).slice(0, 300)}`);
if (process.env.PROVE) {
  const sent = await ask(hidden, false);
  await until(async () => (await left()) === 0n, `the transfer (${JSON.stringify(sent).slice(0, 200)})`);
  console.log(`      approved, and sent: the wallet has ${await left()} of its 1000000000 left`);
}
check(change(shown) === "-1000000000", "tokens that leave are shown, however many other accounts come first");
check(change(await ask([take(5n), await noise(25), await noise(20)])) === "-5", "and wherever in the transaction they are");

// Who may spend the wallet's tokens.
const approve = (to: PublicKey, amount: bigint) => token(Uint8Array.of(4, ...u64(amount)), [mine, false, true], [to, false, false], [me, true, false]);
const first = await someone(), allows = (answer: any) => answer.changes?.allows?.map((a: any) => `${a.to}/${a.amount}/${a.decimals}`).join();
check(allows(await ask([approve(first, 50n)])) === `${first}/50/6`, "someone who may spend its tokens from now on is named, with how much");
const sent = await ask([approve(first, 50n)], false);
check(sent.status === 200, `the owner allows one to spend 50  (${sent.error ?? "sent"})`);
await until(async () => (await connection.getAccountInfo(mine))!.data[72] === 1, "the approval");
check(allows(await ask([approve(thief, 50n)])) === `${thief}/50/6`, "another in that one's place is named too");
check(allows(await ask([approve(first, 51n)])) === `${first}/51/6`, "and so is the same one with more");
check(allows(await ask([approve(first, 50n)])) === "", "but not one who may spend no more than before");

// Things that Talon won't sign at all.
const refused = async (what: string, instructions: TransactionInstruction[], why: RegExp) => { const { status, error } = await ask(instructions); check(status === 400 && why.test(error), `refused: ${what}  (${error})`); };
await refused("closing a token account, with its deposit to someone else", [take(1_000_000_000n), token(Uint8Array.of(9), [mine, false, true], [thief, false, true], [me, true, false])], /deposit/);
await refused("handing over a token account", [token(Uint8Array.of(6, 2, 1, ...thief.toBytes()), [mine, false, true], [me, true, false])], /hand over/);
await refused("handing over a token that the wallet controls", [token(Uint8Array.of(6, 0, 1, ...thief.toBytes()), [own.publicKey, false, true], [me, true, false])], /hand over/);
const STAKE = new PublicKey("Stake11111111111111111111111111111111111111");
await refused("the staking program", [new TransactionInstruction({ programId: STAKE, keys: [{ pubkey: await someone(), isSigner: false, isWritable: true }, { pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from([4, 0, 0, 0, ...u64(1n)]) })], /staked SOL/);
await refused("a program that is handed the staking program", [token(Uint8Array.of(21), [mint.publicKey, false, false], [STAKE, false, false])], /staked SOL/);
const makes = await ask([token(Uint8Array.of(7, ...u64(9n)), [own.publicKey, false, true], [tokenAccount(thief, own.publicKey), false, true], [me, true, false])]);
check(/makes more of a token/.test(makes.changes?.warnings?.join() ?? ""), "making more of a token that the wallet controls is said");

// And what is harmless says nothing.
const calm = await ask([take(1n)]);
check(change(calm) === "-1" && !calm.changes.warnings.length && !calm.changes.allows.length, "an ordinary payment comes without a word of warning");
console.log("Hostile transactions are shown for what they are.");
process.exit(0);
