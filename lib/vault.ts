/**
 * The wallet on this device: a Falcon-512 key, encrypted with the password.
 * The same record is the backup file.
 *
 * AES-256 and SHA-256 keep about 128 bits against a quantum computer, so the
 * encryption is not the weak part. A guessable password is.
 */
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { falconAccount, isAddress } from "./account";
import { forget } from "./cache";
import { fromBase64, toBase64 } from "./encoding";
import { NETWORK } from "./network";

const MIN_PASSWORD = 12;
const PUBLIC_LEN = 897;
export const SECRET_LEN = 1281;
const ITERATIONS = 600_000;
const STORAGE_KEY = "quantum-wallet/v1";

/** What is stored and backed up. Only `data` is secret, and it is encrypted. */
export type Vault = {
  /** The first name of this app. It stays, so that old backups go on opening. */
  app: "quantum-wallet";
  version: 1;
  /** A backup opens on the network it was made for, and on no other. */
  network: typeof NETWORK.id;
  address: string;
  publicKey: string;
  salt: string;
  iv: string;
  data: string;
};

/** Bound to the ciphertext, so the public fields of a file can't be swapped. */
const bound = (address: string, publicKey: string) =>
  new TextEncoder().encode(`quantum-wallet|1|${NETWORK.id}|PBKDF2-SHA256-${ITERATIONS}|AES-256-GCM|${address}|${publicKey}`);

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

/** What people who guess try first, also with 0 for o and the like. */
const GUESSED = /pass(word|wort|code|phrase)?|iloveyou|love|letmein|welcome|admin|login|master|secret|monkey|dragon|football|baseball|sunshine|princess|superman|batman|shadow|michael|jessica|charlie|jordan|liverpool|chelsea|arsenal|barcelona|madrid|jesus|blessed|nigeria|lagos|america|london|bitcoin|ethereum|solana|crypto|wallet|talon|falcon|quantum|money/g;
const SWAPPED: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
/** Where the keys are on a keyboard: how far to the right, and in which row. */
const KEYS = new Map(["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"].flatMap((row, y) => [...row].map((c, x) => [c, [x + [0, 0.5, 0.75, 1.25][y], y]] as const)));
/** Whether a key is the next one: on the keyboard in any direction, in the alphabet, in counting, or the same again. */
function isNext(a: string, b: string) {
  const [p, q] = [KEYS.get(a), KEYS.get(b)];
  return Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) <= 1 || (!!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1);
}
/** How many characters a password is worth to someone who guesses. In a word or a number each counts for less, one of the first guesses or a walk over the keyboard counts as one in all, and what was there before as none. */
function strength(password: string): number {
  const text = password.toLowerCase(), plain = text.replace(/[013457@$!]/g, (c) => SWAPPED[c]), worth = new Array<number>(password.length).fill(1);
  const only = (from: number, length: number, each: (i: number) => number) => { for (let i = 0; i < length; i++) worth[from + i] = Math.min(worth[from + i] ?? 0, each(i)); };
  for (const m of password.matchAll(/\p{Lu}?\p{Ll}{5,}|\p{Lu}{6,}/gu)) only(m.index, m[0].length, (i) => (i < 8 ? 0.5 : 0.25));
  for (const m of text.matchAll(/\d{3,}/g)) only(m.index, m[0].length, () => 0.5);
  for (const m of plain.matchAll(GUESSED)) only(m.index, m[0].length, (i) => (i ? 0 : 1));
  for (let i = 1, from = 0; i <= text.length; i++) if (i === text.length || !isNext(text[i - 1], text[i])) { if (i - from > 2) only(from, i - from, (n) => (!n ? 1 : i - from > 3 ? 0 : 0.5)); from = i; }
  for (let i = 1; i + 4 <= text.length; i++) if (text.indexOf(text.slice(i, i + 4)) < i) only(i, 4, () => 0);
  return worth.reduce((sum, w) => sum + w, 0);
}
/** What is wrong with a new password, if anything. The backup file can be guessed at offline, for years. */
export function weakness(password: string): string {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A few random words work well.`;
  if (new Set(password.toLowerCase()).size < 6 || /^[\d\s!-/:-@[-`{-~]+$/.test(password) || strength(password) < 9) return "Too easy to guess. Try six random words.";
  return "";
}

/** A Falcon key encrypted under a password, and proved to open again before anyone relies on it. */
async function seal(secretKey: Uint8Array, publicKeyBytes: Uint8Array, password: string): Promise<Vault> {
  const address = falconAccount(publicKeyBytes).address.toBase58();
  const publicKey = toBase64(publicKeyBytes);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // A copy WebCrypto can take, cleared as soon as it has.
  const plain = Uint8Array.from(secretKey);
  let data: ArrayBuffer;
  try {
    data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(address, publicKey) }, await passwordKey(password, salt), plain);
  } finally {
    plain.fill(0);
  }
  const vault: Vault = {
    app: "quantum-wallet",
    version: 1,
    network: NETWORK.id,
    address,
    publicKey,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  };
  // Never hand over a wallet that can't be opened again.
  (await unlock(vault, password)).fill(0);
  return vault;
}

