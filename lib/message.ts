/**
 * Signed messages: proof that whoever holds a wallet's Falcon key wrote these
 * words. What is signed starts "Talon signed message", which no transaction
 * starts with (they sign "vector:" and a digest), so a message can never be
 * turned into a payment.
 */
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { falconAccount } from "./account";
import { fromBase64, toBase64 } from "./encoding";
import type { Stored } from "./vault";

export const MAX_MESSAGE = 2000;
const KIND = "talon-signed-message/v1";
const bytes = (address: string, message: string) => new TextEncoder().encode(`Talon signed message\nAddress: ${address}\n\n${message}`);

export async function signMessage(wallet: Stored, message: string, open: () => Promise<Uint8Array>): Promise<string> {
  if (!message.trim()) throw new Error("Write a message first.");
  if (message.length > MAX_MESSAGE) throw new Error(`Keep it under ${MAX_MESSAGE} characters.`);
  const secret = await open();
  let signature: Uint8Array;
  try {
    signature = falcon.sign(bytes(wallet.address, message), secret);
  } finally {
    secret.fill(0);
  }
  return JSON.stringify({ kind: KIND, address: wallet.address, message, publicKey: wallet.publicKey, signature: toBase64(signature) }, null, 1);
}

/** The address and words, if the signature is good. Throws otherwise. */
export function checkMessage(text: string): { address: string; message: string } {
  let m: any;
  try {
    if (text.length > 12_000) throw new Error();
    m = JSON.parse(text);
  } catch {
    throw new Error("That isn't a signed message from Talon.");
  }
  if (m?.kind !== KIND || typeof m.address !== "string" || typeof m.message !== "string" || m.message.length > MAX_MESSAGE || typeof m.signature !== "string" || m.signature.length > 888)
    throw new Error("That isn't a signed message from Talon.");
  let publicKey: Uint8Array, good = false;
  try {
    publicKey = fromBase64(m.publicKey, 897);
    // The key must be the one the address belongs to, or anyone could sign as anyone.
    if (falconAccount(publicKey).address.toBase58() !== m.address) throw new Error("key");
    good = falcon.verify(Uint8Array.from(atob(m.signature), (c) => c.charCodeAt(0)), bytes(m.address, m.message), publicKey);
  } catch {}
  if (!good) throw new Error("This signature is not valid. Don't trust this message.");
  return { address: m.address, message: m.message };
}
