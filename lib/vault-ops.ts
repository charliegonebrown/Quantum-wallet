/**
 * What a wallet can ask for besides a payment, as plain values: of its vault,
 * its stake, its token accounts, and Talon's own programs if it controls them.
 * The browser and the relayer both turn them into instructions here, so the
 * relayer never runs instructions that someone else wrote.
 */
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { falconAccount, isAddress, prepareSigned } from "./account";
import { carryOut, changeAt, vote, type Change, type Vote } from "./council";
import { fromBase64, toBase64 } from "./encoding";
import type { Condition } from "./expect";
import { GUARD, guard } from "./guard";
import { PROGRAM_NAMES, approveUpdate, declineUpdate, moveControl, type ProgramName } from "./programs";
import { createWithSeed, deactivate, delegate, initialize, stakeAddress, withdrawStake } from "./stake";
import { closeTokenAccount, createTokenAccount } from "./token";
import { createWithdrawInstruction } from "./vector/index";

export const program = guard(GUARD);

export type VaultOp =
  /** `rent` and `deposit` are what the vault and the recovery key's account cost, from the owner's SOL. */
  | { type: "create"; recovery: string; limit: string; delay: number; rent: string; deposit: string }
  | { type: "spend"; vault: string; to: string; amount: string }
  | { type: "requestTransfer"; vault: string; to: string; amount: string }
  | { type: "requestSettings"; vault: string; limit: string; delay: number; recovery: string }
  | { type: "cancel"; vault: string; id: string }
  | { type: "freeze"; vault: string; frozen: boolean }
  /** The same for a token in the vault. `rent` opens the receiver's account for it, if they have none. */
  | { type: "spendToken"; vault: string; mint: string; to: string; amount: string; rent: string }
  | { type: "requestToken"; vault: string; mint: string; to: string; amount: string; rent: string; open: Open }
  | { type: "limitToken"; vault: string; mint: string; limit: string; open: Open }
  | { type: "cancelToken"; vault: string; mint: string; id: string }
  /** Empty token accounts of the wallet, closed: their rent comes back to it. */
  | { type: "closeAccounts"; accounts: string[] }
  /** Stake `lamports` with a validator. `rent` is the stake account's, on top. */
  | { type: "stake"; seed: string; vote: string; lamports: string; rent: string }
  | { type: "unstake"; stake: string }
  | { type: "withdrawStake"; stake: string; lamports: string }
  /** Signed by the recovery key, then by the new owner. So is thawing a vault, above, by the wallet that has it. */
  | { type: "recover"; vault: string }
  /** Talon's own programs, for the wallet that controls them (lib/programs.ts). `moveControl` is signed by the next one too. */
  | { type: "approveUpdate"; program: ProgramName; upload: string }
  | { type: "declineUpdate"; upload: string }
  | { type: "moveControl"; programs: ProgramName[] }
  /** The same, for wallets that decide about them together (lib/council.ts). */
  | { type: "vote"; council: string; index: number; vote: Vote }
  | { type: "carryOut"; council: string; index: number; change: Change };
/** The token's pocket, opened first if the vault has none for it: the vault's first owner, and the pocket's rent. */
export type Open = { maker: string; rent: string } | null;

