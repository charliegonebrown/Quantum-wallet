/**
 * The vault program (programs/guard): a daily limit, a waiting period for
 * anything larger, and a recovery key. SOL is in the vault itself. Each token
 * in it has a pocket: a daily limit and a waiting slot of its own. Builds the
 * program's instructions and reads its accounts. `rules.rs` is what counts;
 * this only speaks to it.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { concatBytes } from "@noble/hashes/utils";
import { holds, type Condition } from "./expect";
import { NETWORK } from "./network";
import { derive } from "./pda";
import { TOKEN_PROGRAM, tokenAccount } from "./token";

export const GUARD = new PublicKey(NETWORK.programs.guard);
export const VAULT_SIZE = 216;
/** The first vaults don't say who their first owner was. */
const FIRST_VAULT_SIZE = 184;
export const POCKET_SIZE = 192;
const DAY = 86_400;

export const GUARD_ERRORS = [
  "That isn't a vault.",
  "This key can't do that.",
  "The vault is frozen.",
  "That's more than is left of today's limit.",
  "Something is waiting already. Finish or cancel it first.",
  "Nothing is waiting, or it has changed.",
  "It hasn't waited long enough.",
  "The receiver isn't the one you asked for.",
  "That value isn't allowed.",
  "That's more than the vault holds.",
  "The vault isn't set up for that token.",
];

export type Waiting =
  | { kind: "transfer"; amount: bigint; to: string }
  | { kind: "settings"; limit: bigint; delay: number; recovery: string };
export type GuardVault = {
  owner: string;
  recovery: string;
  limit: bigint;
  delay: number;
  window: number;
  spent: bigint;
  frozen: boolean;
  waiting: (Waiting & { id: bigint; ready: number }) | null;
  /** Goes up at each freeze and takeover: what waited in a pocket before is void. */
  epoch: number;
  /** The first owner, whose address the vault's comes from. Null if the vault doesn't say. */
  maker: string | null;
};

const reader = (data: Uint8Array) => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    u64: (at: number) => view.getBigUint64(at, true),
    i64: (at: number) => Number(view.getBigInt64(at, true)),
    epoch: view.getUint32(4, true),
    key: (at: number) => new PublicKey(data.slice(at, at + 32)).toBase58(),
  };
};

export function readVault(data: Uint8Array): GuardVault {
  if ((data.length !== VAULT_SIZE && data.length !== FIRST_VAULT_SIZE) || data[0] !== 1) throw new Error("Not a vault");
  const { u64, i64, key, epoch } = reader(data);
  const kind = data[112], rest = { id: u64(176), ready: i64(120) };
  return {
    epoch,
    maker: data.length === VAULT_SIZE ? key(FIRST_VAULT_SIZE) : null,
    owner: key(8),
    recovery: key(40),
    limit: u64(72),
    delay: i64(80),
    window: i64(88),
    spent: u64(96),
    frozen: data[104] !== 0,
    waiting:
      kind === 1
        ? { kind: "transfer", amount: u64(128), to: key(144), ...rest }
        : kind === 2
          ? { kind: "settings", limit: u64(128), delay: i64(136), recovery: key(144), ...rest }
          : null,
  };
}

export type PocketWaiting = { kind: "transfer"; amount: bigint; to: string } | { kind: "limit"; limit: bigint };
/** One token's own limit and waiting slot, in its smallest units. */
export type Pocket = {
  mint: string;
  /** The vault's first owner. */
  maker: string;
  limit: bigint;
  window: number;
  spent: bigint;
  waiting: (PocketWaiting & { id: bigint; ready: number }) | null;
};

/** A pocket of a vault whose epoch is `now`: what waited from before that is void. */
export function readPocket(data: Uint8Array, now: number): Pocket {
  if (data.length !== POCKET_SIZE || data[0] !== 2) throw new Error("Not a pocket");
  const { u64, i64, key, epoch } = reader(data);
  const kind = epoch === now ? data[128] : 0, rest = { id: u64(184), ready: i64(136) };
  return {
    mint: key(40),
    maker: key(72),
    limit: u64(104),
    window: i64(112),
    spent: u64(120),
    waiting: kind === 1 ? { kind: "transfer", amount: u64(144), to: key(152), ...rest } : kind === 2 ? { kind: "limit", limit: u64(144), ...rest } : null,
  };
}

/** That an address is a vault, and `owner`'s. For Solana to check before anything goes there (lib/expect.ts). */
export const isVaultOf = (vault: string, owner: string): Condition[] => [
  { account: vault, owner: GUARD.toBase58() }, holds(vault, 0, Uint8Array.of(1)), holds(vault, 8, new PublicKey(owner).toBytes()),
];
/** That a vault's rules are the ones its owner was shown. Whoever asks for other rules says all of them again, the recovery key too. */
export const rulesAre = (vault: string, { recovery, limit, delay }: Pick<GuardVault, "recovery" | "limit" | "delay">): Condition[] =>
  [holds(vault, 40, new PublicKey(recovery).toBytes(), u64(limit), u64(BigInt(delay)))];

/** What can still be spent at once, at `now` (seconds). */
export const leftToday = ({ limit, window, spent }: { limit: bigint; window: number; spent: bigint }, now: number) =>
  now - window >= DAY ? limit : limit > spent ? limit - spent : 0n;

