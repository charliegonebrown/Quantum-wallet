"use client";
/** What the screens use: the stored wallet, its live state, and sending. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { NETWORK_FEE, isAddress, prepareTransfer, type Transfer } from "./account";
import { recall, remember } from "./cache";
import { expirySlot, minimumTo, tokenAccountCost, tokens, vaultAt, waitFor, walletState, type Token, type WalletState } from "./chain";
import { fromBase64, toBase64 } from "./encoding";
import type { Condition } from "./expect";
import { history, type Tx } from "./history";
import { NETWORK } from "./network";
import { formatUnits } from "./units";
import { readStored, readWallets, subscribe, type Stored } from "./vault";

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const sol = (lamports: number) => formatUnits(BigInt(lamports), 9);
export type { Tx };
export const explorer = (kind: "tx" | "address", id: string) =>
  `https://explorer.solana.com/${kind}/${id}${NETWORK.explorer}`;

/** `undefined` until the page has read this device's storage. */
export const useWallets = (): Stored[] => useSyncExternalStore<Stored[]>(subscribe, readWallets, () => none);
const none: Stored[] = [];
export const useStored = (): Stored | null | undefined =>
  useSyncExternalStore<Stored | null | undefined>(subscribe, readStored, () => undefined);

/**
 * Read `load` now, every `seconds`, and when the app comes back to the front.
 * With a `key`, starts from what was last seen under it, and keeps what it reads.
 */
