"use client";
/** Tokens hidden from the wallet, on this device. Spam is sent to everyone. */
import { useSyncExternalStore } from "react";
const KEY = "quantum-wallet/hidden";
const listeners = new Set<() => void>();
const none: string[] = [];
let cache: { text: string | null; value: string[] } = { text: null, value: none };
function read() {
  const text = localStorage.getItem(KEY);
  if (text !== cache.text) {
    let value = none;
    try { const list = JSON.parse(text ?? "[]"); if (Array.isArray(list)) value = list.filter((m) => typeof m === "string"); } catch {}
    cache = { text, value };
  }
  return cache.value;
}
export const useHidden = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, read, () => none);
export function setHidden(mint: string, hidden: boolean) {
  localStorage.setItem(KEY, JSON.stringify(hidden ? [...new Set([...read(), mint])] : read().filter((m) => m !== mint)));
  listeners.forEach((l) => l());
}
