/**
 * Talon's three programs, and changing them. GitHub builds a new version and
 * uploads it to an account of its own on Solana, which it then hands to the
 * wallet that controls the programs. There it waits: only that wallet's Falcon
 * signature can put it live, or throw it away.
 *
 * programs.json says what each program should be, byte for byte. Talon offers
 * to approve nothing else, whoever uploaded it. The build is checked against
 * the same file (scripts/check-builds.mjs), so it always says what this source
 * builds.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex } from "@noble/hashes/utils";
import { FALCON512, PROGRAM_ID } from "./account";
import { fromBase64, toBase64 } from "./encoding";
import type { Condition } from "./expect";
import { GUARD } from "./guard";
import { NETWORK } from "./network";
import { derive } from "./pda";
import builds from "./programs.json";

export type ProgramName = keyof typeof builds;
/** The code is named by two hashes: `keccak` is the one that programs on Solana can compute too. `news` is what its owner reads before approving a version. */
const expected: Record<ProgramName, { size: number; sha256: string; keccak: string; news?: string }> = builds;
export const PROGRAMS: Record<ProgramName, { address: PublicKey; title: string; what: string }> = {
  guard: { address: GUARD, title: "Vault", what: "Daily limits, waiting and recovery" },
  vector: { address: PROGRAM_ID, title: "Wallet", what: "Keeps SOL, runs what you sign" },
  falcon: { address: FALCON512, title: "Signature check", what: "Checks Falcon-512 signatures" },
};
export const PROGRAM_NAMES = Object.keys(PROGRAMS) as ProgramName[];

export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const DEPLOYER = new PublicKey(NETWORK.deployer);
const RENT = new PublicKey("SysvarRent111111111111111111111111111111111"), CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
/** Where a program's code is, and who may change it. */
export const programData = (name: ProgramName) => derive(LOADER, PROGRAMS[name].address.toBytes());

/** What comes before the code: in a live program, and in an upload. */
export const LIVE_HEADER = 45, UPLOAD_HEADER = 37;
/** Who may change a live program, or use an upload. Null if nobody can. */
export function controllerOf(header: Uint8Array): string | null {
  const kind = header[0], at = kind === 3 ? 12 : kind === 1 ? 4 : -1;
  if (at < 0) throw new Error("Not a program");
  return header[at] === 1 ? new PublicKey(header.slice(at + 1, at + 33)).toBase58() : null;
}
/** Which of Talon's programs this is, exactly as this version of Talon expects it. */
export function recognise(code: Uint8Array): ProgramName | null {
  return PROGRAM_NAMES.find((name) => {
    const { size, sha256: hash } = expected[name];
    // An account can be longer than the code in it: the rest must be empty.
    return code.length >= size && code.subarray(size).every((b) => b === 0) && bytesToHex(sha256(code.subarray(0, size))) === hash;
  }) ?? null;
}
/** That an upload holds so much code, with this hash, and nothing else. */
export const holdsCode = (upload: string, length: number, hash: string): Condition[] => [{ account: upload, length: UPLOAD_HEADER + length }, { account: upload, at: UPLOAD_HEADER, length, hash }];
/** The same for the code itself. Its owner approves an address, so this is what ties it to what they were told is there. */
export const codeIs = (upload: string, code: Uint8Array) => holdsCode(upload, code.length, toBase64(keccak_256(code)));
/** Whether one of them is so long: what isn't needs no closer look. */
export const isSizeOfOne = (length: number) => PROGRAM_NAMES.some((name) => expected[name].size === length);
/** Whether so much code with this hash is a program exactly as this version of Talon expects it. */
export const isExpected = (name: ProgramName, length: number, hash: string) => expected[name].size === length && expected[name].keccak === bytesToHex(fromBase64(hash, 32));
export const fingerprint = (name: ProgramName) => expected[name].sha256;
export const newsOf = (name: ProgramName) => expected[name].news;

const loader = (tag: number, keys: [PublicKey, boolean, boolean][]) =>
  new TransactionInstruction({ programId: LOADER, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from([tag, 0, 0, 0]) });
/** Puts an upload live. */
export const approveUpdate = (controller: PublicKey, name: ProgramName, upload: PublicKey) =>
  loader(3, [[programData(name), false, true], [PROGRAMS[name].address, false, true], [upload, false, true], [DEPLOYER, false, true], [RENT, false, false], [CLOCK, false, false], [controller, true, false]]);
/** Throws an upload away. */
export const declineUpdate = (controller: PublicKey, upload: PublicKey) =>
  loader(5, [[upload, false, true], [DEPLOYER, false, true], [controller, true, false]]);
/** Hands a program to another wallet. That wallet signs too, so it can't go to one that doesn't work. */
export const moveControl = (from: PublicKey, to: PublicKey, name: ProgramName) =>
  loader(7, [[programData(name), false, true], [from, true, false], [to, true, false]]);
