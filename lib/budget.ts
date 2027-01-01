/**
 * What the relayer may give away or lose in an hour. Servers come and go, and
 * each would keep a count of its own. So the count is on Solana, where all of
 * them see the same one: what the fee key holds now, against what it held an
 * hour ago. Transactions that repay their fee don't show in it.
 *
 * Every free transaction also ends with a check that Solana makes itself: the
 * key must still hold at least so much. However many servers send at once,
 * together they can't go below that.
 */
import { SystemProgram, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { NETWORK_FEE } from "./account";
import { RPC_URL } from "./rpc";

/** Lamports in an hour: the fees of 300 transactions. */
export const FREE_PER_HOUR = 300n * NETWORK_FEE;
/**
 * And what it may lose, in all, before it stops sending what sites write. Those
 * repay their fee too, unless one passes every check and then fails, which it
 * can do on purpose: Solana keeps the fee. People's own payments go on.
 */
export const LOST_PER_HOUR = 3_000n * NETWORK_FEE;
/** Free steps leave this alone. It is for emergencies, and for paying ahead for those who repay. */
export const RESERVE = 1_000n * NETWORK_FEE;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(RPC_URL, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }).catch(() => null);
    const answer = response?.ok ? await response.json().catch(() => null) : null;
    if (answer && !answer.error) return answer.result;
    if (attempt === 3) throw new Error(`Solana didn't answer ${method}`);
    await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
  }
}

const confirmed = { commitment: "confirmed" }, HOUR = 3600;
/** What `key` held an hour ago, or as far back as its last thousand transactions go. */
async function before(key: string): Promise<bigint> {
  const list = await rpc<{ signature: string; blockTime: number | null }[]>("getSignaturesForAddress", [key, { ...confirmed, limit: 1000 }]);
  const then = list.find((s) => s.blockTime !== null && s.blockTime < Date.now() / 1000 - HOUR) ?? list.at(-1);
  if (!then) return 0n;
  const tx = await rpc<any>("getTransaction", [then.signature, { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 }]);
  const at = [...(tx?.transaction?.message?.accountKeys ?? []), ...(tx?.meta?.loadedAddresses?.writable ?? []), ...(tx?.meta?.loadedAddresses?.readonly ?? [])].indexOf(key);
  return at < 0 ? 0n : BigInt(tx.meta.postBalances[at]);
}

/** The most that each key has held lately, as this server knows it. */
const seen = new Map<string, { at: number; most: bigint }>();
export class Spent extends Error {}

/** What `key` holds now, and the most that it held within the hour. */
async function purse(key: PublicKey) {
  const id = key.toBase58(), now = BigInt((await rpc<{ value: number }>("getBalance", [id, confirmed])).value);
  const kept = seen.get(id), known = kept && Date.now() - kept.at < 300_000 ? kept : { at: Date.now(), most: await before(id) };
  // Topped up meanwhile: what came in doesn't make this hour's share any larger.
  const most = known.most > now ? known.most : now;
  seen.set(id, { at: known.at, most });
  return { now, most };
}
/** Throws `Spent` if `key` has lost too much within the hour to send more of what sites write. */
export async function heed(key: PublicKey) {
  const { now, most } = await purse(key);
  if (most - now > LOST_PER_HOUR) throw new Spent("This hour's losses are as large as they may get");
}
/** `instructions`, which `key` pays for and nobody repays, as they may be sent. Throws `Spent` if this hour's share is gone. */
export async function free(key: PublicKey, instructions: TransactionInstruction[]): Promise<TransactionInstruction[]> {
  const { now, most } = await purse(key);
  const floor = most - FREE_PER_HOUR > RESERVE ? most - FREE_PER_HOUR : RESERVE;
  if (now - NETWORK_FEE < floor) throw new Spent("This hour's share of free transactions is spent");
  // To itself, so it moves nothing. But Solana refuses it, and everything with it, if the key holds less.
  return [...instructions, SystemProgram.transfer({ fromPubkey: key, toPubkey: key, lamports: floor })];
}
