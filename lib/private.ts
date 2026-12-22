"use client";
/** Balances hidden from the screen, on this device: for when someone is looking. */
import { useSyncExternalStore } from "react";
const KEY = "talon/private";
const listeners = new Set<() => void>();
const read = () => localStorage.getItem(KEY) === "1";
export const usePrivate = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, read, () => false);
export function setPrivate(on: boolean) {
  if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}
export const DOTS = "••••";
