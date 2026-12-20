/**
 * The question everything else depends on: can a Falcon-512 key made in
 * JavaScript control SOL on Solana, and can nobody else move it?
 *
 * Runs against a local validator, or the cluster RPC_URL names with the fee
 * payer in the PAYER_FILE keypair. The workflow puts Vector in vendor/vector.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, SystemProgram, TransactionInstruction, type PublicKey } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import {
  createV1Transaction,
  createWithdrawInstruction,
  execute,
  fetchVectorAccount,
  validUntil,
  vector,
} from "../vendor/vector/sdk/ts/src/index.js";
import { falcon512 } from "../vendor/vector/sdk/ts/test/schemes/falcon512.js";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("This test runs on devnet or a local validator only.");
const connection = new Connection(RPC_URL, {
  commitment: "confirmed",
  ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}),
});

/** The local validator funds this fixed key (--mint). It is public: local only. */
const localSeed = Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0));
const payer = await Keypair.fromSeed(
  local ? localSeed : Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE!, "utf8"))).slice(0, 32)
);

const balance = async (address: PublicKey) => Number(await connection.getBalance(address));

/** Public nodes lag behind each other: read again until `done`, for up to 30 seconds. */
async function settled<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const value = await read();
      if (done(value) || attempt === 15) return value;
    } catch (error) {
      if (attempt === 15) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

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

async function send(instructions: TransactionInstruction[]): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer]);
  const signature = await connection.sendTransaction(tx);
  await confirm(signature);
  if (!local) console.log(`      https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  return signature;
}

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok    ${what}`);
}

// 1. A new Falcon key, and the account it controls.
const owner = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
const account = vector(falcon512(owner.publicKey));
await send(account.initialize(payer.publicKey));
console.log(`Falcon account: ${account.address.toBase58()}`);

// 2. Deposit: an ordinary transfer to its address.
const DEPOSIT = 10_000_000;
const rent = await settled(() => balance(account.address), (lamports) => lamports > 0);
await send([
  SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: account.address, lamports: DEPOSIT }),
]);
const funded = await settled(() => balance(account.address), (lamports) => lamports === rent + DEPOSIT);
check(funded === rent + DEPOSIT, "an ordinary transfer funds the Falcon account");

// 3. Attacks. Each must be refused by the programs, and move nothing.
const friend = (await Keypair.generate()).publicKey;
const thief = (await Keypair.generate()).publicKey;
const AMOUNT = 2_000_000n;

async function withdrawal(receiver: PublicKey, lamports: bigint, secretKey: Uint8Array, until: bigint) {
  const { nonce } = await settled(
    () => fetchVectorAccount(connection, account.address),
    () => true
  );
  const { instructions } = await execute({
    signers: [{ ...account.at(nonce), sign: (message: Uint8Array) => falcon.sign(message, secretKey) }],
    feePayer: payer.publicKey,
    instructions: [createWithdrawInstruction(account.address, receiver, lamports)],
    validUntil: until,
  });
  return instructions;
}

async function refused(what: string, instructions: TransactionInstruction[]) {
  const before = [await balance(account.address), await balance(friend), await balance(thief)];
  let error: unknown;
  try {
    await send(instructions);
  } catch (caught) {
    error = caught;
  }
  if (!error) throw new Error(`FAILED: ${what} was accepted`);
  // A lost connection or a full block must not pass for a refusal.
  const reason = String((error as Error).message ?? error);
  if (!/instruction|program error|InstructionError/i.test(reason)) throw error;
  const after = [await balance(account.address), await balance(friend), await balance(thief)];
  check(before.join() === after.join(), `${what} is refused  (${reason.split("\n")[0].slice(0, 120)})`);
}

const until = await validUntil(connection);
const good = await withdrawal(friend, AMOUNT, owner.secretKey, until);
// The first instruction carries the Falcon signature, the rest what it signed.
const stolen = await withdrawal(thief, AMOUNT, owner.secretKey, until);
const bigger = await withdrawal(friend, AMOUNT * 2n, owner.secretKey, until);
const attacker = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));

await refused("changing the receiver after signing", [good[0], ...stolen.slice(1)]);
await refused("changing the amount after signing", [good[0], ...bigger.slice(1)]);
await refused("signing with another Falcon key", await withdrawal(thief, AMOUNT, attacker.secretKey, until));

// 4. The untouched withdrawal still lands: the refusals were about the tampering.
await send(good);
const arrived = await settled(() => balance(friend), (lamports) => lamports === Number(AMOUNT));
check(arrived === Number(AMOUNT), "the owner's withdrawal arrives in full");
const left = await settled(() => balance(account.address), (lamports) => lamports === funded - Number(AMOUNT));
check(left === funded - Number(AMOUNT), "and only that amount left the account");

// 5. Once.
await refused("sending the same withdrawal twice", good);

console.log(`\nFalcon-512 controls this account, on ${local ? "a local validator" : "Solana devnet"}.`);
process.exit(0);
