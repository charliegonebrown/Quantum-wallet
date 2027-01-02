/**
 * What the relayer gives away, with two servers that share one fee key and
 * know nothing of each other. Solana keeps the count, so they agree.
 *
 *   APP_URL, and two more that pay with the key in SPENT_FILE: ONE_URL, TWO_URL.
 *   RPC_URL and PAYER_FILE as in tests/app.mjs. Run with bun.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { ACCOUNT_SIZE, NETWORK_FEE, VALID_SLOTS, falconAccount } from "../lib/account";
import { encodeIx, prepareApp } from "../lib/app-tx";
import { FREE_PER_HOUR } from "../lib/budget";
import { toBase64 } from "../lib/encoding";
import { VAULT_SIZE, readVault } from "../lib/guard";
import { prepareVault, program, readOp, type VaultOp } from "../lib/vault-ops";
import { fetchVectorAccount } from "../lib/vector/index";

const MAIN = process.env.APP_URL!, ONE = process.env.ONE_URL!, TWO = process.env.TWO_URL!, connection = new Connection(process.env.RPC_URL!, "confirmed");
const keyIn = (name: string) => Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env[name]!, "utf8"))).slice(0, 32));
const payer = await keyIn("PAYER_FILE"), shared = await keyIn("SPENT_FILE");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
const until = async (done: () => Promise<boolean>, what: string) => { for (let i = 0; i < 60; i++) { if (await done()) return; await sleep(700); } throw new Error(`FAILED: ${what} took too long`); };
const balance = async (key: PublicKey) => BigInt(await connection.getBalance(key));
async function send(instructions: TransactionInstruction[], from = payer) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: from.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message());
  await tx.sign([from]);
  const id = await connection.sendTransaction(tx);
  await until(async () => ["confirmed", "finalized"].includes((await connection.getSignatureStatuses([id])).value[0]?.confirmationStatus ?? ""), "a transaction of the test's own");
}
const relay = async (app: string, body?: object) => {
  const response = await fetch(`${app}/api/relay`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  return { status: response.status, ...(await response.json()) } as any;
};
const wallet = async (lamports: number) => {
  const keys = falcon.keygen(crypto.getRandomValues(new Uint8Array(48))), account = falconAccount(keys.publicKey);
  await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: account.address, lamports })]);
  return { ...keys, account, address: account.address.toBase58() };
};
type Wallet = Awaited<ReturnType<typeof wallet>>;
const turnOn = (app: string, w: Wallet) => relay(app, { action: "activate", publicKey: toBase64(w.publicKey) });
const isOn = (w: Wallet) => until(async () => (await connection.getAccountInfo(w.account.address))?.data.length === ACCOUNT_SIZE, "turning a wallet on");
/** An operation of a vault, signed as Talon does it, for that relayer. */
async function signed(app: string, op: VaultOp, ...signers: (Wallet & { nonce?: Uint8Array })[]) {
  const { payer: feePayer } = await relay(app), validUntil = BigInt(await connection.getSlot()) + BigInt(VALID_SLOTS);
  const nonces = await Promise.all(signers.map(async (w) => w.nonce ?? (await fetchVectorAccount(connection, w.account.address)).nonce));
  const { messages } = prepareVault(readOp(op), signers.map((w, i) => ({ publicKey: w.publicKey, nonce: nonces[i] })), validUntil, feePayer);
  return { action: "vault", feePayer, op, given: [], validUntil: String(validUntil), signers: signers.map((w, i) => ({ publicKey: toBase64(w.publicKey), nonce: toBase64(nonces[i]), falconSignature: toBase64(falcon.sign(messages[i], w.secretKey)) })) };
}
const operate = async (app: string, op: VaultOp, ...signers: Wallet[]) => relay(app, await signed(app, op, ...signers));
/** Signs a note that a site asks for, and hands it to a relayer. */
async function forSite(app: string, w: Wallet) {
  const { payer: feePayer } = await relay(app), validUntil = BigInt(await connection.getSlot()) + BigInt(VALID_SLOTS), { nonce } = await fetchVectorAccount(connection, w.account.address);
  const instructions = [new TransactionInstruction({ programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), keys: [], data: Buffer.from("From a site") })], limits = { sol: "0", tokens: [], shut: [] };
  const { messages } = prepareApp({ publicKey: w.publicKey, nonce, validUntil, feePayer, instructions, limits, stock: null });
  const answer = await relay(app, { action: "app", feePayer, publicKey: toBase64(w.publicKey), nonce: toBase64(nonce), validUntil: String(validUntil), instructions: instructions.map(encodeIx), limits, stock: null, falconSignature: toBase64(falcon.sign(messages[0], w.secretKey)) });
  if (answer.signature) await until(async () => toBase64((await fetchVectorAccount(connection, w.account.address)).nonce) !== toBase64(nonce), "a transaction for a site");
  return answer;
}

const rent = async (size: number) => Number(await connection.getMinimumBalanceForRentExemption(size)), deposit = await rent(ACCOUNT_SIZE);
check((await relay(ONE)).payer === shared.publicKey.toBase58() && (await relay(TWO)).payer === shared.publicKey.toBase58(), "two servers pay with one key");
const first = await wallet(deposit);
check((await turnOn(ONE, first)).status === 200, "a free step while there is budget");
await isOn(first);

