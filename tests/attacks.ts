/**
 * Attacks straight on the programs, past the app and the relayer, with the SDK
 * the app uses. Every one must fail and move nothing.
 *
 * Same settings as falcon-vault.ts: RPC_URL and PAYER_FILE, or a local validator.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import {
  PROGRAM_ID,
  createCloseInstruction,
  createV1Transaction,
  createWithdrawInstruction,
  execute,
  fetchVectorAccount,
  validUntil,
} from "../lib/vector/index";
import { falconAccount } from "../lib/account";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
const connection = new Connection(RPC_URL, {
  commitment: "confirmed",
  ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}),
});
const payer = await Keypair.fromSeed(
  local
    ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0))
    : Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE!, "utf8"))).slice(0, 32)
);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const balance = async (address: PublicKey) => Number(await connection.getBalance(address));

/** Asks until it is confirmed: public devnet drops the sockets that would tell us. */
async function confirm(signature: string) {
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature]] }),
    }).catch(() => null);
    const status = response?.ok ? (await response.json()).result?.value?.[0] : null;
    if (status?.err) throw new Error(`InstructionError ${JSON.stringify(status.err)}`);
    if (status && status.confirmationStatus !== "processed") return;
    await new Promise((resolve) => setTimeout(resolve, local ? 400 : 2000));
  }
  throw new Error("Not confirmed in time: devnet is slow");
}

async function send(instructions: TransactionInstruction[], signer = payer) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: signer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([signer]);
  await confirm(await connection.sendTransaction(tx));
  if (!local) await sleep(3000);
}

const keys = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
const account = falconAccount(keys.publicKey);
await send(account.initialize(payer.publicKey));
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: account.address, lamports: 10_000_000 })]);
const friend = (await Keypair.generate()).publicKey;
const thief = (await Keypair.generate()).publicKey;
const start = await balance(account.address);
const { nonce } = await fetchVectorAccount(connection, account.address);

const signedBy = async (instruction: TransactionInstruction, until: bigint, secretKey = keys.secretKey) =>
  (
    await execute({
      signers: [{ ...account.at(nonce), sign: (message) => falcon.sign(message, secretKey) }],
      feePayer: payer.publicKey,
      instructions: [instruction],
      validUntil: until,
    })
  ).instructions;
const pay = (to: PublicKey, lamports: bigint) => createWithdrawInstruction(account.address, to, lamports);
/** The same instruction, asking for the account's signature without having it. */
const unsigned = (ix: TransactionInstruction) =>
  new TransactionInstruction({ ...ix, keys: ix.keys.map((key) => ({ ...key, isSigner: false })) });
const withData = (ix: TransactionInstruction, change: (data: Uint8Array) => void) => {
  const data = Uint8Array.from(ix.data);
  change(data);
  return new TransactionInstruction({ ...ix, data });
};

const until = await validUntil(connection, 600);
const good = await signedBy(pay(friend, 2_000_000n), until);
const [verify, advance, passthrough] = good;
const other = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
const extra = SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: thief, lamports: 1_000_000 });

const attacks: [string, TransactionInstruction[]][] = [
  ["withdrawing with no signature at all", [unsigned(pay(thief, 2_000_000n))]],
  ["closing the account with no signature", [unsigned(createCloseInstruction(account.address, thief))]],
  ["leaving out the Falcon check", [advance, passthrough]],
  ["leaving out the step that ties it to the transaction", [verify, passthrough]],
  ["acting before the Falcon check", [advance, verify, passthrough]],
  ["acting twice on one signature", [verify, advance, passthrough, passthrough]],
  ["adding an instruction after", [...good, extra]],
  ["adding an instruction before", [extra, ...good]],
  ["a fake verifier: the Vector program", [new TransactionInstruction({ ...verify, programId: PROGRAM_ID }), advance, passthrough]],
  ["one flipped bit in the signature", [withData(verify, (data) => void (data[300] ^= 1)), advance, passthrough]],
  ["an empty signature", [withData(verify, (data) => void data.fill(0)), advance, passthrough]],
  ["another person's Falcon key", await signedBy(pay(thief, 2_000_000n), until, other.secretKey)],
  ["an expired signature", await signedBy(pay(friend, 2_000_000n), BigInt(await connection.getSlot()) - 5n)],
  ["spending more than the account may", await signedBy(pay(friend, BigInt(start)), until)],
];

for (const [what, instructions] of attacks) {
  let reason = "";
  try {
    await send(instructions);
  } catch (error) {
    const full = error as Error & { logs?: string[]; transactionLogs?: string[] };
    reason = `${full.message} ${(full.logs ?? full.transactionLogs ?? []).join(" ")}`;
  }
  if (!reason) throw new Error(`FAILED: ${what} was accepted`);
  // A lost connection must not pass for a refusal.
  if (!/simulation|instruction|program error/i.test(reason)) throw new Error(`${what}: ${reason}`);
  if ((await balance(account.address)) !== start || (await balance(thief)) !== 0) throw new Error(`FAILED: ${what} moved SOL`);
  console.log(`ok    refused: ${what}`);
  if (!local) await sleep(1200);
}

// Creating it again must not reset its nonce: old signatures would come back.
await send(account.initialize(payer.publicKey));
const again = await fetchVectorAccount(connection, account.address);
if (!again.nonce.every((byte, i) => byte === nonce[i])) throw new Error("FAILED: creating it again changed the nonce");
console.log("ok    creating the account again changes nothing");