/** `value` as an operation, with nothing else in it. Throws if it isn't one. */
export function readOp(raw: unknown): VaultOp {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("Bad operation");
  const value = raw as Record<string, unknown>;
  const address = (v: unknown) => { if (typeof v !== "string" || !isAddress(v)) throw new Error("Bad operation"); return v; };
  const amount = (v: unknown) => { if (typeof v !== "string" || !/^\d{1,19}$/.test(v)) throw new Error("Bad operation"); return v; };
  const whole = (v: unknown) => { if (!Number.isSafeInteger(v) || (v as number) < 0) throw new Error("Bad operation"); return v as number; };
  const open = (v: unknown): Open => {
    if (v === null) return null;
    if (typeof v !== "object" || Array.isArray(v)) throw new Error("Bad operation");
    const { maker, rent } = v as Record<string, unknown>;
    return { maker: address(maker), rent: amount(rent) };
  };
  const token = () => ({ vault: address(value.vault), mint: address(value.mint) });
  const programName = (v: unknown): ProgramName => {
    const name = PROGRAM_NAMES.find((n) => n === v);
    if (!name) throw new Error("Bad operation");
    return name;
  };
  const names = (v: unknown) => { if (!Array.isArray(v) || v.length < 1 || new Set(v).size !== v.length) throw new Error("Bad operation"); return v.map(programName); };
  const change = (v: unknown): Change => {
    const { kind, ...c } = (v ?? {}) as Record<string, unknown>;
    switch (kind) {
      case "update": return { kind, program: programName(c.program), upload: address(c.upload), size: whole(c.size), hash: toBase64(fromBase64(c.hash, 32)) };
      case "discard": return { kind, upload: address(c.upload) };
      case "take": return { kind, programs: names(c.programs), from: address(c.from) };
      case "replace": return { kind, old: address(c.old), next: address(c.next), votes: c.votes === true };
    }
    throw new Error("Bad operation");
  };
  const proposal = () => ({ council: address(value.council), index: whole(value.index) });
  switch (value?.type) {
    case "create":
      return { type: "create", recovery: address(value.recovery), limit: amount(value.limit), delay: whole(value.delay), rent: amount(value.rent), deposit: amount(value.deposit) };
    case "spend":
    case "requestTransfer":
      return { type: value.type, vault: address(value.vault), to: address(value.to), amount: amount(value.amount) };
    case "requestSettings":
      return { type: "requestSettings", vault: address(value.vault), limit: amount(value.limit), delay: whole(value.delay), recovery: address(value.recovery) };
    case "cancel":
      return { type: "cancel", vault: address(value.vault), id: amount(value.id) };
    case "freeze":
      if (typeof value.frozen !== "boolean") break;
      return { type: "freeze", vault: address(value.vault), frozen: value.frozen };
    case "spendToken":
      return { type: "spendToken", ...token(), to: address(value.to), amount: amount(value.amount), rent: amount(value.rent) };
    case "requestToken":
      return { type: "requestToken", ...token(), to: address(value.to), amount: amount(value.amount), rent: amount(value.rent), open: open(value.open) };
    case "limitToken":
      return { type: "limitToken", ...token(), limit: amount(value.limit), open: open(value.open) };
    case "cancelToken":
      return { type: "cancelToken", ...token(), id: amount(value.id) };
    case "recover":
      return { type: "recover", vault: address(value.vault) };
    case "approveUpdate":
      return { type: "approveUpdate", program: programName(value.program), upload: address(value.upload) };
    case "declineUpdate":
      return { type: "declineUpdate", upload: address(value.upload) };
    case "moveControl":
      return { type: "moveControl", programs: names(value.programs) };
    case "vote":
      if (value.vote !== "approve" && value.vote !== "decline" && value.vote !== "stop") break;
      return { type: "vote", ...proposal(), vote: value.vote };
    case "carryOut":
      return { type: "carryOut", ...proposal(), change: change(value.change) };
    case "stake":
      if (typeof value.seed !== "string" || !/^[a-z0-9-]{1,32}$/.test(value.seed)) break;
      return { type: "stake", seed: value.seed, vote: address(value.vote), lamports: amount(value.lamports), rent: amount(value.rent) };
    case "unstake":
      return { type: "unstake", stake: address(value.stake) };
    case "withdrawStake":
      return { type: "withdrawStake", stake: address(value.stake), lamports: amount(value.lamports) };
    case "closeAccounts":
      if (!Array.isArray(value.accounts) || value.accounts.length < 1 || value.accounts.length > 8) break;
      if (new Set(value.accounts).size !== value.accounts.length) break;
      return { type: "closeAccounts", accounts: value.accounts.map(address) };
  }
  throw new Error("Bad operation");
}

type Signer = { publicKey: Uint8Array; nonce: Uint8Array };
/**
 * The relayer pays for these: steps in an emergency, which the recovery key signs alone, and it holds no SOL.
 * Each stops something that the vault's owner paid for. Anything that could be done again and again at the
 * relayer's cost, a wallet signs too, and repays.
 */
export const isFree = (op: VaultOp) => op.type === "cancel" || op.type === "cancelToken" || (op.type === "freeze" && op.frozen);
/** Signed by the recovery key and then by the wallet that repays; or by the wallet that controls the programs and the next one. */
const withWallet = (op: VaultOp) => op.type === "recover" || (op.type === "freeze" && !op.frozen);

