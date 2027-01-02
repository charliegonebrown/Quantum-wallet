/** GitHub's paying key, and how the scripts here read and send with it: on devnet, or on a local validator with the tests' key. */
import { readFileSync } from "node:fs";
import { Connection, Keypair, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createV1Transaction } from "../lib/vector/index";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
export const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
export const connection = new Connection(RPC_URL, { commitment: "confirmed", ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}) });
export const keyIn = (file: string) => Uint8Array.from(JSON.parse(readFileSync(file, "utf8")));
export const payer = await Keypair.fromSeed(local ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0)) : keyIn(process.env.PAYER_FILE!).slice(0, 32));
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
export const bytesAt = (address: PublicKey) => retry(async () => { const info = await connection.getAccountInfo(address); return info && Uint8Array.from(info.data); });

export async function send(instructions: TransactionInstruction[], others: Keypair[] = []) {
  const { blockhash } = await connection.getLatestBlockhash();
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
      if (!local) console.log(`      https://explorer.solana.com/tx/${signature}?cluster=devnet`);
      return;
    }
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
}
