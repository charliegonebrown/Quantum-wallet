// What changed the relayer's balance lately, one line per transaction.
const RELAYER = "Evqa3uu6oVd7rRhyxzM1qBmuS1K8NLg92yhPBqwRJxGL", names = { G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR: "GUARD", "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn": "VECTOR" };
const rpc = async (method, params) => { for (let i = 0; ; i++) { const r = await fetch("https://api.devnet.solana.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).catch(() => null); if (r?.ok) { const j = await r.json(); if (!j.error) return j.result; } if (i > 9) throw new Error(method); await new Promise((s) => setTimeout(s, 700 * 2 ** Math.min(i, 4))); } };
const list = await rpc("getSignaturesForAddress", [RELAYER, { limit: 45, commitment: "confirmed" }]);
for (const { signature, blockTime, slot, err } of list) {
  const tx = await rpc("getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])], at = keys.indexOf(RELAYER);
  const said = tx.meta.logMessages.filter((l) => /invoke \[[12]\]/.test(l)).map((l) => l.split(" ")[1]).map((p) => names[p] ?? p.slice(0, 5)).join(",");
  const inner = (tx.meta.innerInstructions ?? []).flatMap((g) => g.instructions).filter((i) => names[keys[i.programIdIndex]] === "GUARD").length;
  console.log("REL", new Date(blockTime * 1000).toISOString().slice(11, 19), slot, signature.slice(0, 10), "change", tx.meta.postBalances[at] - tx.meta.preBalances[at], "fee", tx.meta.fee, "ends", tx.meta.postBalances[at], err ? "FAILED" : "", said.slice(0, 90), inner);
}
console.log("REL balance now", (await rpc("getBalance", [RELAYER, { commitment: "confirmed" }])).value);
