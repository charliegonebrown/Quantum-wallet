/**
 * The key that signs the Android app, from a secret of its own: ANDROID_KEY,
 * any long random text, such as the private key of a wallet that is used for
 * nothing else. Android takes an update only from the key that signed the app
 * it replaces, so keep a copy of that text.
 *
 *   node scripts/android-key.mjs <folder>     writes android.pk8 there
 */
import { createECDH, createHash, createHmac, createPrivateKey } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const text = process.env.ANDROID_KEY?.trim(), folder = process.argv[2];
if (!text) throw new Error("The ANDROID_KEY secret is missing from this repository.");
if (text.length < 40 || new Set(text).size < 12) throw new Error("ANDROID_KEY is too easy to guess: use at least 40 random characters.");
if (text === process.env.DEVNET_PAYER?.trim()) throw new Error("ANDROID_KEY is the same as DEVNET_PAYER. It must be a secret of its own.");
if (!folder) throw new Error("Where to?");
const seed = createHash("sha512").update(text).digest(), curve = createECDH("prime256v1");
// A hash is out of the curve's range about once in four billion: then the next one.
for (let n = 1; ; n++) {
  try { curve.setPrivateKey(createHmac("sha256", seed).update(`talon/android-signing/${n}`).digest()); break; } catch {}
}
const point = curve.getPublicKey(), part = (bytes) => Buffer.from(bytes).toString("base64url");
const jwk = { kty: "EC", crv: "P-256", d: part(Buffer.from(curve.getPrivateKey("hex").padStart(64, "0"), "hex")), x: part(point.subarray(1, 33)), y: part(point.subarray(33)) };
writeFileSync(join(folder, "android.pk8"), createPrivateKey({ key: jwk, format: "jwk" }).export({ type: "pkcs8", format: "der" }), { mode: 0o600 });
