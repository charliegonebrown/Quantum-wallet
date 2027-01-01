/**
 * What the relayer may give away, and lose, in an hour. Servers come and go, and
 * each would keep a count of its own. So the count is on Solana, where all of
 * them see the same one: what the fee key holds now, against what it held an
 * hour ago, and how many of its transactions failed meanwhile. Those that repay
 * their fee don't show in it.
 *
 * Every free transaction also ends with a check that Solana makes itself: the
 * key must still hold at least so much. However many servers send at once,
 * together they can't go below that.
 */
import { SystemProgram, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { NETWORK_FEE } from "./account";
import { RPC_URL } from "./rpc";

/** Lamports in an hour: the fees of 300 transactions that nobody repays. */
export const FREE_PER_HOUR = 300n * NETWORK_FEE;
/**
 * Everything else repays its fee, unless it passes every check and then fails: Solana keeps the fee, and undoes the rest.
 * It can be done on purpose, by a site's program, or by signing many transactions of which only one can go through. So
 * there is an end to it. First to what sites write, and much later to people's own payments.
 */
export const LOST_TO_SITES = 2_000n * NETWORK_FEE, LOST_IN_ALL = 8_000n * NETWORK_FEE;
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
/** What `key` held once a transaction was through. */
async function heldAfter(key: string, signature: string): Promise<bigint> {
  const tx = await rpc<any>("getTransaction", [signature, { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 }]);
  const at = [...(tx?.transaction?.message?.accountKeys ?? []), ...(tx?.meta?.loadedAddresses?.writable ?? []), ...(tx?.meta?.loadedAddresses?.readonly ?? [])].indexOf(key);
  return at < 0 ? 0n : BigInt(tx.meta.postBalances[at]);
}

type Hour = { now: bigint; most: bigint; lost: bigint };
/** The last hour of `key`: what it holds now, the most that it held, and what it lost to transactions that failed. */
async function hour(key: string): Promise<Hour> {
  const now = BigInt((await rpc<{ value: number }>("getBalance", [key, confirmed])).value), since = Date.now() / 1000 - HOUR;
  let failed = 0n, last: string | undefined;
  // On a quiet day one short page reaches back an hour. Under attack it takes more, and ten thousand say enough.
  for (let page = 0, done = false; page < 11 && !done; page++) {
    const limit = page ? 1000 : 100, list = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>("getSignaturesForAddress", [key, { ...confirmed, limit, ...(last && { before: last }) }]);
    for (const s of list) {
      last = s.signature;
      if (s.blockTime !== null && s.blockTime < since) { done = true; break; }
      if (s.err) failed++;
    }
    if (list.length < limit) break;
  }
  const then = last ? await heldAfter(key, last) : 0n;
  // Topped up meanwhile: what came in doesn't make this hour's share any larger.
  const most = then > now ? then : now, gone = most - now;
  // A failed transaction of somebody else may name this key. It can't count for more than what is gone.
  return { now, most, lost: failed * NETWORK_FEE < gone ? failed * NETWORK_FEE : gone };
}

export class Spent extends Error {}

const known = new Map<string, { at: number; hour: Promise<Hour> }>();
/** Throws `Spent` if `key` has lost more than `most` within the hour. Each server looks once a minute. */
export async function heed(key: PublicKey, most: bigint) {
  const id = key.toBase58();
  let kept = known.get(id);
  if (!kept || Date.now() - kept.at > 60_000) {
    kept = { at: Date.now(), hour: hour(id) };
    known.set(id, kept);
    kept.hour.catch(() => known.delete(id));
  }
  if ((await kept.hour).lost > most) throw new Spent("This hour's losses are as large as they may get");
}

/** `instructions`, which `key` pays for and nobody repays, as they may be sent. Throws `Spent` if this hour's share is gone. */
export async function free(key: PublicKey, instructions: TransactionInstruction[]): Promise<TransactionInstruction[]> {
  const { now, most, lost } = await hour(key.toBase58());
  // What failed isn't counted: else anyone could use up this share without spending anything themselves.
  const share = most - lost - FREE_PER_HOUR, floor = share > RESERVE ? share : RESERVE;
  if (now - NETWORK_FEE < floor) throw new Spent("This hour's share of free transactions is spent");
  // To itself, so it moves nothing. But Solana refuses it, and everything with it, if the key holds less.
  return [...instructions, SystemProgram.transfer({ fromPubkey: key, toPubkey: key, lamports: floor })];
}
