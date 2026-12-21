/** What the browser reads from devnet. It only reads: the relayer sends. */
import { NETWORK_FEE, ACCOUNT_SIZE, FALCON512, PROGRAM_ID, VALID_SLOTS } from "./account";
import { deserializeVectorAccount } from "./vector/index";
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";
import { GUARD, VAULT_SIZE, readVault, type GuardVault } from "./guard";
import { KNOWN, TOKEN_ACCOUNT_SIZE, TOKEN_PROGRAM, tokenAccount } from "./token";
import type { Tx } from "./wallet";

const RPC = "https://api.devnet.solana.com";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }).catch(() => null);
    if (response?.ok) {
      const { result, error } = await response.json();
      if (error) throw new Error(error.message);
      return result;
    }
    // The public node limits how often it answers.
    if (attempt === 5) throw new Error("Devnet isn't answering right now. Try again in a minute.");
    await sleep(700 * 2 ** attempt);
  }
}

const confirmed = { commitment: "confirmed" };
type Info = { lamports: number; owner: string; data: [string, string] } | null;
const accountInfo = async (address: string) =>
  (await rpc<{ value: Info }>("getAccountInfo", [address, { ...confirmed, encoding: "base64" }])).value;
const bytesOf = (info: NonNullable<Info>) => Uint8Array.from(atob(info.data[0]), (c) => c.charCodeAt(0));

const rents = new Map<number, Promise<number>>();
export function rentFor(size: number) {
  if (!rents.has(size)) {
    const rent = rpc<number>("getMinimumBalanceForRentExemption", [size]);
    rent.catch(() => rents.delete(size));
    rents.set(size, rent);
  }
  return rents.get(size)!;
}

export type WalletState = {
  /** The account exists on chain, so it can send. */
  active: boolean;
  nonce: Uint8Array | null;
  /** Lamports that can be sent: what is above the account's rent. */
  spendable: number;
  /** What can leave in one transaction: spendable, less the network fee it repays. */
  sendable: number;
  /** Lamports Solana keeps as the account's deposit, from the owner's first SOL. */
  deposit: number;
  /** Not active yet, but holds its deposit, so it can be activated. */
  funded: boolean;
};

export async function walletState(address: string): Promise<WalletState> {
  const [info, rent] = await Promise.all([accountInfo(address), rentFor(ACCOUNT_SIZE)]);
  const active = info?.owner === PROGRAM_ID.toBase58();
  return {
    active,
    nonce: active ? deserializeVectorAccount(bytesOf(info!)).nonce : null,
    spendable: Math.max(0, (info?.lamports ?? 0) - rent),
    sendable: Math.max(0, (info?.lamports ?? 0) - rent - Number(NETWORK_FEE)),
    deposit: rent,
    funded: !active && (info?.lamports ?? 0) >= rent,
  };
}

export type Token = { mint: string; account: string; amount: bigint; decimals: number; symbol: string; name: string; known: boolean };
const label = (mint: string) =>
  KNOWN[mint] ?? { symbol: `${mint.slice(0, 4)}…${mint.slice(-4)}`, name: "Unverified token" };

/** A token's name and decimals, if the address is a token's mint on devnet. Null if it isn't one. */
export async function readMint(mint: string): Promise<{ mint: string; decimals: number; symbol: string; name: string; known: boolean } | null> {
  const { value } = await rpc<{ value: any }>("getAccountInfo", [mint, { ...confirmed, encoding: "jsonParsed" }]);
  if (!value || value.data?.parsed?.type !== "mint" || ![TOKEN_PROGRAM.toBase58(), "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"].includes(value.owner)) return null;
  return { mint, decimals: value.data.parsed.info.decimals, ...label(mint), known: mint in KNOWN };
}

/** The tokens in the wallet's usual token accounts, the ones we name first. */
export async function tokens(address: string): Promise<Token[]> {
  const { value } = await rpc<{ value: any[] }>("getTokenAccountsByOwner", [
    address,
    { programId: TOKEN_PROGRAM.toBase58() },
    { ...confirmed, encoding: "jsonParsed" },
  ]);
  const owner = new PublicKey(address);
  return value
    .map(({ pubkey, account }) => {
      const { mint, tokenAmount } = account.data.parsed.info;
      return { mint, account: pubkey, amount: BigInt(tokenAmount.amount), decimals: tokenAmount.decimals, ...label(mint), known: mint in KNOWN };
    })
    .filter((t) => t.amount > 0n && tokenAccount(owner, new PublicKey(t.mint)).toBase58() === t.account)
    .sort((a, b) => Number(b.known) - Number(a.known) || a.mint.localeCompare(b.mint));
}