// Signatures are salted: the same message twice must not give the same one.
const message = new Uint8Array(39);
const [a, b] = [falcon.sign(message, keys.secretKey), falcon.sign(message, keys.secretKey)];
if (a.slice(1, 41).every((byte, i) => byte === b[i + 1])) throw new Error("FAILED: a signature salt was reused");
console.log("ok    every signature has a fresh salt");

// And the untouched one still works, so the refusals were about the attacks.
await send(good);
if ((await balance(friend)) !== 2_000_000) throw new Error("FAILED: the real transfer didn't arrive");
console.log("ok    the owner's own transfer still lands");

/** Must fail, for a reason the chain gave, and move nothing in `watch`. */
let more = 0;
async function refusedNow(what: string, instructions: TransactionInstruction[], watch: PublicKey[]) {
  const before = await Promise.all(watch.map(balance));
  let reason = "";
  try {
    await send(instructions);
  } catch (error) {
    const full = error as Error & { logs?: string[]; transactionLogs?: string[] };
    reason = `${full.message} ${(full.logs ?? full.transactionLogs ?? []).join(" ")}`;
  }
  if (!reason) throw new Error(`FAILED: ${what} was accepted`);
  if (!/simulation|instruction|program error/i.test(reason)) throw new Error(`${what}: ${reason}`);
  const after = await Promise.all(watch.map(balance));
  if (after.some((b, i) => b !== before[i])) throw new Error(`FAILED: ${what} moved SOL`);
  console.log(`ok    refused: ${what}`);
  more++;
  if (!local) await sleep(1200);
}
const fresh = async () => (await fetchVectorAccount(connection, account.address)).nonce;
const signAt = async (at: Uint8Array, instructions: TransactionInstruction[], secretKey = keys.secretKey, who = account) =>
  (
    await execute({
      signers: [{ ...who.at(at), sign: (message) => falcon.sign(message, secretKey) }],
      feePayer: payer.publicKey,
      instructions,
      validUntil: await validUntil(connection, 600),
    })
  ).instructions;

// Replay: a transfer that has landed, sent again.
await refusedNow("sending a transfer that already landed, again", good, [account.address, friend]);

// Changing anything inside what was signed.
const signedNow = await signAt(await fresh(), [pay(friend, 1_000_000n)]);
const [v2, a2, p2] = signedNow;
await refusedNow("changing the amount inside the signed transfer", [v2, a2, withData(p2, (data) => void (data[data.length - 1] ^= 0x40))], [account.address, friend]);
await refusedNow("changing the receiver inside the signed transfer", [v2, a2, new TransactionInstruction({ ...p2, keys: p2.keys.map((k) => (k.pubkey.equals(friend) ? { ...k, pubkey: thief } : k)) })], [account.address, friend, thief]);

// One wallet's signature used for another wallet.
const otherKeys = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
const second = falconAccount(otherKeys.publicKey);
await send(second.initialize(payer.publicKey));
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: second.address, lamports: 5_000_000 })]);
const swap = (ix: TransactionInstruction) =>
  new TransactionInstruction({
    ...ix,
    keys: ix.keys.map((k) => ({ ...k, pubkey: k.pubkey.equals(account.address) ? second.address : k.pubkey.equals(account.systemAddress) ? second.systemAddress : k.pubkey })),
  });
await refusedNow("one wallet's signature used to spend from another", signedNow.map(swap), [account.address, second.address, friend]);

// Two transfers signed with the same nonce, sent at once: only one may land.
const shared = await fresh();
const [r1, r2] = [(await Keypair.generate()).publicKey, (await Keypair.generate()).publicKey];
const both = await Promise.all([signAt(shared, [pay(r1, 1_000_000n)]), signAt(shared, [pay(r2, 1_000_000n)])]);
await Promise.allSettled(both.map((instructions) => send(instructions)));
await sleep(local ? 1500 : 6000);
const landed = (await balance(r1) > 0 ? 1 : 0) + (await balance(r2) > 0 ? 1 : 0);
if (landed !== 1) throw new Error(`FAILED: ${landed} of two transfers signed with one nonce landed`);
console.log("ok    two transfers signed with one nonce, sent at once: exactly one lands");
const loser = (await balance(r1)) > 0 ? both[1] : both[0];
await refusedNow("the other one, sent again later", loser, [account.address, r1, r2]);

// Activating the same new wallet twice at once leaves one sound account.
const third = falconAccount(falcon.keygen(crypto.getRandomValues(new Uint8Array(48))).publicKey);
await Promise.allSettled([send(third.initialize(payer.publicKey)), send(third.initialize(payer.publicKey))]);
const made = await connection.getAccountInfo(third.address);
const deposit = await connection.getMinimumBalanceForRentExemption(made?.data.length ?? 0);
if (!made || !made.owner.equals(PROGRAM_ID) || Number(made.lamports) < Number(deposit) || Number(made.lamports) >= 2 * Number(deposit)) throw new Error("FAILED: activating twice at once left a broken account, or charged twice");
await fetchVectorAccount(connection, third.address);
console.log("ok    activating one wallet twice at once leaves one sound account");

console.log(`\n${attacks.length + more} attacks refused on ${local ? "a local validator" : "Solana devnet"}.`);
process.exit(0);
