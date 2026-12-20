/**
 * The vault program (programs/guard): a daily limit, a waiting period for
 * anything larger, and a recovery key. Builds its instructions and reads its
 * accounts. `rules.rs` is what counts; this only speaks to it.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";

/** Our devnet deployment of programs/guard. */
export const GUARD = new PublicKey("G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR");
export const VAULT_SIZE = 184;
export const DAY = 86_400;
export const MIN_DELAY = 60;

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
};

export function readVault(data: Uint8Array): GuardVault {
  if (data.length !== VAULT_SIZE || data[0] !== 1) throw new Error("Not a vault");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u64 = (at: number) => view.getBigUint64(at, true);
  const i64 = (at: number) => Number(view.getBigInt64(at, true));
  const key = (at: number) => new PublicKey(data.slice(at, at + 32)).toBase58();
  const kind = data[112], rest = { id: u64(176), ready: i64(120) };
  return {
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

/** What can still be spent at once, at `now` (seconds). */
export const leftToday = (vault: GuardVault, now: number) =>
  now - vault.window >= DAY ? vault.limit : vault.limit > vault.spent ? vault.limit - vault.spent : 0n;

const u64 = (value: bigint) => {
  const bytes = new Uint8Array(8);
  if (value !== BigInt.asUintN(64, value)) throw new Error("Out of range");
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
};

export function guard(program: PublicKey) {
  const build = (tag: number, keys: [PublicKey, boolean, boolean][], ...data: Uint8Array[]) =>
    new TransactionInstruction({
      programId: program,
      keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })),
      data: concatBytes(Uint8Array.of(tag), ...data),
    });
  return {
    /** The vault that `owner` creates. It keeps this address when the owner changes. */
    address(owner: PublicKey): PublicKey {
      for (let bump = 255; bump >= 0; bump--) {
        const hash = sha256(
          concatBytes(
            new TextEncoder().encode("vault"),
            owner.toBytes(),
            Uint8Array.of(bump),
            program.toBytes(),
            new TextEncoder().encode("ProgramDerivedAddress")
          )
        );
        if (!PublicKey.isOnCurve(hash)) return new PublicKey(hash);
      }
      throw new Error("No vault address");
    },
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
  };
}
