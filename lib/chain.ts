/** What the browser reads from devnet. It only reads: the relayer sends. */
import { NETWORK_FEE, ACCOUNT_SIZE, FALCON512, PROGRAM_ID, VALID_SLOTS } from "./account";
import { deserializeVectorAccount } from "./vector/index";
import { PublicKey } from "@solana/web3.js";
import { recall, remember } from "./cache";
import { EVERYTHING, NO_VOTE, SQUADS, changeAt, doesAsRead, ofItself, readChange, readCouncil, readVotes, voters, votesAt, type Change, type Council, type Votes } from "./council";
import type { Condition } from "./expect";
import { GUARD, POCKET_SIZE, guard, readPocket, readVault, type GuardVault, type Pocket } from "./guard";
import { NETWORK } from "./network";
import { derive } from "./pda";
import { LIVE_HEADER, LOADER, PROGRAM_NAMES, UPLOAD_HEADER, codeIs, controllerOf, fingerprint, holdsCode, programData, recognise, type ProgramName } from "./programs";
import { RPC_URL } from "./rpc";
import { KNOWN, TOKEN_ACCOUNT_SIZE, TOKEN_PROGRAM, tokenAccount } from "./token";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (navigator.onLine === false) throw new Error("You're offline.");
    const response = await fetch(RPC_URL, {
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
    if (attempt === 5) throw new Error("Solana isn't answering right now. Try again in a minute.");
    await sleep(700 * 2 ** attempt);
  }
}

const confirmed = { commitment: "confirmed" };
type Info = { lamports: number; owner: string; data: [string, string] } | null;
const accountInfo = async (address: string) =>
  (await rpc<{ value: Info }>("getAccountInfo", [address, { ...confirmed, encoding: "base64" }])).value;
const bytesOf = (info: NonNullable<Info>) => Uint8Array.from(atob(info.data[0]), (c) => c.charCodeAt(0));

/** The most that Solana has ever asked as the deposit for an account, per byte, of which it counts 128 more than there are. It only ever went down. */
const MOST_RENT = 6960;
/** What Talon pays as a deposit goes where its owner has signed for, and a node says how much that is. None may ask for more than Solana ever did. */
export const fairRent = (size: number, rent: number) => {
  if (!Number.isSafeInteger(rent) || rent < 0 || rent > (128 + size) * MOST_RENT) throw new Error("Solana's answer doesn't make sense, so nothing was sent. Try again later.");
  return rent;
};
const rents = new Map<number, Promise<number>>();
export function rentFor(size: number) {
  if (!rents.has(size)) {
    const rent = rpc<number>("getMinimumBalanceForRentExemption", [size]).then((n) => fairRent(size, n));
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
export const label = (mint: string) => {
  const { symbol, name } = KNOWN[mint] ?? { symbol: `${mint.slice(0, 4)}…${mint.slice(-4)}`, name: "Unverified token" };
  return { symbol, name };
};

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

type StakeStatus = "activating" | "active" | "unstaking" | "withdrawable";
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
const metadataAddress = (mint: string) => derive(METADATA, new TextEncoder().encode("metadata"), METADATA.toBytes(), new PublicKey(mint).toBytes()).toBase58();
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

/** What making `owner`'s account for this token costs. 0 if it is there. */
export const tokenAccountCost = async (owner: string, mint: string) =>
  (await accountInfo(tokenAccount(new PublicKey(owner), new PublicKey(mint)).toBase58())) ? 0 : await rentFor(TOKEN_ACCOUNT_SIZE);

/** A token in a vault, with its own rules. No pocket yet: all of it waits. */
export type VaultToken = Token & { pocket: Pocket | null };
export type FoundVault = GuardVault & {
  address: string;
  balance: number;
  /** Whether tokens can go in, and out again. */
  takesTokens: boolean;
  tokens: VaultToken[];
};
type Owned = { pubkey: string; account: NonNullable<Info> }[];
const guardAccounts = (filters: object[]) => rpc<Owned>("getProgramAccounts", [GUARD.toBase58(), { ...confirmed, encoding: "base64", filters }]);

async function found(address: string, info: NonNullable<Info>): Promise<FoundVault> {
  const bytes = bytesOf(info), vault = readVault(bytes);
  const [rent, held, accounts] = await Promise.all([rentFor(bytes.length), tokens(address), guardAccounts([{ dataSize: POCKET_SIZE }, { memcmp: { offset: 8, bytes: address } }])]);
  const pockets = accounts.map(({ account }) => readPocket(bytesOf(account), vault.epoch));
  // Something can still wait for a token that has all gone since.
  const gone = pockets.filter((p) => p.waiting && !held.some((t) => t.mint === p.mint));
  const rest = await Promise.all(gone.map(async ({ mint }) => ({ account: "", amount: 0n, decimals: 0, ...label(mint), known: mint in KNOWN, ...(await readMint(mint)), mint })));
  // The vault's address comes from its first owner's, which it must show to send a token.
  const maker = vault.maker ?? pockets[0]?.maker ?? (guard(GUARD).address(new PublicKey(vault.owner)).toBase58() === address ? vault.owner : null);
  return {
    ...vault,
    maker,
    address,
    balance: Math.max(0, info.lamports - rent),
    takesTokens: !!maker,
    tokens: [...held, ...rest].map((t) => ({ ...t, pocket: pockets.find((p) => p.mint === t.mint) ?? null })),
  };
}
export async function vaultAt(address: string): Promise<FoundVault | null> {
  const info = await accountInfo(address);
  return info?.owner === GUARD.toBase58() ? found(address, info) : null;
}
/** The vaults `owner` owns now, one it recovered from an older wallet included. */
export async function findVaults(owner: string): Promise<FoundVault[]> {
  // A vault starts with a 1, "2" in base58, and has its owner after 8 bytes.
  const list = await guardAccounts([{ memcmp: { offset: 0, bytes: "2" } }, { memcmp: { offset: 8, bytes: owner } }]);
  return Promise.all(list.map(({ pubkey, account }) => found(pubkey, account)));
}

/**
 * Asks Solana's own faucet for 1 test SOL. False if it says no, which it often
 * does: it is free and shared by everyone, so it isn't worth asking twice.
 */
export async function askFaucet(address: string): Promise<boolean> {
  try {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [address, 1_000_000_000, confirmed] }),
    });
    const { result } = await response.json();
    return typeof result === "string" && (await waitFor(result)) === "confirmed";
  } catch {
    return false;
  }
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

