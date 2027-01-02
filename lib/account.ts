/**
 * The Falcon account of a public key, and its one transaction: send SOL or a token.
 * The browser and the relayer both build it here, from the same few values,
 * so the relayer never runs instructions that someone else wrote.
 */
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { asInstructions, type Condition } from "./expect";
import { createTokenAccount, transferToken } from "./token";
import { PROGRAM_ID, createWithdrawInstruction, prepare, vector } from "./vector/index";
import { FALCON512, falcon512 } from "./vector/falcon512";

export { FALCON512, PROGRAM_ID };
/** Header, then the prepared key. */
export const ACCOUNT_SIZE = 112 + 1024;
/** About two minutes. */
export const VALID_SLOTS = 300;
/**
 * What Solana charges for one of Talon's transactions: one signature, the
 * relayer's, at 5,000 lamports. The relayer pays it, and the wallet pays it
 * back to the relayer in the same transaction, signed with the same Falcon
 * signature: all of it happens, or none of it.
 */
export const NETWORK_FEE = 5000n;
export const repay = (account: ReturnType<typeof falconAccount>, feePayer: string) => createWithdrawInstruction(account.address, new PublicKey(feePayer), NETWORK_FEE);

type Account = ReturnType<typeof falconAccount>;
/**
 * The one way Talon prepares what its wallets sign. `repaidBy` is the wallet
 * that repays the fee: it comes first, before anything else in the
 * transaction. Null only for the few free steps, which must say so by name.
 * `given` is what must be so for any of it to happen (lib/expect.ts).
 */
export function prepareSigned(p: {
  signers: { account: Account; nonce: Uint8Array }[];
  feePayer: string;
  validUntil: bigint;
  instructions: TransactionInstruction[];
  repaidBy: Account | "free";
  given?: Condition[];
}) {
  const instructions = p.repaidBy === "free" ? p.instructions : [repay(p.repaidBy, p.feePayer), ...p.instructions];
  if (p.repaidBy !== "free" && !p.signers.some(({ account }) => account.address.equals((p.repaidBy as Account).address))) {
    throw new Error("The wallet that repays the fee must sign.");
  }
  return prepare({
    signers: p.signers.map(({ account, nonce }) => account.at(nonce)),
    feePayer: new PublicKey(p.feePayer),
    before: asInstructions(p.given ?? []),
    instructions,
    validUntil: p.validUntil,
  });
}

export const falconAccount = (publicKey: Uint8Array) => vector(falcon512(publicKey));

export type Transfer = {
  publicKey: Uint8Array;
  nonce: Uint8Array;
  to: string;
  lamports: bigint;
  validUntil: bigint;
  feePayer: string;
  /** A token instead of SOL: `lamports` then counts its smallest units. */
  token?: {
    mint: string;
    decimals: number;
    /** What the receiver's token account costs to make, from the sender's SOL. 0 if they have one. */
    rent: bigint;
  };
  given?: Condition[];
};

/** What a transfer does, for its own account to sign. */
export function transferInstructions(account: Account, { to, lamports, token }: Pick<Transfer, "to" | "lamports" | "token">) {
  const receiver = new PublicKey(to);
  if (!token) return [createWithdrawInstruction(account.address, receiver, lamports)];
  const mint = new PublicKey(token.mint);
  return [
    // The sender pays, not the relayer: whoever owns a token account can close it and keep its rent.
    ...(token.rent > 0n
      ? [
          createWithdrawInstruction(account.address, account.systemAddress, token.rent),
          createTokenAccount(account.systemAddress, receiver, mint),
        ]
      : []),
    transferToken(account.address, receiver, mint, lamports, token.decimals),
  ];
}

export function prepareTransfer(transfer: Transfer) {
  const { publicKey, nonce, validUntil, feePayer, given } = transfer;
  const account = falconAccount(publicKey);
  return prepareSigned({ signers: [{ account, nonce }], feePayer, validUntil, instructions: transferInstructions(account, transfer), repaidBy: account, given });
}

export function isAddress(text: string) {
  try {
    return new PublicKey(text).toBase58() === text;
  } catch {
    return false;
  }
}
