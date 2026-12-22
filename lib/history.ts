/**
 * What happened to a wallet, read from the chain. A transaction is a list of
 * calls and balance changes; here it becomes one line a person can read: who
 * it went to, how much moved, and the network fee apart from it.
 */
import { PublicKey } from "@solana/web3.js";
import { NETWORK_FEE, PROGRAM_ID, FALCON512 } from "./account";
import { recall } from "./cache";
import { label, rpc, tokens } from "./chain";
import { fromBase58 } from "./encoding";
import { GUARD, guard } from "./guard";
import { formatUnits } from "./units";

export type Tx = {
  id: string;
  /** For the filter. "other" is what the wallet did by itself: staking, the vault, apps. */
  kind: "sent" | "received" | "other";
  /** In words: Sent, Received, Staked… */
  label: string;
  /** Who it went to or came from. */
  peer?: string;
  /** What moved, in the token's smallest units, without the fee: below zero when it left. Null if nothing did. */
  units: bigint | null;
  decimals: number;
  token: string;
  /** The token's mint, if it isn't SOL. */
  mint?: string;
  /** Something more to say about it: a note its owner wrote, or an amount that waits. */
  note?: string;
  /** The network fee this wallet repaid, in lamports. */
  fee: number;
  /** What it cost to open the receiver's token account, in lamports. */
  rent: number;
  /** The change in the wallet's lamports, everything included: for the balance chart. */
  sol: number;
  time: number | null;
  status: "confirmed" | "pending";
};

