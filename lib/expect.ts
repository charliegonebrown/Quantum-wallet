/**
 * What a signature rests on, checked by Solana itself.
 *
 * Talon reads Solana from one node, and a node could lie: that an upload is the
 * version Talon expects, that an address is its owner's vault, that a token
 * divides into millions. So what the owner was shown, and would not have signed
 * without, goes into the transaction as conditions, ahead of everything else
 * and under the same signature. If one of them isn't so when it lands, Solana
 * refuses all of it, and nothing happens.
 *
 * Lighthouse compares (github.com/Jac0xb/lighthouse). It was audited, devnet and
 * mainnet have the same code, and on mainnet nobody can change it. It gets no
 * signature here and nothing that it could write to. The worst it could do is
 * say yes to everything, and then it is as if it weren't there.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { concatBytes } from "@noble/hashes/utils";
import { toBase64 } from "./encoding";

export const LIGHTHOUSE = new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");

/** Something that must be so of an account. Bytes and hashes are in base64. */
export type Condition =
  /** It belongs to this program. */
  | { account: string; owner: string }
  /** It holds so many lamports. */
  | { account: string; lamports: string }
  /** It is so long. */
  | { account: string; length: number }
  /** This is in it, from `at` on. */
  | { account: string; at: number; bytes: string }
  /** What is in it from `at` on, for `length` bytes, has this hash (Keccak-256). For more than fits in a transaction. */
  | { account: string; at: number; length: number; hash: string };

export const holds = (account: string, at: number, ...bytes: Uint8Array[]): Condition => ({ account, at, bytes: toBase64(concatBytes(...bytes)) });

/** Its two kinds of question, which it numbers, and "don't write it in the log". Every comparison here ends with a 0: "equal". */
const DATA = [2, 0], ACCOUNT = [5, 0], EQUAL = 0;
const MOST = 8, MOST_BYTES = 400;
const binary = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** A number in as many bytes as it needs, seven bits in each (LEB128). */
function compact(value: number): number[] {
  const bytes = [];
  for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
  return [...bytes, value];
}
export function u64(value: number | bigint | string): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true);
  return bytes;
}
function dataOf(c: Condition): Uint8Array {
  if ("owner" in c) return concatBytes(Uint8Array.of(...ACCOUNT, 2), new PublicKey(c.owner).toBytes(), Uint8Array.of(EQUAL));
  if ("lamports" in c) return concatBytes(Uint8Array.of(...ACCOUNT, 0), u64(c.lamports), Uint8Array.of(EQUAL));
  if ("hash" in c) return concatBytes(Uint8Array.of(...ACCOUNT, 8), binary(c.hash), Uint8Array.of(...compact(c.at), ...compact(c.length)));
  if ("length" in c) return concatBytes(Uint8Array.of(...ACCOUNT, 1), u64(c.length), Uint8Array.of(EQUAL));
  const bytes = binary(c.bytes);
  return concatBytes(Uint8Array.of(...DATA, ...compact(c.at), 11, ...compact(bytes.length)), bytes, Uint8Array.of(EQUAL));
}
/** The conditions as instructions. Each fails, and the whole transaction with it, if it isn't so. */
export const asInstructions = (conditions: Condition[]) =>
  conditions.map((c) => new TransactionInstruction({ programId: LIGHTHOUSE, keys: [{ pubkey: new PublicKey(c.account), isSigner: false, isWritable: false }], data: dataOf(c) }));

/** The conditions in a request, with nothing else in them. Throws if they aren't. */
export function readConditions(raw: unknown): Condition[] {
  const bad = () => new Error("Bad operation");
  if (!Array.isArray(raw) || raw.length > MOST) throw bad();
  const address = (v: unknown) => { try { if (typeof v === "string" && new PublicKey(v).toBase58() === v) return v; } catch {} throw bad(); };
  const number = (v: unknown) => { if (!Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > 0xffffffff) throw bad(); return v as number; };
  const base64 = (v: unknown, length?: number) => {
    let bytes;
    try { bytes = typeof v === "string" && v.length < 2 * MOST_BYTES ? binary(v) : null; } catch {}
    if (!bytes || (length === undefined ? bytes.length < 1 || bytes.length > MOST_BYTES : bytes.length !== length)) throw bad();
    return v as string;
  };
  return raw.map((c: Record<string, unknown> | null) => {
    const account = address(c?.account);
    if (c!.owner !== undefined) return { account, owner: address(c!.owner) };
    if (c!.hash !== undefined) return { account, at: number(c!.at), length: number(c!.length), hash: base64(c!.hash, 32) };
    if (c!.bytes !== undefined) return { account, at: number(c!.at), bytes: base64(c!.bytes) };
    return { account, length: number(c!.length) };
  });
}