/** What making `owner`'s account for this token costs. 0 if it is there. */
export type Holding = { account: string; mint: string; amount: bigint; decimals: number; lamports: number; closable: boolean; symbol: string; known: boolean };
/** Every token account the wallet owns, empty ones too. */
export async function holdings(address: string): Promise<Holding[]> {
  const { value } = await rpc<{ value: any[] }>("getTokenAccountsByOwner", [address, { programId: TOKEN_PROGRAM.toBase58() }, { ...confirmed, encoding: "jsonParsed" }]);
  return value.map(({ pubkey, account }) => {
    const info = account.data.parsed.info, amount = BigInt(info.tokenAmount.amount);
    return {
      account: pubkey, mint: info.mint, amount, decimals: info.tokenAmount.decimals, lamports: account.lamports, symbol: label(info.mint).symbol, known: info.mint in KNOWN,
      // The owner can close it only if it is empty, not frozen, and nobody else holds the right to close it.
      closable: amount === 0n && info.state === "initialized" && (!info.closeAuthority || info.closeAuthority === address),
    };
  });
}

// ── Staking ──────────────────────────────────────────────────────────

export type Validator = { vote: string; stake: number; commission: number };
/** The busiest validators that keep at most 10% of rewards: they are likely to stay up, and to pay. */
export async function validators(): Promise<Validator[]> {
  const { current } = await rpc<{ current: { votePubkey: string; activatedStake: number; commission: number }[] }>("getVoteAccounts", [confirmed]);
  return current.filter((v) => v.commission <= 10).sort((a, b) => b.activatedStake - a.activatedStake).slice(0, 8).map((v) => ({ vote: v.votePubkey, stake: v.activatedStake, commission: v.commission }));
}
export const minimumStake = async () => (await rpc<{ value: number }>("getStakeMinimumDelegation", [confirmed])).value;

export type StakeStatus = "activating" | "active" | "unstaking" | "withdrawable";
export type StakeAccount = { address: string; lamports: number; vote: string | null; status: StakeStatus };
const NEVER = "18446744073709551615";
/** Stake accounts that `owner` may withdraw from. */
export async function stakes(owner: string): Promise<StakeAccount[]> {
  const [list, { epoch }] = await Promise.all([
    rpc<{ pubkey: string; account: any }[]>("getProgramAccounts", ["Stake11111111111111111111111111111111111111", { ...confirmed, encoding: "jsonParsed", filters: [{ dataSize: 200 }, { memcmp: { offset: 44, bytes: owner } }] }]),
    rpc<{ epoch: number }>("getEpochInfo", [confirmed]),
  ]);
  return list.map(({ pubkey, account }) => {
    const d = account.data.parsed.info.stake?.delegation;
    let status: StakeStatus = "withdrawable";
    if (d) {
      const on = Number(d.activationEpoch), off = d.deactivationEpoch === NEVER ? Infinity : Number(d.deactivationEpoch);
      // Unstaked in the epoch it started: it never earned, and is free at once.
      status = off === on || off < epoch ? "withdrawable" : off !== Infinity ? "unstaking" : on >= epoch ? "activating" : "active";
    }
    return { address: pubkey, lamports: account.lamports, vote: d?.voter ?? null, status };
  });
}

// ── NFTs ─────────────────────────────────────────────────────────────