type Call = { program: string; accounts: string[]; data: string };
const VECTOR = PROGRAM_ID.toBase58(), VAULTS = GUARD.toBase58();
const STAKE = "Stake11111111111111111111111111111111111111", MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
/** Programs that ordinary transfers go through. Any other means an app was involved. */
const PLAIN = new Set([VECTOR, FALCON512.toBase58(), STAKE, VAULTS, MEMO, TOKEN, "11111111111111111111111111111111", "ComputeBudget111111111111111111111111111111", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"]);

const vaults = new Map<string, string>();
/** The vault this wallet would open. One it recovered from another wallet has another address. */
export function vaultOf(owner: string) {
  if (!vaults.has(owner)) vaults.set(owner, guard(GUARD).address(new PublicKey(owner)).toBase58());
  return vaults.get(owner)!;
}

/** One line for a transaction. Null if it did nothing to this wallet worth a line. */
export function readTx(address: string, id: string, time: number | null, tx: any): Tx | null {
  const { message } = tx.transaction, { meta } = tx;
  const keys: string[] = [...message.accountKeys, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
  const change = keys.map((_, i) => meta.postBalances[i] - meta.preBalances[i]);
  const me = keys.indexOf(address), mine = me < 0 ? 0 : change[me];
  // What a Talon wallet does runs inside the Vector program, so the inner calls matter most.
  const calls: Call[] = [...message.instructions, ...(meta.innerInstructions ?? []).flatMap((i: any) => i.instructions)].map((ix: any) => ({ program: keys[ix.programIdIndex], accounts: ix.accounts.map((a: number) => keys[a]), data: ix.data }));
  const called = (program: string) => calls.filter((c) => c.program === program);
  const amountIn = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset).getBigUint64(1, true);
  const vector = called(VECTOR).map((c) => ({ ...c, bytes: fromBase58(c.data.length < 60 ? c.data : "") }));
  const paidFee = vector.some(({ bytes, accounts }) => bytes[0] === 3 && bytes.length === 9 && accounts[0] === address && accounts[1] === keys[0] && amountIn(bytes) === NETWORK_FEE);
  const fee = paidFee ? Number(NETWORK_FEE) : 0, moved = mine + fee;
  const base = { id, time, status: "confirmed" as const, units: null, decimals: 9, token: "SOL", fee, rent: 0, sol: mine };
  const words = paidFee ? called(MEMO)[0] : undefined;
  const note = words && new TextDecoder().decode(fromBase58(words.data)).slice(0, 200);

  const vault = called(VAULTS)[0];
  if (vault) {
    const bytes = fromBase58(vault.data);
    switch (bytes[0]) {
      case 0: return { ...base, kind: "other", label: "Opened a vault", units: BigInt(moved) };
      case 1: {
        const to = vault.accounts[2], units = amountIn(bytes);
        return to === address
          ? { ...base, kind: "received", label: "From your vault", units, peer: vault.accounts[1] }
          : { ...base, kind: "sent", label: "Sent from vault", units: -units, peer: to };
      }
      case 2: return { ...base, kind: "other", label: "Asked to send from vault", note: `${formatUnits(amountIn(bytes), 9)} SOL, once it has waited` };
      case 3: return { ...base, kind: "other", label: "Changed vault rules" };
      case 4: return moved > 0 ? { ...base, kind: "received", label: "From your vault", units: BigInt(moved), peer: vault.accounts[0] } : null;
      case 5: return { ...base, kind: "other", label: "Cancelled a vault request" };
      case 7: return { ...base, kind: "other", label: "Moved a vault here" };
      default: return null;
    }
  }

  const stake = called(STAKE).map((c) => fromBase58(c.data)[0]);
  if (paidFee && stake.includes(2)) return { ...base, kind: "other", label: "Staked", units: BigInt(moved) };
  if (paidFee && stake.includes(5)) return { ...base, kind: "other", label: "Started unstaking" };
  if (paidFee && stake.includes(4)) return { ...base, kind: "other", label: "Withdrew stake", units: BigInt(moved) };

  const app = paidFee && calls.some((c) => !PLAIN.has(c.program));
  // A token that came or went, whoever's account it is in.
  const held = (list: any[] = []) => {
    const sums = new Map<string, bigint>();
    for (const b of list) sums.set(`${b.mint}/${b.owner}`, (sums.get(`${b.mint}/${b.owner}`) ?? 0n) + BigInt(b.uiTokenAmount.amount));
    return sums;
  };
  const before = held(meta.preTokenBalances), after = held(meta.postTokenBalances);
  for (const b of [...(meta.postTokenBalances ?? []), ...(meta.preTokenBalances ?? [])]) {
    const delta = (owner: string) => (after.get(`${b.mint}/${owner}`) ?? 0n) - (before.get(`${b.mint}/${owner}`) ?? 0n);
    const units = delta(address);
    if (b.owner !== address || units === 0n) continue;
    const owners = [...new Set([...before.keys(), ...after.keys()].filter((k) => k.startsWith(`${b.mint}/`)).map((k) => k.split("/")[1]))];
    const peer = owners.find((owner) => owner !== address && delta(owner) !== 0n && delta(owner) > 0n !== units > 0n);
    const { decimals } = b.uiTokenAmount, one = decimals === 0 && (units === 1n || units === -1n);
    return {
      ...base, units, decimals, mint: b.mint, token: one ? "collectible" : label(b.mint).symbol, rent: Math.max(0, -moved), note,
      ...(app ? { kind: "other", label: "App transaction" } : { kind: units > 0n ? "received" : "sent", label: units > 0n ? "Received" : "Sent", ...(peer && { peer }) }),
    };
  }

  if (moved === 0) {
    if (app) return { ...base, kind: "other", label: "App transaction", note };
    return note ? { ...base, kind: "other", label: "Wrote a note", note } : null;
  }
  // The relayer creating the account and paying its rent, as it once did: that isn't money received.
  if (meta.preBalances[me] === 0 && vector.some(({ bytes }) => bytes[0] === 2)) return null;
  const units = BigInt(moved);
  if (app) return { ...base, kind: "other", label: "App transaction", units, note };
  if (moved > 0 && called(TOKEN).some((c) => c.accounts[1] === address && fromBase58(c.data)[0] === 9)) return { ...base, kind: "other", label: "Closed empty accounts", units };
  let at = -1;
  change.forEach((delta, i) => {
    if (i !== me && Math.sign(delta) === -Math.sign(moved) && (at < 0 || Math.abs(delta) > Math.abs(change[at]))) at = i;
  });
  const peer = keys[at];
  if (moved < 0 && peer === vaultOf(address)) return { ...base, kind: "other", label: "Moved to vault", units, peer };
  return { ...base, kind: moved > 0 ? "received" : "sent", label: moved > 0 ? "Received" : "Sent", units, note, ...(peer && { peer }) };
}

const seen = new Map<string, Tx | null>();
const confirmed = { commitment: "confirmed" };

/** The wallet's last `limit` transactions, newest first, less the ones that did nothing to it. */
export async function history(address: string, limit: number): Promise<{ list: Tx[]; more: boolean }> {
  type Entry = { signature: string; blockTime: number | null; slot: number; err: unknown; confirmationStatus?: string };
  // What was read before never changes, so it isn't asked for again.
  for (const t of recall<{ list: Tx[] }>(`history/${address}`)?.value.list ?? []) if (!seen.has(`${address}/${t.id}`)) seen.set(`${address}/${t.id}`, t);
  // A token sent to us names our token account, and not always our address.
  const accounts = (await tokens(address).catch(() => [])).slice(0, 4).map((t) => t.account);
  const lists = await Promise.all([address, ...accounts].map((account) => rpc<Entry[]>("getSignaturesForAddress", [account, { ...confirmed, limit }])));
  const entries = [...new Map(lists.flat().map((entry) => [entry.signature, entry])).values()].sort((a, b) => b.slot - a.slot);
  const wanted = entries.slice(0, limit).filter((e) => !e.err);
  // Three at a time: quick, and within what the public node allows.
  const queue = wanted.filter((e) => !seen.has(`${address}/${e.signature}`));
  await Promise.all([0, 1, 2].map(async () => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      const tx = await rpc<any>("getTransaction", [e.signature, { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 }]);
      if (!tx) continue;
      // Anyone can send anything here: one that can't be read is left out, and the rest still show.
      let read: Tx | null = null;
      try { read = readTx(address, e.signature, e.blockTime, tx); } catch {}
      seen.set(`${address}/${e.signature}`, read);
    }
  }));
  const list = wanted.flatMap((e): Tx[] => {
    const read = seen.get(`${address}/${e.signature}`);
    // Shown as done only once final: a confirmed block can, rarely, still be undone.
    return read ? [{ ...read, time: read.time ?? e.blockTime, status: e.confirmationStatus === "finalized" ? "confirmed" : "pending" }] : [];
  });
  return { list, more: lists.some((l) => l.length >= limit) };
}
