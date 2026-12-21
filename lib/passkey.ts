/**
 * Opens the key with a fingerprint or face instead of the password.
 *
 * A passkey on this phone turns a fixed salt into a secret (the WebAuthn PRF
 * extension), only after the phone has checked the person. That secret encrypts
 * a second copy of the Falcon key, kept on this device. The password and the
 * backup file go on working as before.
 */
import { fromBase64, toBase64 } from "./encoding";
import { SECRET_LEN, type Stored } from "./vault";

/** One per wallet. The first version kept a single one under `OLD`. */
const KEY = (address: string) => `quantum-wallet/passkey/${address}`;
const OLD = "quantum-wallet/passkey";
type Saved = { address: string; id: string; idLength: number; salt: string; iv: string; data: string };

const bound = (address: string) => new TextEncoder().encode(`quantum-wallet|passkey|1|${address}`);
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

function read(address: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY(address)) ?? localStorage.getItem(OLD) ?? "null");
    return saved?.address === address ? saved : null;
  } catch {
    return null;
  }
}
export const hasPasskey = (address: string) => read(address) !== null;
export const removePasskey = (address: string) => {
  localStorage.removeItem(KEY(address));
  if (read(address)) localStorage.removeItem(OLD);
};
export const passkeySupported = async () =>
  typeof PublicKeyCredential !== "undefined" &&
  (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

async function aesKey(secret: BufferSource) {
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: new TextEncoder().encode("quantum-wallet passkey v1") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

const prfOf = (credential: PublicKeyCredential) => (credential.getClientExtensionResults() as any).prf;

async function ask(id: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<BufferSource> {
  let credential: PublicKeyCredential | null = null;
  try {
    credential = (await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: "public-key", id }],
        userVerification: "required",
        extensions: { prf: { eval: { first: salt } } } as any,
      },
    })) as PublicKeyCredential | null;
  } catch {}
  const secret = credential && prfOf(credential)?.results?.first;
  if (!secret) throw new Error("Fingerprint didn't work. Use your password.");
  return secret;
}

/** `secretKey` is the opened Falcon key. The caller clears it. */
export async function addPasskey(wallet: Stored, secretKey: Uint8Array) {
  const salt = random(32);
  let created: PublicKeyCredential | null = null;
  try {
    created = (await navigator.credentials.create({
      publicKey: {
        rp: { name: "Talon" },
        user: { id: random(16), name: `Talon ${wallet.address.slice(0, 6)}`, displayName: `Talon ${wallet.address.slice(0, 6)}` },
        challenge: random(32),
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
        extensions: { prf: { eval: { first: salt } } } as any,
      },
    })) as PublicKeyCredential | null;
  } catch {}
  if (!created) throw new Error("Fingerprint wasn't set up. Nothing changed.");
  if (!prfOf(created)?.enabled && !prfOf(created)?.results) {
    throw new Error("This phone or browser can't protect a key with a fingerprint yet. Your password still works.");
  }
  const id = new Uint8Array(created.rawId);
  // Some phones give the secret when the passkey is made, others only when it is used.
  const key = await aesKey(prfOf(created)?.results?.first ?? (await ask(id, salt)));
  const iv = random(12);
  const plain = Uint8Array.from(secretKey);
  let data: ArrayBuffer;
  try {
    data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(wallet.address) }, key, plain);
  } finally {
    plain.fill(0);
  }
  const saved: Saved = {
    address: wallet.address,
    id: toBase64(id),
    idLength: id.length,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  };
  localStorage.setItem(KEY(wallet.address), JSON.stringify(saved));
}

/** The Falcon key. The caller clears it. */
export async function openWithPasskey(wallet: Stored): Promise<Uint8Array> {
  const saved = read(wallet.address);
  if (!saved) throw new Error("Fingerprint isn't set up on this device.");
  const key = await aesKey(await ask(fromBase64(saved.id, saved.idLength), fromBase64(saved.salt, 32)));
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(saved.iv, 12), additionalData: bound(wallet.address) },
        key,
        fromBase64(saved.data, SECRET_LEN + 16)
      )
    );
  } catch {
    throw new Error("Fingerprint didn't work. Use your password.");
  }
}
