/**
 * The Falcon account of a public key, and its one transaction: send SOL or a token.
 * The browser and the relayer both build it here, from the same few values,
 * so the relayer never runs instructions that someone else wrote.
 */
import { PublicKey } from "@solana/web3.js";
import { createTokenAccount, transferToken } from "./token";
import { PROGRAM_ID, createWithdrawInstruction, prepare, vector } from "./vector/index";
import { FALCON512, falcon512 } from "./vector/falcon512";

export { FALCON512, PROGRAM_ID };
/** Header, then the prepared key. */
export const ACCOUNT_SIZE = 112 + 1024;
/** About two minutes. */
export const VALID_SLOTS = 300;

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
};

function instructionsOf(account: ReturnType<typeof falconAccount>, { to, lamports, token }: Transfer) {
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
  const { publicKey, nonce, validUntil, feePayer } = transfer;
  const account = falconAccount(publicKey);
  return prepare({
    signers: [account.at(nonce)],
    feePayer: new PublicKey(feePayer),
    instructions: instructionsOf(account, transfer),
    validUntil,
  });
}

export function isAddress(text: string) {
  try {
    return new PublicKey(text).toBase58() === text;
  } catch {
    return false;
  }
}