export type Nft = { mint: string; name: string; image: string | null; frozen: boolean };
const METADATA = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
function metadataAddress(mint: string) {
  const seeds = [new TextEncoder().encode("metadata"), METADATA.toBytes(), new PublicKey(mint).toBytes()];
  for (let bump = 255; bump >= 0; bump--) {
    const hash = sha256(concatBytes(...seeds, Uint8Array.of(bump), METADATA.toBytes(), new TextEncoder().encode("ProgramDerivedAddress")));
    if (!PublicKey.isOnCurve(hash)) return new PublicKey(hash).toBase58();
  }
  throw new Error("No metadata address");
}
/** Name and link from a Metaplex metadata account: key, update authority, mint, then three strings. */
function readMetadata(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let at = 65;
  const text = (most: number) => {
    const length = view.getUint32(at, true); if (length > most) throw new Error("Bad metadata");
    const value = new TextDecoder().decode(bytes.subarray(at + 4, at + 4 + length)).replace(/\0+$/, "").trim(); at += 4 + length; return value;
  };
  return { name: text(64), symbol: text(16), uri: text(256) };
}
/** Tokens that are one of a kind, with their names. Images come through our own server. */
export async function nfts(owner: string): Promise<Nft[]> {
  const { value } = await rpc<{ value: any[] }>("getTokenAccountsByOwner", [owner, { programId: TOKEN_PROGRAM.toBase58() }, { ...confirmed, encoding: "jsonParsed" }]);
  const held = value.map(({ account }) => account.data.parsed.info).filter((i) => i.tokenAmount.decimals === 0 && i.tokenAmount.amount === "1");
  return Promise.all(held.map(async (info): Promise<Nft> => {
    const base = { mint: info.mint, name: `${info.mint.slice(0, 4)}…${info.mint.slice(-4)}`, image: null, frozen: info.state === "frozen" };
    try {
      const data = await accountInfo(metadataAddress(info.mint));
      if (!data || data.owner !== METADATA.toBase58()) return base;
      const { name, uri } = readMetadata(bytesOf(data));
      return { ...base, name: name || base.name, image: uri.startsWith("https://") ? `/api/nft?uri=${encodeURIComponent(uri)}` : null };
    } catch {
      return base;
    }
  }));
}

export const tokenAccountCost = async (owner: string, mint: string) =>
  (await accountInfo(tokenAccount(new PublicKey(owner), new PublicKey(mint)).toBase58())) ? 0 : await rentFor(TOKEN_ACCOUNT_SIZE);

export type FoundVault = GuardVault & { address: string; balance: number };
const found = async (address: string, info: NonNullable<Info>): Promise<FoundVault> => ({
  ...readVault(bytesOf(info)),
  address,
  balance: Math.max(0, info.lamports - (await rentFor(VAULT_SIZE))),
});
export async function vaultAt(address: string): Promise<FoundVault | null> {
  const info = await accountInfo(address);
  return info?.owner === GUARD.toBase58() ? found(address, info) : null;
}
/** The vaults `owner` owns now, one it recovered from an older wallet included. */
export async function findVaults(owner: string): Promise<FoundVault[]> {
  const list = await rpc<{ pubkey: string; account: NonNullable<Info> }[]>("getProgramAccounts", [
    GUARD.toBase58(),
    { ...confirmed, encoding: "base64", filters: [{ dataSize: VAULT_SIZE }, { memcmp: { offset: 8, bytes: owner } }] },
  ]);
  return Promise.all(list.map(({ pubkey, account }) => found(pubkey, account)));
}

export const expirySlot = async () => BigInt(await rpc<number>("getSlot", [confirmed])) + BigInt(VALID_SLOTS);

/**
 * The least a transfer to `address` must be: a new account has to cover its
 * rent. Throws for an account that isn't a wallet, where SOL would be stuck.
 */
export async function minimumTo(address: string) {
  const info = await accountInfo(address);
  if (!info) return rentFor(0);
  if (info.owner !== "11111111111111111111111111111111" && info.owner !== PROGRAM_ID.toBase58() && info.owner !== GUARD.toBase58()) {
    throw new Error("That address isn't a wallet. It's a token, program or other account, and SOL sent there could be stuck.");
  }
  return 1;
}

export async function waitFor(signature: string): Promise<"confirmed" | "failed" | "unknown"> {
  for (let i = 0; i < 40; i++) {
    const { value } = await rpc<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>(
      "getSignatureStatuses",
      [[signature]]
    );
    if (value[0]?.err) return "failed";
    if (value[0] && value[0].confirmationStatus !== "processed") return "confirmed";
    await sleep(1500);
  }
  return "unknown";
}

const seen = new Map<string, Tx | null>();

export async function history(address: string, limit = 10): Promise<Tx[]> {
  type Entry = { signature: string; blockTime: number | null; slot: number; err: unknown; confirmationStatus?: string };
  // A token sent to us names our token account, and not always our address.
  const accounts = (await tokens(address).catch(() => [])).slice(0, 4).map((t) => t.account);
  const lists: Entry[][] = [];
  for (const account of [address, ...accounts]) lists.push(await rpc("getSignaturesForAddress", [account, { ...confirmed, limit }]));
  const list = [...new Map(lists.flat().map((entry) => [entry.signature, entry])).values()]
    .sort((a, b) => b.slot - a.slot)
    .slice(0, limit);
  const txs: Tx[] = [];
  for (const { signature, blockTime, err, confirmationStatus } of list) {
    if (err) continue;
    const key = `${address}/${signature}`;
    if (!seen.has(key)) {
      const tx = await rpc<any>("getTransaction", [
        signature,
        { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 },
      ]);
      if (tx) seen.set(key, readTransfer(address, signature, blockTime, tx));
    }
    const read = seen.get(key);
    // Shown as done only once final: a confirmed block can, rarely, still be undone.
    if (read) txs.push({ ...read, status: confirmationStatus === "finalized" ? "confirmed" : "pending" });
  }
  return txs;
}

