/**
 * Signing in to a site with a note on Solana. What the note says is in
 * public/sign-in.mjs, the same file that sites check it with. Here is what only
 * Talon needs: telling such a note from others, and which site it was for,
 * remembered on this device alone, because the note itself doesn't say.
 */
export { noteFor } from "@/public/sign-in.mjs";

export const MEMOS = new Set(["MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo"]);
/** Notes that only Talon writes. A site that asks for one wants to sign its visitor in somewhere else. */
export const isSignIn = (note: string) => /^\s*talon sign-in\b/i.test(note);
/** How many sign-in notes a transaction wrote, by what the memo program said. */
export const signInsIn = (logs: string[]) => logs.filter((line) => isSignIn(/^Program log: Memo \(len \d+\): "(.*)/s.exec(line)?.[1] ?? "")).length;
/** The site that a sign-in message in the usual wording is for, or null. */
export const signInDomain = (note: string) => /(\S+) wants you to sign in/i.exec(note)?.[1].toLowerCase() ?? null;
/** A code from a site: long enough that nobody can guess it. */
export const isNonce = (nonce: unknown): nonce is string => typeof nonce === "string" && /^[\x21-\x7e]{16,200}$/.test(nonce);

const KEY = "quantum-wallet/sign-ins";
type Past = [signature: string, host: string];
const past = (): Past[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
export const rememberSignIn = (signature: string, host: string) => { try { localStorage.setItem(KEY, JSON.stringify([[signature, host], ...past()].slice(0, 100))); } catch {} };
export const signedInTo = (signature: string) => (typeof localStorage === "undefined" ? undefined : past().find(([s]) => s === signature)?.[1]);
