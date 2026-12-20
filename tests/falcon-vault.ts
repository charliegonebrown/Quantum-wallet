/**
 * The question everything else depends on: can a Falcon-512 key made in
 * JavaScript control SOL on Solana, and can nobody else move it?
 *
 * Runs against a local validator with Vector's published builds. The workflow
 * puts Vector in vendor/vector.
 */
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

const connection = new Connection("http://localhost:8899", {
  commitment: "confirmed",
  wsEndpoint: "ws://localhost:8900",
});

// The local validator funds this fixed key (--mint). It is public: local only.
const payerSeed = new Uint8Array(32);
payerSeed[0] = 1;
const payer = await Keypair.fromSeed(payerSeed);

const balance = async (address: PublicKey) => Number(await connection.getBalance(address));

async function send(instructions: TransactionInstruction[]): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer]);
  const signature = await connection.sendTransaction(tx);
  const { value } = await connection.confirmTransaction(signature, "confirmed");
  if (value.err) throw new Error(`Transaction failed: ${JSON.stringify(value.err)}`);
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
const DEPOSIT = 50_000_000;
const rent = await balance(account.address);
await send([
  SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: account.address, lamports: DEPOSIT }),
]);
const funded = await balance(account.address);
check(funded === rent + DEPOSIT, "an ordinary transfer funds the Falcon account");

// 3. Attacks. Each must be refused by the programs, and move nothing.
const friend = (await Keypair.generate()).publicKey;
const thief = (await Keypair.generate()).publicKey;
const AMOUNT = 10_000_000n;

async function withdrawal(receiver: PublicKey, lamports: bigint, secretKey: Uint8Array, until: bigint) {
  const { nonce } = await fetchVectorAccount(connection, account.address);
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
check((await balance(friend)) === Number(AMOUNT), "the owner's withdrawal arrives in full");
check((await balance(account.address)) === funded - Number(AMOUNT), "and only that amount left the account");

// 5. Once.
await refused("sending the same withdrawal twice", good);

console.log("\nFalcon-512 controls this account. Local validator only: not devnet yet.");
process.exit(0);
