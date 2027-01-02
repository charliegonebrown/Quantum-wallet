"use client";
/**
 * Turning an app's transaction into one a Falcon wallet can sign: the same
 * instructions, run by the Vector program on the wallet's behalf. Where an app
 * moves SOL from the wallet the way ordinary wallets do, that becomes a
 * withdrawal from the Vector account, which is where Talon keeps its SOL.
 */
import { Connection, type MessageAddressTableLookup, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { NETWORK_FEE, falconAccount } from "./account";
import { COMPUTE_BUDGET, encodeIx, isWorse, limitsOf, prepareApp, readAppIxs, type AppChanges } from "./app-tx";
import { expirySlot, fairRent } from "./chain";
import { SYSTEM, TOKEN_2022 } from "./effects";
import { fromBase64, toBase64 } from "./encoding";
import { RPC_URL } from "./rpc";
import { MEMOS, isSignIn, signInDomain } from "./sign-in";
import { TOKEN_ACCOUNT_SIZE, largerAccount } from "./token";
import { createWithdrawInstruction } from "./vector/index";
import type { Stored } from "./vault";
import { relay, sol, stateToSign, type Signed } from "./wallet";

const connection = new Connection(RPC_URL, "confirmed");
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/**
 * A note can sign its writer in to a site that looks for one. So a site may not
 * have Talon write a note that signs its visitor in anywhere but there.
 */
function checkNote(note: string, origin: string) {
  if (isSignIn(note)) throw new Error("Talon won't sign this. It writes a sign-in note, which only Talon itself may do.");
  const domain = signInDomain(note);
  if (domain && domain !== new URL(origin).host) throw new Error(`Talon won't sign this. It would sign you in to ${domain.slice(0, 80)}, not to this site.`);
}

/** The instructions of the transaction that the site at `origin` asks for, rewritten for this wallet, and checked. */
export async function importTransaction(wallet: Stored, bytes: Uint8Array, origin: string): Promise<TransactionInstruction[]> {
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(bytes);
  } catch {
    throw new Error("The app sent something that isn't a Solana transaction.");
  }
  const lookups = await Promise.all(
    ("addressTableLookups" in tx.message ? tx.message.addressTableLookups : []).map(async (l: MessageAddressTableLookup) => {
      const table = (await connection.getAddressLookupTable(l.accountKey)).value;
      if (!table) throw new Error("The app's transaction uses an address table that isn't there.");
      return table;
    })
  );
  const message = TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: lookups });
  const publicKey = fromBase64(wallet.publicKey, 897);
  const account = falconAccount(publicKey);
  const me = account.address.toBase58(), system = account.systemAddress;
  const out: TransactionInstruction[] = [], opened = new Set<string>();
  for (const ix of message.instructions) {
    const program = ix.programId.toBase58();
    if (program === COMPUTE_BUDGET) continue; // Talon pays the fee, so it sets it.
    if (MEMOS.has(program)) checkNote(new TextDecoder().decode(ix.data), origin);
    // The app's fee payer, if it was this wallet, isn't a signer of any instruction.
    const data = new DataView(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength), kind = data.byteLength >= 4 ? data.getUint32(0, true) : -1;
    if (program === SYSTEM && kind === 2 && ix.keys[0]?.pubkey.toBase58() === me) {
      out.push(createWithdrawInstruction(account.address, ix.keys[1].pubkey, data.getBigUint64(4, true)));
      continue;
    }
    // A token account paid for by the wallet: the system address pays, with SOL moved there first.
    if (program === ATA && ix.keys[0]?.pubkey.toBase58() === me && (ix.data.length === 0 || ix.data[0] <= 1)) {
      const at = ix.keys[1].pubkey.toBase58(), larger = ix.keys[5]?.pubkey.toBase58() === TOKEN_2022;
      const [there, mint] = await Promise.all([connection.getAccountInfo(ix.keys[1].pubkey), larger ? connection.getAccountInfo(ix.keys[3].pubkey) : null]);
      // If it is there already, or was asked for before.
      if (ix.data[0] === 1 && (there?.data.length || opened.has(at))) continue;
      opened.add(at);
      // Less what somebody sent to that address already: the rest is all that Solana takes.
      const size = mint ? largerAccount(mint.data) : TOKEN_ACCOUNT_SIZE, deposit = BigInt(fairRent(size, Number(await connection.getMinimumBalanceForRentExemption(size)))) - BigInt(there?.lamports ?? 0);
      if (deposit > 0n) out.push(createWithdrawInstruction(account.address, system, deposit));
      out.push(new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: [{ ...ix.keys[0], pubkey: system }, ...ix.keys.slice(1)] }));
      continue;
    }
    out.push(ix);
  }
  if (out.length === 0) throw new Error("The app's transaction does nothing.");
  // A site may want no more than the wallet to pay: then no instruction names it.
  if (!message.payerKey.equals(account.address) && !out.some((ix) => ix.keys.some((k) => k.isSigner && (k.pubkey.equals(account.address) || k.pubkey.equals(system))))) throw new Error("This transaction doesn't need your wallet.");
  const { payer } = await relay<{ payer: string }>();
  // The relayer checks the same way: better to say no before the password.
  readAppIxs(out.map(encodeIx), publicKey, payer);
  return out;
}

