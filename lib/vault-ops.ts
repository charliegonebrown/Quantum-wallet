/**
 * What can be asked of a vault, as plain values. The browser and the relayer
 * both turn them into instructions here, so the relayer never runs
 * instructions that someone else wrote.
 */
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { falconAccount, isAddress } from "./account";
import { GUARD, guard } from "./guard";
import { closeTokenAccount } from "./token";
import { createWithdrawInstruction, prepare } from "./vector/index";

export const program = guard(GUARD);

export type VaultOp =
  /** `rent` and `deposit` are what the vault and the recovery key's account cost, from the owner's SOL. */
  | { type: "create"; recovery: string; limit: string; delay: number; rent: string; deposit: string }
  | { type: "spend"; vault: string; to: string; amount: string }
  | { type: "requestTransfer"; vault: string; to: string; amount: string }
  | { type: "requestSettings"; vault: string; limit: string; delay: number; recovery: string }
  | { type: "cancel"; vault: string; id: string }
  | { type: "freeze"; vault: string; frozen: boolean }
  /** Empty token accounts of the wallet, closed: their rent comes back to it. */
  | { type: "closeAccounts"; accounts: string[] }
  /** Signed by the recovery key, then by the new owner. */
  | { type: "recover"; vault: string };

/** `value` as an operation, with nothing else in it. Throws if it isn't one. */
export function readOp(value: any): VaultOp {
  const address = (v: unknown) => { if (typeof v !== "string" || !isAddress(v)) throw new Error("Bad operation"); return v; };
  const amount = (v: unknown) => { if (typeof v !== "string" || !/^\d{1,19}$/.test(v)) throw new Error("Bad operation"); return v; };
  const seconds = (v: unknown) => { if (!Number.isSafeInteger(v) || (v as number) < 0) throw new Error("Bad operation"); return v as number; };
  switch (value?.type) {
    case "create":
      return { type: "create", recovery: address(value.recovery), limit: amount(value.limit), delay: seconds(value.delay), rent: amount(value.rent), deposit: amount(value.deposit) };
    case "spend":
    case "requestTransfer":
      return { type: value.type, vault: address(value.vault), to: address(value.to), amount: amount(value.amount) };
    case "requestSettings":
      return { type: "requestSettings", vault: address(value.vault), limit: amount(value.limit), delay: seconds(value.delay), recovery: address(value.recovery) };
    case "cancel":
      return { type: "cancel", vault: address(value.vault), id: amount(value.id) };
    case "freeze":
      if (typeof value.frozen !== "boolean") break;
      return { type: "freeze", vault: address(value.vault), frozen: value.frozen };
    case "recover":
      return { type: "recover", vault: address(value.vault) };
    case "closeAccounts":
      if (!Array.isArray(value.accounts) || value.accounts.length < 1 || value.accounts.length > 8) break;
      if (new Set(value.accounts).size !== value.accounts.length) break;
      return { type: "closeAccounts", accounts: value.accounts.map(address) };
  }
  throw new Error("Bad operation");
}

type Signer = { publicKey: Uint8Array; nonce: Uint8Array };

function instructionsOf(op: VaultOp, accounts: ReturnType<typeof falconAccount>[]): TransactionInstruction[] {
  const [{ address: me, systemAddress }] = accounts;
  const key = (text: string) => new PublicKey(text);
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
    case "closeAccounts":
      return op.accounts.map((account) => closeTokenAccount(key(account), me, me));
    case "recover":
      return [program.recover(me, accounts[1].address, key(op.vault))];
  }
}

export function prepareVault(op: VaultOp, signers: Signer[], validUntil: bigint, feePayer: string) {
  if (signers.length !== (op.type === "recover" ? 2 : 1)) throw new Error("Bad operation");
  const accounts = signers.map(({ publicKey }) => falconAccount(publicKey));
  return prepare({
    signers: accounts.map((account, i) => account.at(signers[i].nonce)),
    feePayer: new PublicKey(feePayer),
    instructions: instructionsOf(op, accounts),
    validUntil,
  });
}