// A vault, with everything through the main server. Its recovery key is turned on as well.
const owner = await wallet(60_000_000), safe = await wallet(deposit), other = await wallet(deposit + 50_000);
for (const w of [owner, safe, other]) { const { status, error } = await turnOn(MAIN, w); check(status === 200, `a wallet for the test is on  (${error ?? "sent"})`); await isOn(w); }
const vault = program.address(owner.account.address).toBase58(), state = async () => readVault((await connection.getAccountInfo(new PublicKey(vault)))!.data);
const made = await operate(MAIN, { type: "create", recovery: safe.address, limit: "1000000", delay: 60, rent: String(await rent(VAULT_SIZE)), deposit: "0" }, owner);
await until(async () => !!(await connection.getAccountInfo(new PublicKey(vault))), `a vault for the test (${made.error ?? "sent"})`);

// An hour's share goes, by way of servers that these two never hear of.
await send([SystemProgram.transfer({ fromPubkey: shared.publicKey, toPubkey: payer.publicKey, lamports: Number(FREE_PER_HOUR) })], shared);
const second = await wallet(deposit), held = await balance(shared.publicKey);
for (const [app, which] of [[ONE, "the server that was asked before"], [TWO, "one that was never asked"]]) {
  const { status, error } = await turnOn(app, second);
  check(status === 429 && /busy/.test(error), `the hour's share is spent: ${which} says so  (${error})`);
}
check((await balance(shared.publicKey)) === held, "and nothing more was spent");

// Sites' transactions repay their fee, so they go on. What those that fail may cost is in tests/purse.ts.
const site = await forSite(ONE, other);
check(site.status === 200 && (await balance(shared.publicKey)) === held, `a site's transaction still goes out, and repays its fee  (${site.error ?? "sent"})`);

// An emergency doesn't wait for it.
const asked = await operate(MAIN, { type: "requestTransfer", vault, to: other.address, amount: "5000000" }, owner);
await until(async () => (await state()).waiting !== null, `something that waits (${asked.error ?? "sent"})`);
const step = await signed(ONE, { type: "freeze", vault, frozen: true }, safe), rival = await signed(ONE, { type: "cancel", vault, id: String((await state()).waiting!.id) }, safe);
// Everybody can see that key's nonce. A stranger who signs something with it, and a key of their own, must not be in the way.
const { nonce } = await fetchVectorAccount(connection, safe.account.address), stranger = await signed(ONE, { type: "freeze", vault, frozen: true }, { ...other, nonce });
const pushed = [relay(ONE, stranger), relay(ONE, stranger)], freeze = await relay(ONE, step);
check((await Promise.all(pushed)).every((p) => p.status !== 200), "a stranger's step for it goes nowhere");
check(freeze.status === 200, `the recovery key still freezes a vault  (${freeze.error ?? "sent"})`);
// Only one of these can go through. The others would fail on Solana, each for a fee.
const beside = await relay(ONE, rival), copies = await Promise.all([0, 300, 600, 900, 1200].map(async (ms) => { await sleep(ms); return relay(ONE, step); }));
check(beside.status === 429 && /on its way/.test(beside.error), `another step with the same key has to wait for it  (${beside.error})`);
check(copies.every((c) => c.signature === freeze.signature || /frozen already/.test(c.error)), "and the same one sent again and again goes out once");
await until(async () => (await state()).frozen, "the freeze");
check((await state()).waiting === null && (await balance(shared.publicKey)) === held - NETWORK_FEE, "what waited is gone, for one network fee of the relayer's");
const again = await operate(ONE, { type: "freeze", vault, frozen: true }, safe);
check(again.status === 400 && /frozen already/.test(again.error), `but not again and again at its cost  (${again.error})`);

// Whatever could be repeated, a wallet signs too, and repays.
const alone = await operate(ONE, { type: "freeze", vault, frozen: false }, safe).catch((e) => ({ status: 400, error: e.message }));
check(alone.status === 400, "the recovery key can't thaw a vault at the relayer's cost");
const thaw = await operate(ONE, { type: "freeze", vault, frozen: false }, safe, other);
check(thaw.status === 200, `with a wallet that repays, it does  (${thaw.error ?? "sent"})`);
await until(async () => !(await state()).frozen, "the thaw");
const moved = await operate(ONE, { type: "recover", vault }, safe, other);
check(moved.status === 200, `and it moves the vault to that wallet  (${moved.error ?? "sent"})`);
await until(async () => (await state()).owner === other.address, "the move");
check((await balance(shared.publicKey)) === held - NETWORK_FEE, "what people do themselves went on all the while, and repaid its fee: the relayer paid for the freeze alone");

// The last word is Solana's: a free transaction says what must be left, and fails if it isn't.
const all = await balance(payer.publicKey);
const fails = await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: payer.publicKey, lamports: Number(all) })]).then(() => "", (e) => String(e.message));
check(/0x1|insufficient/i.test(fails), "Solana refuses a transaction that says more must be left than there is");
console.log("One budget, however many servers.");
process.exit(0);
