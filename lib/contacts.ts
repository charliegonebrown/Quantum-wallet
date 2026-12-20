"use client";
/** Names for addresses, on this device only. */
import { useSyncExternalStore } from "react";

export type Contact = { name: string; address: string };
const KEY = "quantum-wallet/contacts";
const listeners = new Set<() => void>();
const none: Contact[] = [];
let cache: { text: string | null; value: Contact[] } = { text: null, value: none };

function read(): Contact[] {
  const text = localStorage.getItem(KEY);
  if (text !== cache.text) {
    let value = none;
    try {
      const list = JSON.parse(text ?? "[]");
      if (Array.isArray(list)) value = list.filter((c) => typeof c?.name === "string" && typeof c?.address === "string");
    } catch {}
    cache = { text, value };
  }
  return cache.value;
}
function write(list: Contact[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  listeners.forEach((listener) => listener());
}
export const useContacts = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      window.addEventListener("storage", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
      };
    },
    read,
    () => none
  );

export function saveContact(name: string, address: string) {
  const clean = name.trim().slice(0, 30);
  if (!clean) throw new Error("Give this contact a name.");
  if (read().some((c) => c.name.toLowerCase() === clean.toLowerCase() && c.address !== address)) {
    throw new Error("You already have a contact with that name.");
  }
  write([...read().filter((c) => c.address !== address), { name: clean, address }].sort((a, b) => a.name.localeCompare(b.name)));
}
export const removeContact = (address: string) => write(read().filter((c) => c.address !== address));

/**
 * A contact this address could be mistaken for: the same start or end, but not
 * the same. Scammers make such addresses and hope you copy them from your history.
 */
export const lookalike = (address: string, contacts: Contact[]) =>
  contacts.some((c) => c.address === address)
    ? undefined
    : contacts.find((c) => c.address.slice(0, 4) === address.slice(0, 4) || c.address.slice(-4) === address.slice(-4));
