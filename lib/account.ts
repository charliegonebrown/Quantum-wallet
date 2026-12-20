/**
 * The Falcon account of a public key, and its one transaction: send SOL.
 * The browser and the relayer both build it here, from the same few values,
 * so the relayer never runs instructions that someone else wrote.
 */
import { PublicKey } from "@solana/web3.js";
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
};

export function prepareTransfer({ publicKey, nonce, to, lamports, validUntil, feePayer }: Transfer) {
  const account = falconAccount(publicKey);
  return prepare({
    signers: [account.at(nonce)],
    feePayer: new PublicKey(feePayer),
    instructions: [createWithdrawInstruction(account.address, new PublicKey(to), lamports)],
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
