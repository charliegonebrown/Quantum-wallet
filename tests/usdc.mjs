/**
 * Prints USDC's mint as a private copy of Solana should start with it: at its
 * real address, but with a mint that the tests' own key controls. That makes
 * the wallet's one known token available to the app test (tests/app.mjs).
 */
import { PublicKey } from "@solana/web3.js";

const authority = new PublicKey("EvFUfisEScFuZSqDXagC17m3bpP32B74dseMHtzQ5TNb").toBytes();
const data = Buffer.alloc(82);
data.writeUInt32LE(1, 0); // it has an authority
data.set(authority, 4);
data[44] = 6; // decimals
data[45] = 1; // initialized
// By hand: this rentEpoch is more than a JavaScript number can hold.
console.log(`{ "pubkey": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU", "account": { "lamports": 1461600, "data": ["${data.toString("base64")}", "base64"], "owner": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "executable": false, "rentEpoch": 18446744073709551615, "space": 82 } }`);
