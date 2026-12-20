import { PublicKey } from "@solana/web3.js";
export const encodeAddress = (bytes: Uint8Array) => new PublicKey(bytes).toBase58();
