/**
 * The key on a device and in its backup file (lib/vault.ts): files that are
 * damaged or swapped, an app that is stopped halfway through saving, a full
 * device, a new one, and passwords. No browser or Solana needed. Run with bun.
 */
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";

/** A browser's storage that can be made to stop: after so many writes, nothing is kept any more, or it says it is full. */
class Store {
  kept = new Map<string, string>(); left = Infinity; full = false;
  private write(work: () => void) { if (this.left <= 0) { if (this.full) throw new Error("QuotaExceededError"); return; } this.left--; work(); }
  getItem(k: string) { return this.kept.get(k) ?? null; }
  setItem(k: string, v: string) { this.write(() => this.kept.set(k, String(v))); }
  removeItem(k: string) { this.write(() => this.kept.delete(k)); }
}
let device = new Store();
Object.defineProperty(globalThis, "localStorage", { get: () => device, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: new Store(), configurable: true });
const { addWallet, backupText, changePassword, createVault, parseBackup, readWallets, removeWallet, renameWallet, store, switchWallet, unlock, weakness } = await import("../lib/vault");
const { createRecovery, openRecovery, recoveryText } = await import("../lib/vault-client");

let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };
const fails = async (work: () => unknown, why: RegExp) => { try { await work(); return false; } catch (e) { if (!why.test((e as Error).message)) throw new Error(`FAILED: expected ${why}, got: ${(e as Error).message}`); return true; } };
const PASSWORD = "correct-horse-devnet-9", OTHER = "another horse of 9 stables";

// A backup file, and a phone that never saw it.
const a = { ...(await createVault(PASSWORD)), backedUp: true }, b = { ...(await createVault(PASSWORD)), backedUp: false }, c = { ...(await createVault(PASSWORD)), backedUp: false };
const file = backupText(a), opened = parseBackup(file), secret = await unlock(opened, PASSWORD), message = new TextEncoder().encode("hello");
check(falcon.verify(falcon.sign(message, secret), message, Uint8Array.from(atob(a.publicKey), (x) => x.charCodeAt(0))) && opened.address === a.address, "a backup file opens on a new device, as the same wallet");
check(await fails(() => unlock(opened, `${PASSWORD} `), /Wrong password/), "but not with another password");

