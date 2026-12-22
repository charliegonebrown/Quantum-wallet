"use client";
/**
 * The last thing each screen saw, so it opens with that instead of a blank,
 * and still shows something without a connection. Only what the chain already
 * shows everyone; never a key. `useLive` replaces it as soon as Solana answers.
 */
const KEY = "talon/seen/1/";
type Kept = { at: number; value: unknown };
const memory = new Map<string, Kept>();

export function recall<T>(key: string): { at: number; value: T } | undefined {
  if (!memory.has(key)) {
    try {
      const text = localStorage.getItem(KEY + key);
      if (text) memory.set(key, JSON.parse(text, (_, v) => (v && typeof v === "object" && typeof v.$big === "string" ? BigInt(v.$big) : v)));
    } catch {}
  }
  return memory.get(key) as { at: number; value: T } | undefined;
}
export function remember(key: string, value: unknown) {
  const kept = { at: Date.now(), value };
  memory.set(key, kept);
  // Full or refused storage only means a blank next time.
  try { localStorage.setItem(KEY + key, JSON.stringify(kept, (_, v) => (typeof v === "bigint" ? { $big: String(v) } : v instanceof Uint8Array ? null : v))); } catch {}
}
/** Everything kept about a wallet that is leaving this device. */
export function forget(address: string) {
  for (const key of [...memory.keys()]) if (key.endsWith(address)) memory.delete(key);
  for (const key of Object.keys(localStorage)) if (key.startsWith(KEY) && key.endsWith(address)) localStorage.removeItem(key);
}
