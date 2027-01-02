/**
 * What the relayer may give away, and lose, in an hour. Servers come and go, and
 * each would keep a count of its own. So the count is on Solana, where all of
 * them see the same one: what the fee key holds now, against the most that it
 * held within the hour, and how many of its transactions failed meanwhile. Those
 * that repay their fee don't show in it.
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
/** Once the key holds no more than this, only emergencies go out. */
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

const confirmed = { commitment: "confirmed" }, HOUR = 3600, STEP = 300;
/** What a key held once a transaction was through. That never changes, so each is asked for once. */
const then = new Map<string, bigint>();
async function heldAfter(key: string, signature: string): Promise<bigint> {
  const id = `${key}/${signature}`, had = then.get(id);
  if (had !== undefined) return had;
  const tx = await rpc<any>("getTransaction", [signature, { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 }]);
  const at = [...(tx?.transaction?.message?.accountKeys ?? []), ...(tx?.meta?.loadedAddresses?.writable ?? []), ...(tx?.meta?.loadedAddresses?.readonly ?? [])].indexOf(key);
  if (at < 0) return 0n;
  if (then.size > 1000) then.clear();
  then.set(id, BigInt(tx.meta.postBalances[at]));
  return then.get(id)!;
}

type Hour = { now: bigint; most: bigint; lost: bigint };
/** The last hour of `key`: what it holds now, the most that it held, and what it lost to transactions that failed. */
async function hour(key: string): Promise<Hour> {
  const now = BigInt((await rpc<{ value: number }>("getBalance", [key, confirmed])).value), since = Date.now() / 1000 - HOUR;
  // Where to look for the most that it held: after the last transaction before this hour, and after the first of every five minutes since. So SOL that came in meanwhile hides nothing for longer than that.
  const looks = new Map<number, string>();
  let failed = 0n, last: string | undefined;
  // On a quiet day one short page reaches back an hour. Under attack it takes more, and ten thousand say enough.
  for (let page = 0, done = false; page < 11 && !done; page++) {
    const limit = page ? 1000 : 100, list = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>("getSignaturesForAddress", [key, { ...confirmed, limit, ...(last && { before: last }) }]);
    for (const s of list) {
      last = s.signature;
      done = s.blockTime !== null && s.blockTime < since;
      looks.set(done ? -1 : Math.floor((s.blockTime ?? 0) / STEP), last);
      if (done) break;
      if (s.err) failed++;
    }
    if (list.length < limit) break;
  }
  const most = (await Promise.all([...looks.values()].map((signature) => heldAfter(key, signature)))).reduce((a, b) => (b > a ? b : a), now), gone = most - now;
  // A failed transaction of somebody else may name this key. It can't count for more than what is gone.
  return { now, most, lost: failed * NETWORK_FEE < gone ? failed * NETWORK_FEE : gone };
}

export class Spent extends Error {}

const known = new Map<string, { at: number; hour: Promise<Hour> }>();
/** What of it may go out now, if it repays its fee: everything, or only what people send themselves, or nothing. Each server looks once a minute. */
export async function mayGo(key: PublicKey): Promise<"everything" | "payments" | "nothing"> {
  const id = key.toBase58();
  let kept = known.get(id);
  if (!kept || Date.now() - kept.at > 60_000) {
    kept = { at: Date.now(), hour: hour(id) };
    known.set(id, kept);
    kept.hour.catch(() => known.delete(id));
  }
  const { now, lost } = await kept.hour;
  return now <= RESERVE || lost > LOST_IN_ALL ? "nothing" : lost > LOST_TO_SITES ? "payments" : "everything";
}

/** `instructions`, which `key` pays for and nobody repays, as they may be sent. Throws `Spent` if this hour's share is gone. */
export async function free(key: PublicKey, instructions: TransactionInstruction[]): Promise<TransactionInstruction[]> {
  const { now, most, lost } = await hour(key.toBase58());
  // What failed has a share of its own. Else anyone could use up this one without spending anything themselves. That one has an end as well, because others can make transactions that look like it.
  const share = most - (lost < LOST_IN_ALL ? lost : LOST_IN_ALL) - FREE_PER_HOUR, floor = share > RESERVE ? share : RESERVE;
  if (now - NETWORK_FEE < floor) throw new Spent("This hour's share of free transactions is spent");
  // To itself, so it moves nothing. But Solana refuses it, and everything with it, if the key holds less.
  return [...instructions, SystemProgram.transfer({ fromPubkey: key, toPubkey: key, lamports: floor })];
}