export async function createVault(password: string): Promise<Vault> {
  if (weakness(password)) throw new Error(weakness(password));
  const keys = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
  try {
    return await seal(keys.secretKey, keys.publicKey, password);
  } finally {
    keys.secretKey.fill(0);
  }
}

/**
 * The same key and address under a new password. A backup file saved before
 * still opens, with the old password, so a new one has to be saved.
 */
export async function changePassword(wallet: Stored, old: string, next: string) {
  if (weakness(next)) throw new Error(weakness(next));
  if (next === old) throw new Error("That's the password you have now.");
  const secret = await unlock(wallet, old);
  try {
    store({ ...wallet, ...(await seal(secret, fromBase64(wallet.publicKey, PUBLIC_LEN), next)), backedUp: false });
  } finally {
    secret.fill(0);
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
  // Proof that the key signs for this address, before anyone relies on it.
  const probe = crypto.getRandomValues(new Uint8Array(32));
  let matches = false;
  try {
    matches = falcon.verify(falcon.sign(probe, secret), probe, publicKey);
  } catch {}
  if (!matches) {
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
  if (value?.app !== "quantum-wallet" || value.version !== 1 || value.network !== NETWORK.id) {
    throw new Error("This isn't a Talon backup file.");
  }
  const { address, publicKey, salt, iv, data } = value;
  if ([address, publicKey, salt, iv, data].some((field) => typeof field !== "string")) {
    throw new Error("This backup file is incomplete.");
  }
  // Every field the right size before any password work: a damaged file says so at once.
  try {
    if (!isAddress(address)) throw new Error();
    fromBase64(publicKey, PUBLIC_LEN), fromBase64(salt, 16), fromBase64(iv, 12), fromBase64(data, SECRET_LEN + 16);
  } catch {
    throw new Error("This backup file is damaged.");
  }
  return { app: "quantum-wallet", version: 1, network: NETWORK.id, address, publicKey, salt, iv, data };
}

export const backupText = ({ app, version, network, address, publicKey, salt, iv, data }: Vault) =>
  JSON.stringify({ app, version, network, address, publicKey, salt, iv, data }, null, 2);

// ── This device ──────────────────────────────────────────────────────
//
// The wallet in use is kept where it always was, and any others beside it.

export type Stored = Vault & { backedUp: boolean; name?: string };
const OTHERS = "quantum-wallet/others", UNREAD = "quantum-wallet/unread";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function parseStored(value: any): Stored | null {
  try {
    return { ...parseBackup(JSON.stringify(value)), backedUp: value.backedUp === true, ...(typeof value.name === "string" && { name: value.name.slice(0, 24) }) };
  } catch {
    return null;
  }
}

let cache: { text: string | null; value: Stored | null } = { text: null, value: null };
export function readStored(): Stored | null {
  const text = localStorage.getItem(STORAGE_KEY);
  if (text !== cache.text) {
    let value: Stored | null = null;
    try {
      value = text ? parseStored(JSON.parse(text)) : null;
    } catch {}
    cache = { text, value };
  }
  return cache.value;
}

let othersCache: { key: string | null; value: Stored[] } = { key: null, value: [] };
function readOthers(): Stored[] {
  const text = localStorage.getItem(OTHERS);
  if (text !== othersCache.key) {
    let value: Stored[] = [];
    try {
      const list = JSON.parse(text ?? "[]");
      if (Array.isArray(list)) value = list.map(parseStored).filter((w): w is Stored => w !== null);
    } catch {}
    othersCache = { key: text, value };
  }
  return othersCache.value;
}

let listCache: { active: Stored | null; others: Stored[]; value: Stored[] } = { active: null, others: [], value: [] };
/** Every wallet on this device, the one in use first, each with a name. */
export function readWallets(): Stored[] {
  const active = readStored(), others = readOthers();
  if (active !== listCache.active || others !== listCache.others) {
    const value = (active ? [active, ...others.filter((w) => w.address !== active.address)] : others).map((w, i) => ({ ...w, name: w.name ?? `Wallet ${i + 1}` }));
    listCache = { active, others, value };
  }
  return listCache.value;
}

/** Asks the browser not to clear any of this when space runs low. One that sees Talon used often agrees, without asking anyone. */
export const askToKeep = () => void navigator.storage?.persist?.().catch(() => {});

/** What is stored here and can't be read: damaged, or written by a later version of Talon. It may hold the only copy of a key, so it is put aside before anything is written over it. */
function putAside() {
  const list = (text: string | null): unknown[] | null => { try { const value = JSON.parse(text ?? "[]"); return Array.isArray(value) ? value : null; } catch { return null; } };
  const active = localStorage.getItem(STORAGE_KEY), others = localStorage.getItem(OTHERS), rest = list(others);
  const unread = [...(active && !readStored() ? [active] : []), ...(rest ? rest.filter((w) => !parseStored(w)).map((w) => JSON.stringify(w)) : [others!])];
  if (unread.length) localStorage.setItem(UNREAD, JSON.stringify([...new Set([...(list(localStorage.getItem(UNREAD)) ?? []), ...unread])]));
}

/**
 * The app can be stopped between any two of these lines, and a key may exist
 * nowhere else. So every wallet is beside the one in use first, that one too.
 * It may be there twice for a moment, and never be missing. Reading skips the copy.
 */
function save(active: Stored | null, others: Stored[]) {
  putAside();
  if (active) {
    localStorage.setItem(OTHERS, JSON.stringify([active, ...others]));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(active));
  } else localStorage.removeItem(STORAGE_KEY);
  if (others.length) localStorage.setItem(OTHERS, JSON.stringify(others));
  else localStorage.removeItem(OTHERS);
  askToKeep();
  notify();
}
/** A name not taken yet. */
const freeName = (taken: Stored[]) => {
  for (let n = taken.length + 1; ; n++) if (!taken.some((w) => w.name === `Wallet ${n}`)) return `Wallet ${n}`;
};

/** Saves the wallet in use, as it changes (a tested backup, say). */
export function store(vault: Stored) {
  const current = readStored();
  if (current && current.address !== vault.address) {
    // Another tab made one meanwhile. Replacing it could lose its only key.
    throw new Error("There is already a wallet on this device. Reload the page.");
  }
  markUnlocked(); // First: saving makes the app look again at whether it is locked.
  save({ ...vault, name: vault.name ?? current?.name ?? freeName(readWallets()) }, readOthers().filter((w) => w.address !== vault.address));
}

/** Adds a wallet and starts using it. One already here is used instead. */
export function addWallet(vault: Stored) {
  const all = readWallets(), known = all.find((w) => w.address === vault.address);
  const next = known ? { ...known, backedUp: known.backedUp || vault.backedUp } : { ...vault, name: vault.name ?? freeName(all) };
  markUnlocked(); // First, as above: someone who just made a wallet mustn't meet the lock screen.
  save(next, all.filter((w) => w.address !== vault.address));
}

export function switchWallet(address: string) {
  const all = readWallets(), next = all.find((w) => w.address === address);
  if (next) save(next, all.filter((w) => w.address !== address));
}

export function renameWallet(address: string, name: string) {
  const clean = name.trim().slice(0, 24);
  if (!clean) throw new Error("Give it a name.");
  const all = readWallets().map((w) => (w.address === address ? { ...w, name: clean } : w));
  save(all[0] ?? null, all.slice(1));
}

/** Removes a wallet's key from this device, its fingerprint copy, and what was last seen of it. */
export function removeWallet(address: string) {
  const all = readWallets().filter((w) => w.address !== address);
  forget(address);
  localStorage.removeItem(`quantum-wallet/passkey/${address}`); // lib/passkey.ts
  if (JSON.parse(localStorage.getItem("quantum-wallet/passkey") ?? "null")?.address === address) localStorage.removeItem("quantum-wallet/passkey");
  save(all[0] ?? null, all.slice(1));
}

// ── App lock ─────────────────────────────────────────────────────────
//
// Keeps the app's screens from whoever picks up an unlocked phone. It guards
// nothing on chain: every signature needs the key, opened as before.

const LOCK = "quantum-wallet/lock", SEEN = "quantum-wallet/seen", SHUT = "shut";
/** Seconds without use before the app locks. 0: never. */
export const lockAfter = () => {
  const value = Number(localStorage.getItem(LOCK) ?? 300);
  return Number.isFinite(value) && value >= 0 ? value : 300;
};
export const setLockAfter = (seconds: number) => { localStorage.setItem(LOCK, String(seconds)); notify(); };
/** In this tab only: a new tab, or the app opened again, starts locked. */
export const markUnlocked = () => sessionStorage.setItem(SEEN, String(Date.now()));
/** Locks at once, even for someone who turned the timer off. */
export const lockNow = () => { sessionStorage.setItem(SEEN, SHUT); notify(); };
export function isLocked() {
  const seconds = lockAfter(), seen = sessionStorage.getItem(SEEN);
  return seen === SHUT || (seconds > 0 && Date.now() - Number(seen ?? 0) > seconds * 1000);
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
