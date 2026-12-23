/** Addresses that come from a program and some seeds. No key signs for them: only that program can. */
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";

const MARKER = new TextEncoder().encode("ProgramDerivedAddress");

export function derive(program: PublicKey, ...seeds: Uint8Array[]): PublicKey {
  for (let bump = 255; bump >= 0; bump--) {
    const hash = sha256(concatBytes(...seeds, Uint8Array.of(bump), program.toBytes(), MARKER));
    if (!PublicKey.isOnCurve(hash)) return new PublicKey(hash);
  }
  throw new Error("No address for these seeds");
}