/**
 * Who can replace our programs: nobody ("locked"), some wallets together, each
 * with a Falcon key, after a wait ("shared"), only the holder of a Falcon key
 * ("falcon"), or an ordinary Ed25519 key ("ordinary"). Read from the chain, not
 * from what this app claims.
 */
export type Control = "locked" | "shared" | "falcon" | "ordinary";
export async function programControl(): Promise<Control> {
  const controllers = [...new Set(Object.values(await controllersOfPrograms()))];
  const controls = await Promise.all(controllers.map(async (address): Promise<Control> => {
    if (!address) return "locked";
    const council = NETWORK.council && (await ifThere(councilAt(NETWORK.council)));
    if (council && council.seat === address) return council.needs > 1 && council.waits > 0 && (await areFalcon(voters(council))) ? "shared" : "ordinary";
    return (await areFalcon([address])) ? "falcon" : "ordinary";
  }));
  return (["ordinary", "falcon", "shared", "locked"] as const).find((control) => controls.includes(control))!;
}
/** Whether all of these are wallets with a Falcon key. */
async function areFalcon(addresses: string[]) {
  const { value } = await rpc<{ value: Info[] }>("getMultipleAccounts", [addresses, { ...confirmed, encoding: "base64" }]);
  return value.every((info) => info?.owner === PROGRAM_ID.toBase58() && deserializeVectorAccount(bytesOf(info)).verifier.equals(FALCON512));
}
/** Which address may change each of Talon's programs. Null if nobody can. */
export async function controllersOfPrograms(): Promise<Record<ProgramName, string | null>> {
  const addresses = PROGRAM_NAMES.map((name) => programData(name).toBase58());
  const { value } = await rpc<{ value: Info[] }>("getMultipleAccounts", [addresses, { ...confirmed, encoding: "base64", dataSlice: { offset: 0, length: LIVE_HEADER } }]);
  if (value.length !== addresses.length || value.some((info) => info?.owner !== LOADER.toBase58())) throw new Error("Program not found");
  return Object.fromEntries(PROGRAM_NAMES.map((name, i) => [name, controllerOf(bytesOf(value[i]!))])) as Record<ProgramName, string | null>;
}
/** The programs that are live as this version of Talon expects them. */
export async function livePrograms(): Promise<ProgramName[]> {
  const live = await Promise.all(PROGRAM_NAMES.map(async (name) => {
    const info = await accountInfo(programData(name).toBase58());
    return !!info && recognise(bytesOf(info).subarray(LIVE_HEADER)) === name;
  }));
  return PROGRAM_NAMES.filter((_, i) => live[i]);
}
/** An upload waiting for a wallet to put it live. `program` is null if it isn't one that Talon expects. `given` is that it holds the code that was read from it. */
export type Upload = { address: string; program: ProgramName | null; size: number; given: Condition[] };
export async function uploadsFor(controller: string): Promise<Upload[]> {
  // An upload names who may use it after five bytes. Anyone can name anyone, so there may be some that aren't Talon's.
  const list = await rpc<Owned>("getProgramAccounts", [LOADER.toBase58(), { ...confirmed, encoding: "base64", dataSlice: { offset: 0, length: 0 }, filters: [{ memcmp: { offset: 5, bytes: controller } }] }]);
  const uploads = await Promise.all(list.slice(0, 10).map(async ({ pubkey }): Promise<Upload | null> => {
    const info = await accountInfo(pubkey), bytes = info && bytesOf(info);
    if (!bytes || info.owner !== LOADER.toBase58() || bytes[0] !== 1 || controllerOf(bytes) !== controller) return null;
    const code = bytes.subarray(UPLOAD_HEADER);
    return { address: pubkey, program: recognise(code), size: code.length, given: codeIs(pubkey, code) };
  }));
  return uploads.filter((u) => u !== null);
}

