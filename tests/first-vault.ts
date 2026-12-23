/**
 * Prints a vault as the program made them before tokens, 184 bytes, for a local
 * validator to start with: tests/tokens.ts checks that it still works. Its keys
 * come from fixed seeds and mean nothing anywhere else.
 */
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { falconAccount } from "../lib/account";
import { GUARD, guard } from "../lib/guard";

const address = (seed: number) => falconAccount(falcon.keygen(new Uint8Array(48).fill(seed)).publicKey).address;
const text = (value: string) => new TextEncoder().encode(value);
const owner = address(9), vault = guard(GUARD).address(owner);
let bump = 255;
while (!new PublicKey(sha256(concatBytes(text("vault"), owner.toBytes(), Uint8Array.of(bump), GUARD.toBytes(), text("ProgramDerivedAddress")))).equals(vault)) bump--;

const data = new Uint8Array(184), view = new DataView(data.buffer);
data.set([1, bump]);
data.set(owner.toBytes(), 8);
data.set(address(8).toBytes(), 40); // recovery
view.setBigUint64(72, 2_000_000n, true); // limit
view.setBigInt64(80, 60n, true); // delay
view.setBigInt64(88, 1_790_000_000n, true); // window
// By hand: this rentEpoch is more than a JavaScript number can hold.
console.log(`{ "pubkey": "${vault.toBase58()}", "account": { "lamports": 100000000, "data": ["${Buffer.from(data).toString("base64")}", "base64"], "owner": "${GUARD.toBase58()}", "executable": false, "rentEpoch": 18446744073709551615, "space": 184 } }`);