function instructionsOf(op: VaultOp, accounts: ReturnType<typeof falconAccount>[]): TransactionInstruction[] {
  const [{ address: me, systemAddress }] = accounts;
  const key = (text: string) => new PublicKey(text);
  /** Accounts opened on the way. The owner's SOL pays their rent, through its system address. */
  const opening = (vault: string, mint: string, open: Open, to?: { wallet: string; rent: string }) => {
    const rent = BigInt(open?.rent ?? 0) + BigInt(to?.rent ?? 0);
    return [
      ...(rent > 0n ? [createWithdrawInstruction(me, systemAddress, rent)] : []),
      ...(open ? [program.openPocket(systemAddress, key(vault), key(mint), key(open.maker))] : []),
      ...(to && BigInt(to.rent) > 0n ? [createTokenAccount(systemAddress, key(to.wallet), key(mint))] : []),
    ];
  };
  switch (op.type) {
    case "create":
      return [
        createWithdrawInstruction(me, systemAddress, BigInt(op.rent)),
        program.create(systemAddress, me, key(op.recovery), BigInt(op.limit), op.delay),
        ...(BigInt(op.deposit) > 0n ? [createWithdrawInstruction(me, key(op.recovery), BigInt(op.deposit))] : []),
      ];
    case "spend":
      return [program.spend(me, key(op.vault), key(op.to), BigInt(op.amount))];
    case "requestTransfer":
      return [program.requestTransfer(me, key(op.vault), key(op.to), BigInt(op.amount))];
    case "requestSettings":
      return [program.requestSettings(me, key(op.vault), BigInt(op.limit), op.delay, key(op.recovery))];
    case "cancel":
      return [program.cancel(me, key(op.vault), BigInt(op.id))];
    case "freeze":
      return [program.freeze(me, key(op.vault), op.frozen)];
    case "spendToken":
      return [
        ...opening(op.vault, op.mint, null, { wallet: op.to, rent: op.rent }),
        program.spendToken(me, key(op.vault), key(op.mint), key(op.to), BigInt(op.amount)),
        program.tidyToken(key(op.vault), key(op.mint), me),
      ];
    case "requestToken":
      return [
        ...opening(op.vault, op.mint, op.open, { wallet: op.to, rent: op.rent }),
        program.requestToken(me, key(op.vault), key(op.mint), key(op.to), BigInt(op.amount)),
      ];
    case "limitToken":
      return [...opening(op.vault, op.mint, op.open), program.limitToken(me, key(op.vault), key(op.mint), BigInt(op.limit))];
    case "cancelToken":
      return [program.cancelToken(me, key(op.vault), key(op.mint), BigInt(op.id))];
    case "stake": {
      // The system address pays, and is the seed's base: the account itself can't.
      const total = BigInt(op.lamports) + BigInt(op.rent), stake = stakeAddress(systemAddress, op.seed);
      return [
        createWithdrawInstruction(me, systemAddress, total),
        createWithSeed(systemAddress, op.seed, total),
        initialize(stake, me),
        delegate(stake, key(op.vote), me),
      ];
    }
    case "unstake":
      return [deactivate(key(op.stake), me)];
    case "withdrawStake":
      return [withdrawStake(key(op.stake), me, me, BigInt(op.lamports))];
    case "closeAccounts":
      return op.accounts.map((account) => closeTokenAccount(key(account), me, me));
    case "recover":
      return [program.recover(me, accounts[1].address, key(op.vault))];
    case "approveUpdate":
      return [approveUpdate(me, op.program, key(op.upload))];
    case "declineUpdate":
      return [declineUpdate(me, key(op.upload))];
    case "moveControl":
      return op.programs.map((name) => moveControl(me, accounts[1].address, name));
    case "vote":
      return [vote(key(op.council), op.index, me, op.vote)];
    case "carryOut":
      // Only the wallet that has the programs gives them away. Nobody else's signature may be asked for here, the relayer's least of all.
      if (op.change.kind === "take" && !me.equals(key(op.change.from))) throw new Error("Bad operation");
      return [carryOut(key(op.council), op.index, me, op.change)];
  }
}

/**
 * The account that a step's owner knows only from what a node said of it, when that decides what the step does: the code in an
 * upload, what a proposal would do, the rules a vault has now, how a token divides. Such a step is signed with a condition on
 * it, or not at all.
 */
function restsOn(op: VaultOp): string | null {
  switch (op.type) {
    case "approveUpdate": return op.upload;
    case "requestSettings": return op.vault;
    case "spendToken": case "requestToken": case "limitToken": return op.mint;
    case "carryOut": return changeAt(new PublicKey(op.council), op.index).toBase58();
    case "vote": return op.vote === "approve" ? changeAt(new PublicKey(op.council), op.index).toBase58() : null;
    default: return null;
  }
}

export function prepareVault(op: VaultOp, signers: Signer[], validUntil: bigint, feePayer: string, given: Condition[] = []) {
  if (signers.length !== (withWallet(op) || op.type === "moveControl" ? 2 : 1)) throw new Error("Bad operation");
  const about = restsOn(op);
  if (about && !given.some((c) => c.account === about)) throw new Error("Bad operation");
  const accounts = signers.map(({ publicKey }) => falconAccount(publicKey));
  return prepareSigned({
    signers: accounts.map((account, i) => ({ account, nonce: signers[i].nonce })),
    feePayer,
    validUntil,
    instructions: instructionsOf(op, accounts),
    repaidBy: isFree(op) ? "free" : accounts[withWallet(op) ? 1 : 0],
    given,
  });
}
