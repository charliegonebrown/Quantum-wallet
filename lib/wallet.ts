"use client";
/** What the screens use: the stored wallet, its live state, and sending. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { NETWORK_FEE, isAddress, prepareTransfer, type Transfer } from "./account";
import { expirySlot, history, minimumTo, tokenAccountCost, tokens, waitFor, walletState, type Token, type WalletState } from "./chain";
import { fromBase64, toBase64 } from "./encoding";
import { readStored, readWallets, subscribe, type Stored } from "./vault";

export const NETWORK = "Devnet";
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const sol = (lamports: number) => (lamports / 1e9).toLocaleString("en-US", { maximumFractionDigits: 9 });
export type Tx = {
  id: string;
  kind: "sent" | "received";
  peer: string;
  amount: number;
  token: string;
  /** The token's mint, if it isn't SOL. */
  mint?: string;
  /** The change in SOL, for the balance chart: a token transfer can have one too. */
  sol: number;
  time: number | null;
  status: "confirmed" | "pending";
};
export const explorer = (kind: "tx" | "address", id: string) =>
  `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

/** `undefined` until the page has read this device's storage. */
export const useWallets = (): Stored[] => useSyncExternalStore<Stored[]>(subscribe, readWallets, () => none);
const none: Stored[] = [];
export const useStored = (): Stored | null | undefined =>
  useSyncExternalStore<Stored | null | undefined>(subscribe, readStored, () => undefined);

/** Read `load` now, every `seconds`, and when the app comes back to the front. */
export function useLive<T>(load: (() => Promise<T>) | null, seconds: number) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  const run = useRef(0);
  const refresh = useCallback(async () => {
    if (!load) return;
    const id = ++run.current;
    try {
      const next = await load();
      if (id === run.current) (setValue(next), setError(""));
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }, [load]);
  useEffect(() => {
    setValue(undefined);
    void refresh();
    return () => void run.current++;
  }, [refresh]);
  useEffect(() => {
    const visible = () => document.visibilityState === "visible" && void refresh();
    const timer = setInterval(visible, seconds * 1000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh, seconds]);
  return { value, error, refresh };
}

export function useWalletState(address: string | undefined) {
  const load = useCallback(() => walletState(address!), [address]);
  return useLive<WalletState>(address ? load : null, 20);
}
export function useTokens(address: string | undefined) {
  const load = useCallback(() => tokens(address!), [address]);
  return useLive<Token[]>(address ? load : null, 30);
}
export function useHistory(address: string | undefined, limit: number) {
  const load = useCallback(() => history(address!, limit), [address, limit]);
  const [soon, setSoon] = useState(false);
  const live = useLive<Tx[]>(address ? load : null, soon ? 8 : 45);
  // Something still confirming: look again sooner, until it is final.
  useEffect(() => { if (live.value) setSoon(live.value.some((t) => t.status === "pending")); }, [live.value]);
  return live;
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

/** Everything the signature will cover, checked before it is shown for review. */
export async function quote(wallet: Stored, to: string, amount: bigint, token?: Token): Promise<Quote> {
  if (!isAddress(to)) throw new Error("Enter a valid Solana address.");
  if (to === wallet.address) throw new Error("That's your own address.");
  const [state, minimum, rent, held, validUntil, { payer }] = await Promise.all([
    walletState(wallet.address),
    minimumTo(to),
    token ? tokenAccountCost(to, token.mint) : 0,
    token ? tokens(wallet.address) : [],
    expirySlot(),
    relay<{ payer: string }>(),
  ]);
  if (!state.nonce) throw new Error("Activate this wallet before sending.");
  const common = { to, lamports: amount, nonce: state.nonce, validUntil, feePayer: payer };
  if (token) {
    if (amount > (held.find((t) => t.mint === token.mint)?.amount ?? 0n)) throw new Error("That's more than your balance.");
    if (state.sendable === 0) throw new Error(`You need ${sol(Number(NETWORK_FEE))} SOL in your wallet for the network fee.`);
    if (rent > state.sendable) throw new Error(`They have no ${token.symbol} account yet. Opening one needs ${sol(rent)} SOL in your wallet, and the network fee.`);
    return { ...common, symbol: token.symbol, decimals: token.decimals, token: { mint: token.mint, decimals: token.decimals, rent: BigInt(rent) } };
  }
  if (amount > BigInt(state.sendable)) throw new Error(`That's more than your balance, with the ${sol(Number(NETWORK_FEE))} SOL network fee.`);
  if (amount < BigInt(minimum)) throw new Error(`That address is new, so it needs at least ${sol(minimum)} SOL.`);
  return { ...common, symbol: "SOL", decimals: 9 };
}

/** A transfer signed and not yet sent. */
export type Signed = { body: Record<string, unknown>; digest: Uint8Array };
/** What Solana says a transfer will change, in lamports and the token's units. */
export type Change = { who: "you" | "them"; lamports: string; units?: string };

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
    body: {
      action: "send",
      feePayer: q.feePayer,
      publicKey: wallet.publicKey,
      to: q.to,
      lamports: q.lamports.toString(),
      validUntil: q.validUntil.toString(),
      nonce: toBase64(q.nonce),
      falconSignature: toBase64(signature),
      ...(q.token && { token: { ...q.token, rent: q.token.rent.toString() } }),
    },
  };
}

/** Asks Solana what the signed transfer would do. Sends nothing. */
export const checkTransfer = async (signed: Signed) => (await relay<{ changes: Change[] }>({ ...signed.body, preview: true })).changes;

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

export const sendSigned = (wallet: Stored, signed: Signed) => deliver(signed.body, wallet.address, signed.digest);

/**
 * Signs and sends. `open` gives the Falcon key, from a password or a
 * fingerprint. Returns the transaction, or null if it landed but its signature
 * got lost on the way back.
 */
export async function signAndSend(wallet: Stored, q: Quote, open: () => Promise<Uint8Array>): Promise<string | null> {
  return sendSigned(wallet, await signTransfer(wallet, q, open));
}

/** Sends what is signed, and finds out what happened if the answer gets lost. */
export async function deliver(body: object, address: string, digest: Uint8Array): Promise<string | null> {
  try {
    return (await relay<{ signature: string }>(body)).signature;
  } catch (error) {
    if (error instanceof Declined) throw error;
    // The answer was lost, perhaps after it was sent. Doing it again could do it
    // twice, so ask the chain: once it lands, its digest is the account's nonce.
    for (let i = 0; i < 12; i++) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const state = await walletState(address).catch(() => null);
      if (state?.nonce && toBase64(state.nonce) === toBase64(digest)) return null;
    }
    throw new Error("The connection dropped, so this may still arrive. Wait two minutes and check your balance before you send again.");
  }
}
