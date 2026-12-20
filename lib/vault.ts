/**
 * The wallet on this device: a Falcon-512 key, encrypted with the password.
 * The same record is the backup file.
 *
 * AES-256 and SHA-256 keep about 128 bits against a quantum computer, so the
 * encryption is not the weak part. A guessable password is.
 */
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { falconAccount } from "./account";
import { fromBase64, toBase64 } from "./encoding";

export const MIN_PASSWORD = 12;
const PUBLIC_LEN = 897;
export const SECRET_LEN = 1281;
const ITERATIONS = 600_000;
const STORAGE_KEY = "quantum-wallet/v1";

/** What is stored and backed up. Only `data` is secret, and it is encrypted. */
export type Vault = {
  /** The first name of this app. It stays, so that old backups go on opening. */
  app: "quantum-wallet";
  version: 1;
  network: "devnet";
  address: string;
  publicKey: string;
  salt: string;
  iv: string;
  data: string;
};
export type Stored = Vault & { backedUp: boolean };

/** Bound to the ciphertext, so the public fields of a file can't be swapped. */
const bound = (address: string, publicKey: string) =>
  new TextEncoder().encode(`quantum-wallet|1|devnet|PBKDF2-SHA256-${ITERATIONS}|AES-256-GCM|${address}|${publicKey}`);

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const text = new TextEncoder().encode(password.normalize("NFKC"));
  const material = await crypto.subtle.importKey("raw", text, "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** What is wrong with a new password, if anything. The backup file can be guessed at offline, for years. */
export function weakness(password: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A few random words work well.`;
  if (new Set(password.toLowerCase()).size < 6 || /^[\d\s.+-]+$/.test(password)) return "Too easy to guess. Try four random words.";
  if (/^(.{1,5})\1+$/i.test(password) || /password|qwerty|12345678/i.test(password)) return "Too easy to guess. Try four random words.";
  return "";
}

export async function createVault(password: string): Promise<Vault> {
  if (weakness(password)) throw new Error(weakness(password));
  const keys = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
  try {
    const address = falconAccount(keys.publicKey).address.toBase58();
    const publicKey = toBase64(keys.publicKey);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: bound(address, publicKey) },
      await passwordKey(password, salt),
      Uint8Array.from(keys.secretKey)
    );
    const vault: Vault = {
      app: "quantum-wallet",
      version: 1,
      network: "devnet",
      address,
      publicKey,
      salt: toBase64(salt),
      iv: toBase64(iv),
      data: toBase64(new Uint8Array(data)),
    };
    // Never hand over a wallet that can't be opened again.
    (await unlock(vault, password)).fill(0);
    return vault;
  } finally {
    keys.secretKey.fill(0);
  }
}

/** The secret key. The caller clears it after use. Checks that it signs for the address shown. */
export async function unlock(vault: Vault, password: string): Promise<Uint8Array> {
  const publicKey = fromBase64(vault.publicKey, PUBLIC_LEN);
  if (falconAccount(publicKey).address.toBase58() !== vault.address) {
    throw new Error("This wallet file is damaged: its address doesn't match its key.");
  }
  const key = await passwordKey(password, fromBase64(vault.salt, 16));
  let secret: Uint8Array;
  try {
    secret = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(vault.iv, 12), additionalData: bound(vault.address, vault.publicKey) },
        key,
        fromBase64(vault.data, SECRET_LEN + 16)
      )
    );
  } catch {
    throw new Error("Wrong password, or the file is damaged.");
  }
  const probe = crypto.getRandomValues(new Uint8Array(32));
  if (!falcon.verify(falcon.sign(probe, secret), probe, publicKey)) {
    secret.fill(0);
    throw new Error("This key doesn't match its address.");
  }
  return secret;
}

export function parseBackup(text: string): Vault {
  let value: any;
  try {
    value = text.length < 10_000 ? JSON.parse(text) : null;
  } catch {
    value = null;
  }
  if (value?.app === "talon-recovery") throw new Error("That's a vault's recovery file. Use it under Vault, not here.");
  if (value?.app !== "quantum-wallet" || value.version !== 1 || value.network !== "devnet") {
    throw new Error("This isn't a Talon backup file.");
  }
  const { address, publicKey, salt, iv, data } = value;
  if ([address, publicKey, salt, iv, data].some((field) => typeof field !== "string")) {
    throw new Error("This backup file is incomplete.");
  }
  return { app: "quantum-wallet", version: 1, network: "devnet", address, publicKey, salt, iv, data };
}

export const backupText = ({ app, version, network, address, publicKey, salt, iv, data }: Vault) =>
  JSON.stringify({ app, version, network, address, publicKey, salt, iv, data }, null, 2);

// ── This device ──────────────────────────────────────────────────────

const listeners = new Set<() => void>();
let cache: { text: string | null; value: Stored | null } = { text: null, value: null };

export function readStored(): Stored | null {
  const text = localStorage.getItem(STORAGE_KEY);
  if (text !== cache.text) {
    let value: Stored | null = null;
    try {
      value = text ? { ...parseBackup(text), backedUp: JSON.parse(text).backedUp === true } : null;
    } catch {}
    cache = { text, value };
  }
  return cache.value;
}

export function store(vault: Stored | null) {
  const current = readStored();
  if (vault && current && current.address !== vault.address) {
    // Another tab made one meanwhile. Replacing it could lose its only key.
    throw new Error("There is already a wallet on this device. Reload the page.");
  }
  if (vault) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vault));
    // Asks the browser not to clear it when space runs low.
    void navigator.storage?.persist?.().catch(() => {});
  } else {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem("quantum-wallet/passkey"); // lib/passkey.ts: the other copy of the key
  }
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