// Damage: cut off anywhere, or any field changed.
for (let at = 0; at < file.length; at += 7) check(await fails(() => parseBackup(file.slice(0, at)), /isn't a Talon backup|incomplete|damaged/), "a file that was cut off");
const fields = JSON.parse(file);
for (const name of ["app", "version", "network", "address", "publicKey", "salt", "iv", "data"]) {
  const { [name]: _, ...without } = fields;
  check(await fails(() => parseBackup(JSON.stringify(without)), /isn't a Talon backup|incomplete/), `a file without its ${name}`);
}
for (const network of ["mainnet-beta", "testnet", ""]) check(await fails(() => parseBackup(JSON.stringify({ ...fields, network })), /isn't a Talon backup/), "a file for another Solana");
const flip = (text: string, at: number) => { const bytes = Uint8Array.from(atob(text), (x) => x.charCodeAt(0)); bytes[at] ^= 1; return btoa(String.fromCharCode(...bytes)); };
for (const [name, at] of [["salt", 0], ["iv", 11], ["data", 0], ["data", 700], ["data", 1296], ["publicKey", 5], ["publicKey", 896]] as const) {
  check(await fails(async () => unlock(parseBackup(JSON.stringify({ ...fields, [name]: flip(fields[name], at) })), PASSWORD), /Wrong password|damaged|doesn't match/), `one bit of its ${name} changed`);
}
for (const swapped of [{ address: b.address }, { publicKey: b.publicKey }, { address: b.address, publicKey: b.publicKey }, { data: b.data, iv: b.iv, salt: b.salt }]) {
  check(await fails(async () => unlock(parseBackup(JSON.stringify({ ...fields, ...swapped })), PASSWORD), /Wrong password|damaged/), "parts of another wallet's file in it");
}

// Stopped after any write, whatever was being done, and every key is still there. So it is on a device that is full.
const three = () => { device = new Store(); addWallet(a); addWallet(b); addWallet(c); return readWallets().map((w) => w.address); };
check(three().join() === [c, b, a].map((w) => w.address).join(), "three wallets, the newest in use");
const next = { ...c, ...(await createVault(OTHER)), address: c.address, publicKey: c.publicKey };
for (const [what, work, gone] of [
  ["switching", () => switchWallet(a.address)], ["naming", () => renameWallet(b.address, "Savings")], ["saving", () => store({ ...c, backedUp: true })], ["a new password", () => store(next)],
  ["adding one that is there", () => addWallet(b)], ["removing", () => removeWallet(b.address), b.address], ["removing the one in use", () => removeWallet(c.address), c.address],
] as [string, () => void, string?][]) {
  for (const full of [false, true]) for (let writes = 0; writes < 9; writes++) {
    const before = three();
    device.left = writes; device.full = full;
    try { work(); } catch (e) { if (!full) throw e; }
    const after = readWallets().map((w) => w.address);
    check(new Set(after).size === after.length, `${what}, stopped after ${writes} writes: no wallet twice`);
    for (const address of before) check(after.includes(address) || address === gone, `${what}, stopped after ${writes} writes${full ? " by a full device" : ""}: no wallet lost`);
  }
}
for (let writes = 0; writes < 9; writes++) {
  device = new Store(); addWallet(a); addWallet(b); device.left = writes;
  addWallet(c);
  const after = readWallets().map((w) => w.address);
  check(after.includes(a.address) && after.includes(b.address), "adding one never costs another");
}
three();
await changePassword(readWallets()[0], PASSWORD, OTHER);
(await unlock(readWallets()[0], OTHER)).fill(0);
check(readWallets().length === 3 && !readWallets()[0].backedUp && (await fails(() => unlock(readWallets()[0], PASSWORD), /Wrong password/)), "a new password takes the place of the old one, and asks for a new backup");
// Whatever else gets into the storage, the app still opens.
for (const junk of ["", "{", "null", "[]", "5", '"x"', "[null,1,{}]", "{\"app\":\"quantum-wallet\"}", file.slice(0, 900)]) {
  three(); device.kept.set("quantum-wallet/v1", junk); check(readWallets().length === 2, "a damaged record leaves the others");
  three(); device.kept.set("quantum-wallet/others", junk); check(readWallets().length === 1, "and damaged others leave the one in use");
}

// The recovery file of a vault.
device = new Store(); addWallet(a);
check(await fails(() => createRecovery(a, PASSWORD), /your wallet's password/), "a recovery file can't have the wallet's own password");
const recovery = await createRecovery(a, OTHER), text = recoveryText(recovery);
check((await openRecovery(text, OTHER)).key.address === recovery.key.address && recovery.key.address !== a.address, "with its own, it opens as a key of its own");
check((await fails(() => openRecovery(text, PASSWORD), /Wrong password/)) && (await fails(() => openRecovery(file, PASSWORD), /isn't a Talon recovery/)) && (await fails(() => parseBackup(text), /recovery file/)), "and neither file passes for the other");

// Passwords.
const { sixWords } = await import("../lib/words");
for (const weak of ["", "short", "elevenchars", "123456789012", "111111111111", "abcabcabcabc", "abcdefghijklmnop", "password1234", "Password123!", "P@ssw0rd2026!", "qwertyuiop12", "iloveyou12345", "Talonwallet2026", "charlie19990101", "2026-01-01-2027", "solana solana 1", "zyxwvutsrqponm", "aaaaaaaaaaaab", "letmein-letmein-1"]) check(weakness(weak) !== "", `"${weak}" is too weak`);
for (const good of [PASSWORD, OTHER, "x7Kp2mQ9vLt4", "orbit lens river maple tunnel cactus", "mangoes-by-the-third-gate", "Ẹ káàárọ̀ ẹ̀yin ará mi"]) check(weakness(good) === "", `"${good}" will do`);
const made = new Set(Array.from({ length: 2000 }, sixWords));
check(made.size === 2000 && [...made].every((w) => /^[a-z]+( [a-z]+){5}$/.test(w) && weakness(w) === ""), "six random words are always strong enough, and never the same");
console.log(`ok    the key survives damage, interruptions and full devices  (${checks} checks)`);
process.exit(0);