// ── The council ──────────────────────────────────────────────────────

/** Something that a council was asked, and that could still happen. `change` is null if it is anything but what Talon itself would ask, or expects. */
export type Proposal = Votes & {
  change: Change | null;
  /** When it could be carried out, in seconds, once it is approved. */
  from: number;
  /** What a vote on it is signed with: that it does what was read here, and that the same people decide. */
  given: Condition[];
};
/** It was named, and isn't there, or not yet. Any other trouble only means that nobody knows right now. */
class NoCouncil extends Error {}
export const ifThere = <T>(asked: Promise<T>) => asked.catch((e): null => { if (e instanceof NoCouncil) return null; throw e; });
/** A council: who decides, and how long that waits. */
async function councilAt(address: string): Promise<Council> {
  const info = await accountInfo(address);
  if (info?.owner !== SQUADS.toBase58()) throw new NoCouncil("No such council");
  return readCouncil(address, bytesOf(info));
}
/** The same, and everything that it was asked and that can still happen, newest first. All of it: nothing may hide behind what came later. */
export async function councilNow(address: string): Promise<{ council: Council; proposals: Proposal[] }> {
  const council = await councilAt(address), key = new PublicKey(address), proposals: Proposal[] = [], looked = new Map<string, boolean>();
  const numbers = Array.from({ length: council.proposals }, (_, i) => council.proposals - i);
  for (let at = 0; at < numbers.length; at += 50) {
    const some = numbers.slice(at, at + 50), { value } = await rpc<{ value: Info[] }>("getMultipleAccounts", [some.flatMap((n) => [votesAt(key, n).toBase58(), changeAt(key, n).toBase58()]), { ...confirmed, encoding: "base64" }]);
    for (const [i, index] of some.entries()) {
      const [voted, asked] = [value[2 * i], value[2 * i + 1]];
      if (voted?.owner !== SQUADS.toBase58()) continue;
      const votes = readVotes(address, bytesOf(voted)), bytes = asked && bytesOf(asked), before = index <= council.settled;
      // What was approved before who decides has changed can still be carried out, unless it was a change of that too. Nothing else from then can.
      if (votes.state === "approved" ? before && bytes && ofItself(bytes) : before || !["draft", "open"].includes(votes.state)) continue;
      const change = bytes && readChange(address, index, bytes), what = JSON.stringify(change);
      if (change && !looked.has(what)) looked.set(what, await asExpected(change, council));
      proposals.push({ ...votes, index, change: looked.get(what) ? change : null, from: votes.at + council.waits, given: [...council.given, ...(bytes ? doesAsRead(address, index, bytes) : [])] });
    }
  }
  return { council, proposals };
}
/** Whether Talon expects a change, now that it knows who and what it is about. */
async function asExpected(change: Change, { seat, members }: Council): Promise<boolean> {
  if (change.kind === "replace") {
    // As many have a vote after it as before: nobody gets one in the place of GitHub's key. And no ordinary key gets one.
    const may = (address: string) => members.find((m) => m.address === address)?.may;
    return may(change.old) === (change.votes ? EVERYTHING : NO_VOTE) && may(change.next) === undefined && (!change.votes || (await areFalcon([change.next])));
  }
  if (change.kind !== "update") return true;
  // The upload has the very code that the proposal says it must have, and nobody else may still change it. That stays so, and once is enough.
  const key = `code/${change.upload}`, known = `${change.hash} ${change.size} ${fingerprint(change.program)}`;
  if (recall(key)?.value === known) return true;
  const info = await accountInfo(change.upload), bytes = info && bytesOf(info);
  if (!bytes || info.owner !== LOADER.toBase58() || bytes[0] !== 1 || controllerOf(bytes) !== seat) return false;
  const code = bytes.subarray(UPLOAD_HEADER);
  if (recognise(code) !== change.program || JSON.stringify(codeIs(change.upload, code)) !== JSON.stringify(holdsCode(change.upload, change.size, change.hash))) return false;
  remember(key, known);
  return true;
}
