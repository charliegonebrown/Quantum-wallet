/**
 * Checks the DEVNET_PAYER secret: that it is a real private key, and that its
 * wallet has devnet SOL. Prints the public address only, never the key.
 */
import { Connection, Keypair } from "@solana/web3.js";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Decode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) throw new Error("not base58");
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    for (; carry > 0; carry >>= 8) bytes.push(carry & 0xff);
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

/** Phantom exports base58 text; Solflare and the Solana CLI can export [1,2,3,...]. */
function readSecret(text: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = text.startsWith("[") ? Uint8Array.from(JSON.parse(text)) : base58Decode(text);
  } catch {
    // The original error could quote part of the secret, so it is dropped.
    throw new Error("DEVNET_PAYER is not a private key. Copy the private key, not the recovery words.");
  }
  if (bytes.length !== 64) {
    throw new Error(
      `DEVNET_PAYER holds ${bytes.length} bytes and a private key is 64. ` +
        (bytes.length === 32 ? "This looks like the public address." : "Copy it again.")
    );
  }
  return bytes;
}

const text = process.env.DEVNET_PAYER?.trim();
if (!text) throw new Error("The DEVNET_PAYER secret is missing from this repository.");

const secret = readSecret(text);
const payer = await Keypair.fromSeed(secret.slice(0, 32));
if (!payer.publicKey.toBytes().every((byte: number, i: number) => byte === secret[32 + i])) {
  throw new Error("DEVNET_PAYER is damaged: its two halves do not match. Copy it again.");
}

const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const sol = Number(await connection.getBalance(payer.publicKey)) / 1e9;
console.log(`Payer address:  ${payer.publicKey.toBase58()}`);
console.log(`Devnet balance: ${sol} SOL`);
if (sol === 0) throw new Error("The key is fine, but the wallet has no devnet SOL. Use faucet.solana.com.");
console.log("DEVNET_PAYER is ready.");
process.exit(0);
