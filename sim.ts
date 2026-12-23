// Asks devnet what would happen if the owner approved. Nothing is signed or sent.
import { Connection, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { approveUpdate, declineUpdate } from "./lib/programs";
const connection = new Connection("https://api.devnet.solana.com", "confirmed"), owner = new PublicKey(process.argv[2]), upload = new PublicKey(process.argv[3]), payer = new PublicKey("7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i");
for (const [what, by, ix] of [["approve", owner, approveUpdate(owner, "guard", upload)], ["approve by another key", payer, approveUpdate(payer, "guard", upload)], ["decline", owner, declineUpdate(owner, upload)]] as const) {
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: (await connection.getLatestBlockhash()).blockhash, instructions: [ix] }).compileToV0Message());
  const r = await fetch("https://api.devnet.solana.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "simulateTransaction", params: [Buffer.from(tx.serialize()).toString("base64"), { sigVerify: false, replaceRecentBlockhash: true, encoding: "base64", commitment: "confirmed" }] }) });
  const { result, error } = await r.json();
  console.log("SIM", what, "as", by.toBase58().slice(0, 4), JSON.stringify(result?.value?.err ?? error ?? "would succeed"), result?.value?.unitsConsumed, JSON.stringify(result?.value?.logs?.slice(-4)));
}
process.exit(0);