const text = new TextEncoder();
const u64 = (value: bigint) => {
  const bytes = new Uint8Array(8);
  if (value !== BigInt.asUintN(64, value)) throw new Error("Out of range");
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
};

/** What a transfer out of the vault needs: the mint, from, to, and the Token program. */
const transfer = (vault: PublicKey, mint: PublicKey, to: PublicKey): [PublicKey, boolean, boolean][] => [
  [mint, false, false], [tokenAccount(vault, mint), false, true], [tokenAccount(to, mint), false, true], [TOKEN_PROGRAM, false, false],
];

export function guard(program: PublicKey) {
  const build = (tag: number, keys: [PublicKey, boolean, boolean][], ...data: Uint8Array[]) =>
    new TransactionInstruction({
      programId: program,
      keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })),
      data: concatBytes(Uint8Array.of(tag), ...data),
    });
  return {
    /** The vault that `owner` creates. It keeps this address when the owner changes. */
    address: (owner: PublicKey) => derive(program, text.encode("vault"), owner.toBytes()),
    /** Where a vault keeps its rules for one token. */
    pocket: (vault: PublicKey, mint: PublicKey) => derive(program, text.encode("token"), vault.toBytes(), mint.toBytes()),
    create(payer: PublicKey, owner: PublicKey, recovery: PublicKey, limit: bigint, delay: number) {
      return build(
        0,
        [[payer, true, true], [owner, true, false], [this.address(owner), false, true], [SystemProgram.programId, false, false]],
        recovery.toBytes(), u64(limit), u64(BigInt(delay))
      );
    },
    spend: (owner: PublicKey, vault: PublicKey, to: PublicKey, amount: bigint) =>
      build(1, [[owner, true, false], [vault, false, true], [to, false, true]], u64(amount)),
    requestTransfer: (owner: PublicKey, vault: PublicKey, to: PublicKey, amount: bigint) =>
      build(2, [[owner, true, false], [vault, false, true]], u64(amount), to.toBytes()),
    requestSettings: (owner: PublicKey, vault: PublicKey, limit: bigint, delay: number, recovery: PublicKey) =>
      build(3, [[owner, true, false], [vault, false, true]], u64(limit), u64(BigInt(delay)), recovery.toBytes()),
    execute: (vault: PublicKey, to: PublicKey, id: bigint) =>
      build(4, [[vault, false, true], [to, false, true]], u64(id)),
    cancel: (signer: PublicKey, vault: PublicKey, id: bigint) =>
      build(5, [[signer, true, false], [vault, false, true]], u64(id)),
    freeze: (recovery: PublicKey, vault: PublicKey, frozen: boolean) =>
      build(6, [[recovery, true, false], [vault, false, true]], Uint8Array.of(frozen ? 1 : 0)),
    recover: (recovery: PublicKey, owner: PublicKey, vault: PublicKey) =>
      build(7, [[recovery, true, false], [owner, true, false], [vault, false, true]]),

    /** A token's pocket, if it has none yet. `maker` is the vault's first owner. */
    openPocket(payer: PublicKey, vault: PublicKey, mint: PublicKey, maker: PublicKey) {
      return build(8, [[payer, true, true], [vault, false, false], [mint, false, false], [this.pocket(vault, mint), false, true], [SystemProgram.programId, false, false]], maker.toBytes());
    },
    /** `to` is a wallet: the tokens go to its usual account for them. */
    spendToken(owner: PublicKey, vault: PublicKey, mint: PublicKey, to: PublicKey, amount: bigint) {
      return build(9, [[owner, true, false], [vault, false, false], [this.pocket(vault, mint), false, true], ...transfer(vault, mint, to)], u64(amount));
    },
    requestToken(owner: PublicKey, vault: PublicKey, mint: PublicKey, to: PublicKey, amount: bigint) {
      return build(10, [[owner, true, false], [vault, false, false], [this.pocket(vault, mint), false, true], [mint, false, false]], u64(amount), to.toBytes());
    },
    limitToken(owner: PublicKey, vault: PublicKey, mint: PublicKey, limit: bigint) {
      return build(11, [[owner, true, false], [vault, false, false], [this.pocket(vault, mint), false, true], [mint, false, false]], u64(limit));
    },
    /** What waited: a transfer `to` a wallet, or without one a new limit. */
    executeToken(vault: PublicKey, mint: PublicKey, id: bigint, to?: PublicKey) {
      return build(12, [[vault, false, false], [this.pocket(vault, mint), false, true], ...(to ? transfer(vault, mint, to) : [])], u64(id));
    },
    cancelToken(signer: PublicKey, vault: PublicKey, mint: PublicKey, id: bigint) {
      return build(13, [[signer, true, false], [vault, false, false], [this.pocket(vault, mint), false, true]], u64(id));
    },
    /** Closes what a token that is all gone leaves behind: its rent goes back to the owner. Does nothing otherwise. */
    tidyToken(vault: PublicKey, mint: PublicKey, owner: PublicKey) {
      return build(14, [[vault, false, false], [this.pocket(vault, mint), false, true], [tokenAccount(vault, mint), false, true], [owner, false, true], [TOKEN_PROGRAM, false, false]]);
    },
  };
}
