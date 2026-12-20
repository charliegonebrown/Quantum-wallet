/**
 * Puts the programs' upgrade power behind a Falcon-512 key, instead of an
 * ordinary Ed25519 one that a quantum computer could break.
 *
 *   take      the guardian's Falcon account becomes the upgrade authority
 *   release   gives it back to the payer, to upgrade or to lock for good
 *   test      on a local validator: both, and that nobody else can
 *
 * `take` uses SetAuthorityChecked, which the new authority must sign too. So it
 * can't hand the programs to an account that turns out not to work.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { FALCON512, PROGRAM_ID, falconAccount } from "../lib/account";
import { createV1Transaction, execute, fetchVectorAccount, validUntil } from "../lib/vector/index";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
const connection = new Connection(RPC_URL, { commitment: "confirmed", ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}) });
const read = (file: string) => Uint8Array.from(JSON.parse(readFileSync(file, "utf8")));
const payer = await Keypair.fromSeed(
  local ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0)) : read(process.env.PAYER_FILE!).slice(0, 32)
);
const keys = falcon.keygen(local ? new Uint8Array(48).fill(7) : read(process.env.GUARDIAN_FILE!));
const guardian = falconAccount(keys.publicKey);

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const PROGRAMS: Record<string, PublicKey> = {
  falcon: FALCON512,
  vector: PROGRAM_ID,
  ...(process.env.GUARD_ID && { guard: new PublicKey(process.env.GUARD_ID) }),
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 8) throw error;
      await sleep(local ? 300 : 2500);
    }
  }
}

async function send(instructions: TransactionInstruction[]) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer]);
  const signature = await connection.sendTransaction(tx);
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature]] }),
    }).catch(() => null);
    const status = response?.ok ? (await response.json()).result?.value?.[0] : null;
    if (status?.err) throw new Error(`InstructionError ${JSON.stringify(status.err)}`);
    if (status && status.confirmationStatus !== "processed") return signature;
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
}

/** Where a program's code and upgrade authority are kept. */
const programData = (program: PublicKey) =>
  retry(async () => {
    const info = await connection.getAccountInfo(program);
    if (!info) throw new Error(`No program at ${program.toBase58()}`);
    return new PublicKey(Uint8Array.from(info.data).slice(4, 36));
  });
const authority = (data: PublicKey) =>
  retry(async () => {
    const bytes = Uint8Array.from((await connection.getAccountInfo(data))!.data);
    return bytes[12] === 1 ? new PublicKey(bytes.slice(13, 45)).toBase58() : "none";
  });

const instruction = (tag: number, keys: [PublicKey, boolean, boolean][]) =>
  new TransactionInstruction({
    programId: LOADER,
    keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })),
    data: Uint8Array.of(tag, 0, 0, 0),
  });
const setAuthority = (data: PublicKey, from: PublicKey, to: PublicKey) =>
  instruction(4, [[data, false, true], [from, true, false], [to, false, false]]);
const setAuthorityChecked = (data: PublicKey, from: PublicKey, to: PublicKey) =>
  instruction(7, [[data, false, true], [from, true, false], [to, true, false]]);

async function asGuardian(ix: TransactionInstruction, secretKey = keys.secretKey) {
  const { nonce } = await retry(() => fetchVectorAccount(connection, guardian.address));
  const { instructions } = await execute({
    signers: [{ ...guardian.at(nonce), sign: (message) => falcon.sign(message, secretKey) }],
    feePayer: payer.publicKey,
    instructions: [ix],
    validUntil: await validUntil(connection),
  });
  return send(instructions);
}

async function settle(name: string, data: PublicKey, wanted: string) {
  for (let i = 0; i < 20; i++) {
    if ((await authority(data)) === wanted) return console.log(`ok    ${name}: upgrade authority is ${wanted}`);
    await sleep(local ? 300 : 2000);
  }
  throw new Error(`FAILED: ${name}'s authority is ${await authority(data)}`);
}

async function take() {
  if (!(await connection.getAccountInfo(guardian.address))) await send(guardian.initialize(payer.publicKey));
  const account = await retry(() => fetchVectorAccount(connection, guardian.address));
  if (!account.verifier.equals(FALCON512)) throw new Error("The guardian isn't a Falcon account");
  for (const [name, program] of Object.entries(PROGRAMS)) {
    const data = await programData(program);
    if ((await authority(data)) === payer.publicKey.toBase58()) {
      const id = await asGuardian(setAuthorityChecked(data, payer.publicKey, guardian.address));
      if (!local) console.log(`      https://explorer.solana.com/tx/${id}?cluster=devnet`);
    }
    await settle(name, data, guardian.address.toBase58());
  }
}

async function release() {
  for (const [name, program] of Object.entries(PROGRAMS)) {
    if (!(await connection.getAccountInfo(program))) continue; // Not deployed yet.
    const data = await programData(program);
    if ((await authority(data)) === guardian.address.toBase58()) {
      await asGuardian(setAuthority(data, guardian.address, payer.publicKey));
    }
    await settle(name, data, payer.publicKey.toBase58());
  }
}

async function refused(what: string, work: () => Promise<unknown>) {
  let reason = "";
  try {
    await work();
  } catch (error) {
    reason = String((error as Error).message);
  }
  if (!reason) throw new Error(`FAILED: ${what} was accepted`);
  if (!/simulation|instruction|program error/i.test(reason)) throw new Error(`${what}: ${reason}`);
  console.log(`ok    refused: ${what}`);
}

async function attack() {
  const data = await programData(PROGRAM_ID);
  await refused("the ordinary key taking the program back", () =>
    send([setAuthority(data, payer.publicKey, payer.publicKey)])
  );
  const other = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
  await refused("another Falcon key taking the program", () =>
    asGuardian(setAuthority(data, guardian.address, payer.publicKey), other.secretKey)
  );
}

const action = process.argv[2];
console.log(`Guardian: ${guardian.address.toBase58()}`);
if (action === "take") {
  await take();
  await attack();
} else if (action === "release") await release();
else if (action === "test" && local) {
  await take();
  await attack();
  await release();
  await take();
} else throw new Error("take, release or test");
process.exit(0);
