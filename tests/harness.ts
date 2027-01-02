/**
 * What the vault tests share: a validator (local, or devnet with RPC_URL and
 * PAYER_FILE), wallets with Falcon keys, and a way to check that something is
 * refused. GUARD_ID names the vault program.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { createV1Transaction, execute, fetchVectorAccount, validUntil } from "../lib/vector/index";
import { falconAccount } from "../lib/account";
import type { Condition } from "../lib/expect";
import { guard, readVault, rulesAre } from "../lib/guard";
import { UPLOAD_HEADER, codeIs } from "../lib/programs";
import { decimalsAre } from "../lib/token";
import { prepareVault, readOp, type VaultOp } from "../lib/vault-ops";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
export const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
export const connection = new Connection(RPC_URL, { commitment: "confirmed", ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}) });
export const payer = await Keypair.fromSeed(
  local
    ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0))
    : Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE!, "utf8"))).slice(0, 32)
);
export const program = new PublicKey(process.env.GUARD_ID!);
export const talon = guard(program);
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 8) throw error;
      await sleep(local ? 300 : 2500);
    }
  }
}
export const balance = (address: PublicKey) => retry(async () => Number(await connection.getBalance(address)));
export const bytesAt = (address: PublicKey) => retry(async () => { const info = await connection.getAccountInfo(address); return info && Uint8Array.from(info.data); });
export const rentOf = async (size: number) => Number(await retry(() => connection.getMinimumBalanceForRentExemption(size)));

/** Sends, paid by the test key, and waits until it is confirmed. */
export async function send(instructions: TransactionInstruction[], others: Keypair[] = []) {
  const { blockhash } = await retry(() => connection.getLatestBlockhash());
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer, ...others]);
  const signature = await connection.sendTransaction(tx);
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature]] }),
    }).catch(() => null);
    const status = response?.ok ? (await response.json()).result?.value?.[0] : null;
    if (status?.err) throw new Error(`InstructionError ${JSON.stringify(status.err)}`);
    if (status && status.confirmationStatus !== "processed") {
      if (!local) await sleep(3000);
      return;
    }
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
}

export type Wallet = { account: ReturnType<typeof falconAccount>; publicKey: Uint8Array; secretKey: Uint8Array };
/** A new wallet, or the one of a given seed. */
export async function wallet(seed = crypto.getRandomValues(new Uint8Array(48))): Promise<Wallet> {
  const { publicKey, secretKey } = falcon.keygen(seed);
  const account = falconAccount(publicKey);
  await send(account.initialize(payer.publicKey));
  return { account, publicKey, secretKey };
}
export const nonceOf = async ({ account }: Wallet) => (await retry(() => fetchVectorAccount(connection, account.address))).nonce;
export const until = () => retry(() => validUntil(connection));

/** Runs instructions as these wallets, each signing with its Falcon key. */
export async function act(wallets: Wallet[], instructions: TransactionInstruction[]) {
  const signers = [];
  for (const w of wallets) signers.push({ ...w.account.at(await nonceOf(w)), sign: (message: Uint8Array) => falcon.sign(message, w.secretKey) });
  return send((await execute({ signers, feePayer: payer.publicKey, instructions, validUntil: await until() })).instructions);
}

/** What Talon has from an honest node about the thing that a step rests on (lib/expect.ts). */
async function told(op: VaultOp): Promise<Condition[]> {
  const read = async (address: string) => (await bytesAt(new PublicKey(address)))!;
  if (op.type === "approveUpdate") return codeIs(op.upload, (await read(op.upload)).subarray(UPLOAD_HEADER));
  if (op.type === "requestSettings") return rulesAre(op.vault, readVault(await read(op.vault)));
  return "mint" in op ? decimalsAre(op.mint, (await read(op.mint))[44]) : [];
}
/** Signs and sends a step exactly as the app and the relayer do. `given` is what its owner was told, if that wasn't the truth. */
export async function run(op: VaultOp, wallets: Wallet[], given?: Condition[]) {
  const signers = [];
  for (const w of wallets) signers.push({ publicKey: w.publicKey, nonce: await nonceOf(w) });
  const prepared = prepareVault(readOp(JSON.parse(JSON.stringify(op))), signers, await until(), payer.publicKey.toBase58(), given ?? (await told(op)));
  await send(prepared.finish(prepared.messages.map((message, i) => falcon.sign(message, wallets[i].secretKey))));
}

export function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok    ${what}`);
}
/** Checks that `work` is refused, by the rule numbered `code` if the node says which, and that `watch` stays as it was. */
export const refusals = (watch: () => Promise<unknown>) => async (what: string, work: () => Promise<unknown>, code?: number) => {
  const before = String(await watch());
  let error: any;
  try {
    await work();
  } catch (caught) {
    error = caught;
  }
  if (!error) throw new Error(`FAILED: ${what} was accepted`);
  const reason = [error.message, ...(error.logs ?? error.transactionLogs ?? []), JSON.stringify(error.cause ?? error.context ?? {}, (_, v) => (typeof v === "bigint" ? `${v}` : v))].join(" ");
  if (!/simulation|instruction|program error/i.test(reason)) throw error;
  const given = /custom program error: 0x([0-9a-f]+)/i.exec(reason);
  if (code !== undefined && given && parseInt(given[1], 16) !== code) throw new Error(`FAILED: ${what}: expected error ${code}, got ${parseInt(given[1], 16)}`);
  if (String(await watch()) !== before) throw new Error(`FAILED: ${what} moved something`);
  console.log(`ok    refused: ${what}${given ? `  (error ${parseInt(given[1], 16)})` : ""}`);
};