/** What a site's transaction would do, from Solana's simulation of it. Nothing is signed for that. */
export const lookAt = async (wallet: Stored, instructions: TransactionInstruction[]) =>
  (await relay<{ changes: AppChanges }>({ action: "look", publicKey: wallet.publicKey, instructions: instructions.map(encodeIx) })).changes;

/** What a site's transaction would do now is worse than what its owner has read. */
export class Changed extends Error {
  constructor(readonly now: AppChanges) { super("It has changed meanwhile. This is what it does now."); }
}

/**
 * Signs a site's transaction, and with it what it was shown to do. Without `read` it is Talon's own, and only costs the network fee.
 * Reading takes a while, in which prices move, and something may arrive that the limits don't know of. So Talon looks once more.
 */
export async function signApp(wallet: Stored, instructions: TransactionInstruction[], read: AppChanges | null, open: () => Promise<Uint8Array>): Promise<Signed> {
  const publicKey = fromBase64(wallet.publicKey, 897);
  const [state, validUntil, { payer }, now] = await Promise.all([stateToSign(wallet.address), expirySlot(), relay<{ payer: string }>(), read && lookAt(wallet, instructions)]);
  if (!state.nonce) throw new Error("Activate this wallet before using apps.");
  if (state.sendable === 0) throw new Error(`You need ${sol(Number(NETWORK_FEE))} SOL in your wallet for the network fee.`);
  if (read && now && isWorse(now, read)) throw new Changed(now);
  const limits = read && now ? limitsOf(now, read) : { sol: String(state.sendable), tokens: [], shut: [] };
  const stock = now?.stock ?? null, prepared = prepareApp({ publicKey, nonce: state.nonce, validUntil, feePayer: payer, instructions, limits, stock });
  const secret = await open();
  let signature: Uint8Array;
  try {
    signature = falcon.sign(prepared.messages[0], secret);
  } finally {
    secret.fill(0);
  }
  return {
    digest: prepared.digest,
    body: { action: "app", feePayer: payer, publicKey: wallet.publicKey, nonce: toBase64(state.nonce), validUntil: validUntil.toString(), instructions: instructions.map(encodeIx), limits, stock, falconSignature: toBase64(signature) },
  };
}

/** Sites the owner let connect, on this device. Connecting only shares the address. */
const KEY = "quantum-wallet/sites";
export type Site = { origin: string; address: string; since: number };
export const readSites = (): Site[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
export const isConnected = (origin: string, address: string) => readSites().some((s) => s.origin === origin && s.address === address);
export function addSite(origin: string, address: string) {
  localStorage.setItem(KEY, JSON.stringify([...readSites().filter((s) => !(s.origin === origin && s.address === address)), { origin, address, since: Date.now() }]));
  dispatchEvent(new Event("storage"));
}
export function removeSite(origin: string, address: string) {
  localStorage.setItem(KEY, JSON.stringify(readSites().filter((s) => !(s.origin === origin && s.address === address))));
  dispatchEvent(new Event("storage"));
}