/** A transfer, read from how balances changed. Null for a transaction that moved nothing of ours. */
function readTransfer(address: string, id: string, time: number | null, tx: any): Tx | null {
  const keys: string[] = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const change = keys.map((_, i) => tx.meta.postBalances[i] - tx.meta.preBalances[i]);
  const mine = change[keys.indexOf(address)];
  // The relayer creates the account and pays its rent: that isn't money received.
  const creation =
    tx.meta.preBalances[keys.indexOf(address)] === 0 &&
    tx.transaction.message.instructions.some((ix: any) => keys[ix.programIdIndex] === PROGRAM_ID.toBase58());
  // A token that came or went, whoever's account it is in.
  const held = (list: any[] = []) => {
    const sums = new Map<string, bigint>();
    for (const b of list) sums.set(`${b.mint}/${b.owner}`, (sums.get(`${b.mint}/${b.owner}`) ?? 0n) + BigInt(b.uiTokenAmount.amount));
    return sums;
  };
  const before = held(tx.meta.preTokenBalances), after = held(tx.meta.postTokenBalances);
  for (const b of [...(tx.meta.postTokenBalances ?? []), ...(tx.meta.preTokenBalances ?? [])]) {
    const delta = (owner: string) => (after.get(`${b.mint}/${owner}`) ?? 0n) - (before.get(`${b.mint}/${owner}`) ?? 0n);
    if (b.owner !== address || delta(address) === 0n) continue;
    const ours = delta(address);
    const owners = [...new Set([...before.keys(), ...after.keys()].filter((k) => k.startsWith(`${b.mint}/`)).map((k) => k.split("/")[1]))];
    const other = owners.find((owner) => owner !== address && delta(owner) !== 0n && delta(owner) > 0n !== ours > 0n);
    return {
      id,
      kind: ours > 0n ? "received" : "sent",
      peer: other ?? b.mint,
      amount: Number(ours > 0n ? ours : -ours) / 10 ** b.uiTokenAmount.decimals,
      token: label(b.mint).symbol,
      mint: b.mint,
      sol: (mine || 0) / 1e9,
      time,
      status: "confirmed",
    };
  }
  if (!mine || creation) return null;
  let peer = -1;
  change.forEach((delta, i) => {
    if (keys[i] !== address && Math.sign(delta) === -Math.sign(mine) && (peer < 0 || Math.abs(delta) > Math.abs(change[peer]))) peer = i;
  });
  return {
    id,
    kind: mine > 0 ? "received" : "sent",
    peer: keys[peer] ?? address,
    amount: Math.abs(mine) / 1e9,
    token: "SOL",
    sol: mine / 1e9,
    time,
    status: "confirmed",
  };
}

/**
 * Who can replace our programs: nobody ("locked"), only the holder of a Falcon
 * key ("falcon"), or an ordinary Ed25519 key ("ordinary"). Read from the chain,
 * not from what this app claims.
 */
export type Control = "locked" | "falcon" | "ordinary";
export async function programControl(): Promise<Control> {
  const { encodeAddress } = await import("./program-data");
  const controls = await Promise.all(
    [PROGRAM_ID, FALCON512, GUARD].map(async (program): Promise<Control> => {
      const info = await accountInfo(program.toBase58());
      const data = info && (await accountInfo(encodeAddress(bytesOf(info).slice(4, 36))));
      if (!data) throw new Error("Program not found");
      // ProgramData: kind (u32), deployed slot (u64), then 1 and the authority, or 0.
      const bytes = bytesOf(data);
      if (bytes[12] === 0) return "locked";
      const authority = await accountInfo(encodeAddress(bytes.slice(13, 45)));
      if (authority?.owner !== PROGRAM_ID.toBase58()) return "ordinary";
      return deserializeVectorAccount(bytesOf(authority)).verifier.equals(FALCON512) ? "falcon" : "ordinary";
    })
  );
  return (["ordinary", "falcon", "locked"] as const).find((control) => controls.includes(control))!;
}