export function useLive<T>(load: (() => Promise<T>) | null, seconds: number, key?: string) {
  const [value, setValue] = useState<T | undefined>(() => (key ? recall<T>(key)?.value : undefined));
  const [error, setError] = useState("");
  const run = useRef(0), shown = useRef(key);
  const refresh = useCallback(async () => {
    if (!load) return;
    const id = ++run.current;
    try {
      const next = await load();
      if (id !== run.current) return;
      setValue(next);
      setError("");
      if (key) remember(key, next);
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }, [load, key]);
  useEffect(() => {
    // Another wallet: nothing of the last one may stay on screen.
    if (!key || shown.current !== key) setValue(key ? recall<T>(key)?.value : undefined);
    shown.current = key;
    void refresh();
    return () => void run.current++;
  }, [refresh, key]);
  useEffect(() => {
    const visible = () => document.visibilityState === "visible" && void refresh();
    const timer = setInterval(visible, seconds * 1000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
    };
  }, [refresh, seconds]);
  return { value, error, refresh };
}

export function useWalletState(address: string | undefined) {
  const load = useCallback(() => walletState(address!), [address]);
  return useLive<WalletState>(address ? load : null, 20, address && `state/${address}`);
}
export function useTokens(address: string | undefined) {
  const load = useCallback(() => tokens(address!), [address]);
  return useLive<Token[]>(address ? load : null, 30, address && `tokens/${address}`);
}
/** The wallet's last transactions, and `more()` for older ones. */
export function useHistory(address: string, page: number) {
  const limit = useRef(page);
  const load = useCallback(() => history(address, limit.current), [address]);
  const [soon, setSoon] = useState(false), [busy, setBusy] = useState(false);
  const { value, error, refresh } = useLive(load, soon ? 8 : 45, `history/${address}`);
  // Something still confirming: look again sooner, until it is final.
  useEffect(() => { if (value) setSoon(value.list.some((t) => t.status === "pending")); }, [value]);
  const more = useCallback(async () => { limit.current += page; setBusy(true); await refresh(); setBusy(false); }, [page, refresh]);
  return { value: value?.list, older: value?.more ?? false, busy, more, error, refresh };
}

/** The relayer said no: nothing was sent. Any other failure leaves that open. */
class Declined extends Error {}

export async function relay<T>(body?: object): Promise<T> {
  const response = await fetch("/api/relay", {
    method: body ? "POST" : "GET",
    ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) {
    const text = answer.error ?? "The relayer isn't answering. Try again shortly.";
    throw response.status < 500 && answer.error ? new Declined(text) : new Error(text);
  }
  return answer;
}

/**
 * Create the account on chain. Its deposit comes from the SOL already at the
 * address: the relayer pays the network fee alone.
 */
export async function activate(wallet: Stored) {
  const { signature } = await relay<{ signature: string | null }>({ action: "activate", publicKey: wallet.publicKey });
  if (signature && (await waitFor(signature)) === "failed") throw new Error("Activation failed. Try again.");
}

export type Quote = Omit<Transfer, "publicKey"> & { symbol: string; decimals: number };

/** Everything the signature will cover, checked before it is shown for review. `given` is what must be so of the receiver (lib/expect.ts). */
export async function quote(wallet: Stored, to: string, amount: bigint, token?: Token, given?: Condition[]): Promise<Quote> {
  if (!isAddress(to)) throw new Error("Enter a valid Solana address.");
  if (to === wallet.address) throw new Error("That's your own address.");
  const [state, minimum, rent, held, validUntil, { payer }, vault] = await Promise.all([
    stateToSign(wallet.address),
    minimumTo(to),
    token ? tokenAccountCost(to, token.mint) : 0,
    token ? tokens(wallet.address) : [],
    expirySlot(),
    relay<{ payer: string }>(),
    token ? vaultAt(to) : null,
  ]);
  if (!state.nonce) throw new Error("Activate this wallet before sending.");
  const common = { to, lamports: amount, nonce: state.nonce, validUntil, feePayer: payer, given };
  if (token) {
    if (vault && !vault.takesTokens) throw new Error("That address is a vault that can't hold tokens. They would be stuck there.");
    if (amount > (held.find((t) => t.mint === token.mint)?.amount ?? 0n)) throw new Error("That's more than your balance.");
    if (state.sendable === 0) throw new Error(`You need ${sol(Number(NETWORK_FEE))} SOL in your wallet for the network fee.`);
    if (rent > state.sendable) throw new Error(`That address has no ${token.symbol} account yet. Opening one needs ${sol(rent)} SOL in your wallet, and the network fee.`);
    return { ...common, symbol: token.symbol, decimals: token.decimals, token: { mint: token.mint, decimals: token.decimals, rent: BigInt(rent) } };
  }
  if (amount > BigInt(state.sendable)) throw new Error(`That's more than your balance, with the ${sol(Number(NETWORK_FEE))} SOL network fee.`);
  if (amount < BigInt(minimum)) throw new Error(`That address is new, so it needs at least ${sol(minimum)} SOL.`);
  return { ...common, symbol: "SOL", decimals: 9 };
}

/** Something signed and not yet sent. `what` it is, to say what became of it. */
export type Signed = { body: Record<string, unknown>; digest: Uint8Array; what?: string };
/** What Solana says a transfer will change, in lamports and the token's units. */
export type Change = { who: "you" | "them"; lamports: string; units?: string };

/** A transfer in a request: everything about it but who signs, and when. */
const asked = ({ to, lamports, feePayer, token }: Quote) => ({ feePayer, to, lamports: lamports.toString(), ...(token && { token: { ...token, rent: token.rent.toString() } }) });

/** Asks Solana what a transfer would do. Nothing is signed for that: whoever had it signed could send it, and its owner may still change their mind. */
export const checkTransfer = async (wallet: Stored, q: Quote) =>
  (await relay<{ changes: Change[] }>({ action: "check", publicKey: wallet.publicKey, ...asked(q) })).changes;

export async function signTransfer(wallet: Stored, q: Quote, open: () => Promise<Uint8Array>): Promise<Signed> {
  const publicKey = fromBase64(wallet.publicKey, 897);
  const prepared = prepareTransfer({ ...q, publicKey });
  const secret = await open();
  let signature: Uint8Array;
  try {
    signature = falcon.sign(prepared.messages[0], secret);
  } finally {
    secret.fill(0);
  }
  return {
    digest: prepared.digest,
    what: `Your payment of ${formatUnits(q.lamports, q.decimals)} ${q.symbol} to ${short(q.to)}`,
    body: {
      action: "send",
      publicKey: wallet.publicKey,
      ...asked(q),
      given: q.given ?? [],
      validUntil: q.validUntil.toString(),
      nonce: toBase64(q.nonce),
      falconSignature: toBase64(signature),
    },
  };
}

/** Whether Solana's answer is exactly what was reviewed: anything else is a reason to stop. */
export function matches(q: Quote, changes: Change[]) {
  const you = changes.find((c) => c.who === "you"), them = changes.find((c) => c.who === "them");
  if (!you || !them) return false;
  // You pay the amount and the network fee; for a token, its account's deposit and the fee in SOL.
  const amount = q.lamports.toString(), fee = NETWORK_FEE;
  // Sending to the relayer itself: it pays the fee and is repaid, so it gets the amount, give or take the fee.
  const got = BigInt(them.lamports), paid = q.to === q.feePayer ? got <= q.lamports + fee && got >= q.lamports - 100_000n : them.lamports === amount;
  if (!q.token) return you.lamports === (-q.lamports - fee).toString() && paid;
  return you.units === (-q.lamports).toString() && them.units === amount && you.lamports === (-q.token.rent - fee).toString() && them.lamports === "0";
}

/**
 * Signs and sends. `open` gives the Falcon key, from a password or a
 * fingerprint. Returns the transaction, or null if it landed but its signature
 * got lost on the way back.
 */
export async function signAndSend(wallet: Stored, q: Quote, open: () => Promise<Uint8Array>): Promise<string | null> {
  return deliver(await signTransfer(wallet, q, open), wallet.address);
}

/** Sends what is signed, and finds out what happened if the answer gets lost. */
export async function deliver(signed: Signed, address: string): Promise<string | null> {
  // Once it lands, its digest is the account's nonce.
  const landed = async () => { const state = await walletState(address).catch(() => null); return !!state?.nonce && toBase64(state.nonce) === toBase64(signed.digest); };
  try {
    return (await relay<{ signature: string }>(signed.body)).signature;
  } catch (error) {
    // The answer was lost, perhaps after it was sent. Doing it again could do it twice, so ask the chain.
    for (let i = 0; i < (error instanceof Declined ? 1 : 12); i++) {
      if (!(error instanceof Declined)) await new Promise((resolve) => setTimeout(resolve, 2500));
      if (await landed()) return null;
    }
    doubt(address, signed);
    throw error instanceof Declined ? error : new Error("The connection dropped, so this may still arrive. Wait two minutes and check your balance before you send again.");
  }
}
/** What became of it, once Solana says. */
export async function outcome(id: string | null, signed: Signed, address: string) {
  const result = id ? await waitFor(id).catch(() => "unknown" as const) : "confirmed";
  if (result !== "confirmed") doubt(address, signed);
  return result;
}

/**
 * What was signed and, as far as Talon was told, didn't go through. Whoever said so could be wrong, or lie. But if it did, the
 * wallet's nonce is the number that was signed, and nothing else can be signed without reading it. So Talon looks for it
 * before each signature, and nobody does the same thing twice because they were told that it had failed.
 */
type Doubt = { digest: string; what: string }[];
const doubts = (address: string) => recall<Doubt>(`doubt/${address}`)?.value ?? [];
const doubt = (address: string, { digest, what = "The last thing you signed" }: Signed) =>
  remember(`doubt/${address}`, [...doubts(address), { digest: toBase64(digest), what }].slice(-5));
/** The wallet as it is, to sign something with it. */
export async function stateToSign(address: string): Promise<WalletState> {
  const state = await walletState(address), now = state.nonce && toBase64(state.nonce), landed = doubts(address).find((d) => d.digest === now);
  if (!landed) return state;
  remember(`doubt/${address}`, []);
  throw new Error(`${landed.what} went through after all. Look at Activity before you do it again.`);
}
