/** The Token program, for an owner that is a Falcon account. */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { holds, type Condition } from "./expect";
import { NETWORK } from "./network";
import { derive } from "./pda";

export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const TOKEN_ACCOUNT_SIZE = 165;
/** How large an account for a Token-2022 token is. It says what kind of account it is, and that its owner stays. Some kinds of tokens need room for more, which Token-2022 writes in the mint after the first 166 bytes, in a row of numbers, lengths and contents. */
export function largerAccount(mint: Uint8Array): number {
  const more: Record<number, number> = { 1: 12, 9: 4, 14: 5, 26: 4 }; // A fee on transfers, tokens that nobody can send, a program of the maker's, and ones that can be paused.
  let size = TOKEN_ACCOUNT_SIZE + 5;
  for (let at = 166; at + 4 <= mint.length; at += 4 + (mint[at + 2] | (mint[at + 3] << 8))) size += more[mint[at] | (mint[at + 1] << 8)] ?? 0;
  return size;
}

/**
 * Tokens we name. A token's own name is whatever its maker typed, so any other
 * is shown by its address: a fake "USDC" never looks like the real one.
 */
export const KNOWN: Record<string, { symbol: string; name: string; decimals: number }> = {
  [NETWORK.usdc]: { symbol: "USDC", name: "USDC", decimals: 6 },
};

/** That a token divides the way it was shown, where nothing else checks it: 1 of it could be a thousand. */
export const decimalsAre = (mint: string, decimals: number): Condition[] => [holds(mint, 44, Uint8Array.of(decimals))];

/** Where `owner` keeps its `mint` tokens. */
export const tokenAccount = (owner: PublicKey, mint: PublicKey, program = TOKEN_PROGRAM) => derive(ATA_PROGRAM, owner.toBytes(), program.toBytes(), mint.toBytes());

/** Makes `owner`'s token account, if it isn't there. With `anew`, it fails if it is. `payer` is a system account that signs. */
export function createTokenAccount(payer: PublicKey, owner: PublicKey, mint: PublicKey, anew = false) {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: tokenAccount(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Uint8Array.of(anew ? 0 : 1), // Create, CreateIdempotent
  });
}

/** CloseAccount: an empty token account goes, and its rent to `to`. */
export const closeTokenAccount = (account: PublicKey, to: PublicKey, owner: PublicKey) =>
  new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: to, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Uint8Array.of(9),
  });

/** TransferChecked: the program refuses it unless the mint and its decimals are these. */
export function transferToken(from: PublicKey, to: PublicKey, mint: PublicKey, amount: bigint, decimals: number) {
  const data = new Uint8Array(10);
  data[0] = 12;
  new DataView(data.buffer).setBigUint64(1, amount, true);
  data[9] = decimals;
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: tokenAccount(from, mint), isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: tokenAccount(to, mint), isSigner: false, isWritable: true },
      { pubkey: from, isSigner: true, isWritable: false },
    ],
    data,
  });
}
