/** Native staking, for an owner that is a Falcon account. Instructions built by hand. */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";

export const STAKE_PROGRAM = new PublicKey("Stake11111111111111111111111111111111111111");
const STAKE_CONFIG = new PublicKey("StakeConfig11111111111111111111111111111111");
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
const HISTORY = new PublicKey("SysvarStakeHistory1111111111111111111111111");
const RENT = new PublicKey("SysvarRent111111111111111111111111111111111");
export const STAKE_SIZE = 200;

const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const u64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const meta = (keys: [PublicKey, boolean, boolean][]) => keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }));

/** A stake account's address: from `base` and a short seed, as CreateAccountWithSeed makes it. */
export const stakeAddress = (base: PublicKey, seed: string) =>
  new PublicKey(sha256(concatBytes(base.toBytes(), new TextEncoder().encode(seed), STAKE_PROGRAM.toBytes())));

export function createWithSeed(from: PublicKey, seed: string, lamports: bigint) {
  const text = new TextEncoder().encode(seed);
  return new TransactionInstruction({
    programId: SystemProgram.programId,
    keys: meta([[from, true, true], [stakeAddress(from, seed), false, true], [from, true, false]]),
    data: concatBytes(u32(3), from.toBytes(), u64(BigInt(text.length)), text, u64(lamports), u64(BigInt(STAKE_SIZE)), STAKE_PROGRAM.toBytes()),
  });
}
export const initialize = (stake: PublicKey, authority: PublicKey) =>
  new TransactionInstruction({
    programId: STAKE_PROGRAM,
    keys: meta([[stake, false, true], [RENT, false, false]]),
    data: concatBytes(u32(0), authority.toBytes(), authority.toBytes(), new Uint8Array(48)),
  });
export const delegate = (stake: PublicKey, vote: PublicKey, staker: PublicKey) =>
  new TransactionInstruction({
    programId: STAKE_PROGRAM,
    keys: meta([[stake, false, true], [vote, false, false], [CLOCK, false, false], [HISTORY, false, false], [STAKE_CONFIG, false, false], [staker, true, false]]),
    data: u32(2),
  });
export const deactivate = (stake: PublicKey, staker: PublicKey) =>
  new TransactionInstruction({ programId: STAKE_PROGRAM, keys: meta([[stake, false, true], [CLOCK, false, false], [staker, true, false]]), data: u32(5) });
export const withdrawStake = (stake: PublicKey, to: PublicKey, withdrawer: PublicKey, lamports: bigint) =>
  new TransactionInstruction({
    programId: STAKE_PROGRAM,
    keys: meta([[stake, false, true], [to, false, true], [CLOCK, false, false], [HISTORY, false, false], [withdrawer, true, false]]),
    data: concatBytes(u32(4), u64(lamports)),
  });
