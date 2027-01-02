/**
 * The keypairs of our devnet programs, derived from DEVNET_PAYER, so every run
 * gets the same addresses and there is no second secret to look after.
 *
 *   node scripts/devnet-keys.mjs             prints the public addresses
 *   node scripts/devnet-keys.mjs <folder> <name>...   also writes those keypair files there
 *
 * Devnet only: whoever has DEVNET_PAYER can replace these programs.
 */
import { createECDH, createHmac, createPrivateKey, createPublicKey } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Decode(text) {
  let number = 0n;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error("not base58");
    number = number * 58n + BigInt(digit);
  }
  const hex = number === 0n ? "" : number.toString(16);
  const body = Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex");
  return Buffer.concat([Buffer.alloc(text.match(/^1*/)[0].length), body]);
}

function base58Encode(bytes) {
  let number = BigInt(`0x${Buffer.from(bytes).toString("hex")}`);
  let text = "";
  for (; number > 0n; number /= 58n) text = ALPHABET[Number(number % 58n)] + text;
  for (const byte of bytes) {
    if (byte !== 0) break;
    text = `1${text}`;
  }
  return text;
}

/** The 64 bytes Solana keeps: the seed, then its public key. */
function keypair(seed) {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const spki = createPublicKey(key).export({ format: "der", type: "spki" });
  return Buffer.concat([seed, spki.subarray(-32)]);
}

const text = process.env.DEVNET_PAYER?.trim();
if (!text) throw new Error("The DEVNET_PAYER secret is missing from this repository.");
let secret;
try {
  secret = text.startsWith("[") ? Buffer.from(JSON.parse(text)) : base58Decode(text);
} catch {
  // The original error could quote part of the secret, so it is dropped.
}
if (secret?.length !== 64) throw new Error("DEVNET_PAYER is not a private key.");

const seed = secret.subarray(0, 32);
const derive = (name) => keypair(createHmac("sha256", seed).update(`quantum-wallet/devnet/${name}/v1`).digest());
const keys = {
  payer: keypair(seed),
  vector: derive("vector"),
  falcon: derive("falcon"),
  guard: derive("guard"),
  // Pays for tests. Tests run other people's code, so they never get `payer`,
  // which can replace the programs.
  test: derive("test"),
};
if (!keys.payer.equals(secret)) throw new Error("DEVNET_PAYER is damaged: its two halves do not match.");

const [folder, ...names] = process.argv.slice(2);
// Where a version is uploaded, named after its hash: the same each time, so a deploy that stops can go on.
// And what the address of a council comes from (scripts/council.ts). Neither has any power later.
for (const name of names) if (/^upload-[0-9a-f]{16}$|^council-[1-9]\d?$/.test(name)) keys[name] = derive(name);
const guardian = names.includes("guardian"), android = names.includes("android");
const wanted = names.filter((name) => name !== "guardian" && name !== "android");
const unknown = wanted.find((name) => !(name in keys));
if (unknown || (folder && names.length === 0)) throw new Error(`Which keys? Not: ${unknown ?? "none"}`);
for (const [name, bytes] of Object.entries(keys)) {
  console.log(`${name}=${base58Encode(bytes.subarray(32))}`);
  if (wanted.includes(name)) writeFileSync(join(folder, `${name}.json`), JSON.stringify([...bytes]), { mode: 0o600 });
}
if (android) writeFileSync(join(folder, "android.pk8"), androidKey(), { mode: 0o600 });
if (guardian) writeFileSync(join(folder, "guardian.json"), JSON.stringify([...guardianSeed()]), { mode: 0o600 });

/**
 * The seed of the Falcon key that controls upgrades (scripts/guardian.ts).
 * A quantum computer that breaks DEVNET_PAYER's public key finds its signing
 * scalar, which is a hash of the seed and not the seed itself. So it doesn't
 * lead here: only the GitHub secret does.
 */
function guardianSeed() {
  return createHmac("sha512", seed).update("quantum-wallet/devnet/falcon-guardian/v1").digest().subarray(0, 48);
}

/**
 * The key that signs the Android app, as PKCS#8. Android takes an update only
 * from the key that signed the app it replaces: android/certificate.pem says
 * which that is.
 */
function androidKey() {
  const curve = createECDH("prime256v1");
  // A hash is out of the curve's range about once in four billion: then the next one.
  for (let n = 1; ; n++) {
    try { curve.setPrivateKey(createHmac("sha256", seed).update(`quantum-wallet/android-signing/v${n}`).digest()); } catch { continue; }
    const point = curve.getPublicKey(), text = (bytes) => Buffer.from(bytes).toString("base64url");
    const jwk = { kty: "EC", crv: "P-256", d: text(Buffer.from(curve.getPrivateKey("hex").padStart(64, "0"), "hex")), x: text(point.subarray(1, 33)), y: text(point.subarray(33)) };
    return createPrivateKey({ key: jwk, format: "jwk" }).export({ type: "pkcs8", format: "der" });
  }
}
