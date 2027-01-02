"use client";
/** Vaults, for the screens: finding one, acting on it, and its recovery file. */
import { useCallback } from "react";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { ACCOUNT_SIZE } from "./account";
import { findVaults, expirySlot, rentFor, tokenAccountCost, waitFor, walletState, type FoundVault, type VaultToken } from "./chain";
import { fromBase64, toBase64 } from "./encoding";
import type { Condition } from "./expect";
import { POCKET_SIZE, VAULT_SIZE } from "./guard";
import { NETWORK } from "./network";
import { decimalsAre } from "./token";
import { backupText, createVault, parseBackup, unlock, type Stored, type Vault } from "./vault";
import { prepareVault, program, type Open, type VaultOp } from "./vault-ops";
import { deliver, outcome, relay, sol, stateToSign, useLive, type Signed } from "./wallet";
import { PublicKey } from "@solana/web3.js";

export type { FoundVault, VaultToken } from "./chain";
export function useVaults(address: string) {
  const load = useCallback(() => findVaults(address), [address]);
  // The number changes with what a vault looks like here, so an older copy is never read as a newer one.
  return useLive<FoundVault[]>(load, 20, `vaults/2/${address}`);
}

/** A key that signs: what it is, and how to open it. */
type KeyHolder = { vault: Vault; open: () => Promise<Uint8Array> };

/** Signs `op` with each key and sends it. Returns once the chain has confirmed it. `given` is what must be so for it to happen (lib/expect.ts). */
export async function actOnVault(op: VaultOp, holders: KeyHolder[], given: Condition[] = []) {
  const [validUntil, { payer }, states] = await Promise.all([
    expirySlot(),
    relay<{ payer: string }>(),
    Promise.all(holders.map(({ vault }) => stateToSign(vault.address))),
  ]);
  const signers = holders.map(({ vault }, i) => {
    const { nonce } = states[i];
    if (!nonce) throw new Error("A key this needs isn't activated on Solana yet.");
    return { publicKey: fromBase64(vault.publicKey, 897), nonce };
  });
  const prepared = prepareVault(op, signers, validUntil, payer, given);
  const signatures: string[] = [];
  for (const [i, { open }] of holders.entries()) {
    const secret = await open();
    try {
      signatures.push(toBase64(falcon.sign(prepared.messages[i], secret)));
    } finally {
      secret.fill(0);
    }
  }
  const { address } = holders[0].vault, signed: Signed = {
    digest: prepared.digest,
    body: {
      action: "vault",
      feePayer: payer,
      op,
      given,
      validUntil: validUntil.toString(),
      signers: signers.map((s, i) => ({ publicKey: holders[i].vault.publicKey, nonce: toBase64(s.nonce), falconSignature: signatures[i] })),
    },
  };
  settled(await outcome(await deliver(signed, address), signed, address));
}

function settled(result: "confirmed" | "failed" | "unknown") {
  if (result === "failed") throw new Error("Solana refused this. Nothing changed.");
  if (result === "unknown") throw new Error("Solana is slow to confirm. Check again in a minute.");
}

/** Does what has waited. It needs no signature: the owner signed when they asked. */
export async function finishWaiting(vault: FoundVault, token?: VaultToken) {
  const waiting = token ? token.pocket?.waiting : vault.waiting;
  if (!waiting) throw new Error("Nothing is waiting any more.");
  const to = waiting.kind === "transfer" ? waiting.to : vault.address;
  const { signature } = await relay<{ signature: string }>({
    action: "vault-execute", vault: vault.address, to, id: waiting.id.toString(),
    ...(token && { token: { mint: token.mint, owner: vault.owner, moves: waiting.kind === "transfer" } }),
  });
  settled(await waitFor(signature));
}

// ── Tokens ───────────────────────────────────────────────────────────

/** What must be opened first, from the owner's SOL: the token's pocket, and the receiver's account for it. */
async function toOpen(vault: FoundVault, token: VaultToken, to?: string): Promise<{ open: Open; rent: string }> {
  const [pocket, rent] = await Promise.all([token.pocket ? 0 : rentFor(POCKET_SIZE), to ? tokenAccountCost(to, token.mint) : 0]);
  const { maker } = vault;
  if (!maker) throw new Error("This vault is from before it could hold tokens. Open a new one for them.");
  const { sendable } = await walletState(vault.owner), total = pocket + rent;
  if (total > sendable) throw new Error(`This needs ${sol(total)} SOL in your wallet. Solana keeps it as a deposit.`);
  return { open: pocket ? { maker, rent: `${pocket}` } : null, rent: `${rent}` };
}

/** Sends a token out of the vault: now, or `later` as something that waits. */
export async function sendToken(vault: FoundVault, token: VaultToken, to: string, amount: bigint, later: boolean, holder: KeyHolder) {
  const { open, rent } = await toOpen(vault, token, to), common = { vault: vault.address, mint: token.mint, to, amount: amount.toString(), rent };
  await actOnVault(later ? { type: "requestToken", ...common, open } : { type: "spendToken", ...common }, [holder], decimalsAre(token.mint, token.decimals));
}
export async function limitToken(vault: FoundVault, token: VaultToken, limit: bigint, holder: KeyHolder) {
  const { open } = await toOpen(vault, token);
  await actOnVault({ type: "limitToken", vault: vault.address, mint: token.mint, limit: limit.toString(), open }, [holder], decimalsAre(token.mint, token.decimals));
}

// ── The recovery key ─────────────────────────────────────────────────

/** A recovery key and the vault it is for. The key inside is encrypted, as a backup is. */
export type Recovery = { vault: string; key: Vault };

export async function createRecovery(wallet: Stored, password: string): Promise<Recovery> {
  // It is there for when someone else has the wallet. Whoever learns its password mustn't have this one too.
  const same = await unlock(wallet, password).then((secret) => { secret.fill(0); return true; }, () => false);
  if (same) throw new Error("That's your wallet's password. Use a different one for this file.");
  return { vault: program.address(new PublicKey(wallet.address)).toBase58(), key: await createVault(password) };
}
export const recoveryText = ({ vault, key }: Recovery) =>
  JSON.stringify({ app: "talon-recovery", version: 1, network: NETWORK.id, vault, key: JSON.parse(backupText(key)) }, null, 2);

export async function openRecovery(text: string, password: string): Promise<Recovery> {
  let value: any = null;
  try {
    value = text.length < 10_000 ? JSON.parse(text) : null;
  } catch {}
  if (value?.app !== "talon-recovery" || value.version !== 1 || typeof value.vault !== "string") {
    throw new Error("This isn't a Talon recovery file.");
  }
  const key = parseBackup(JSON.stringify(value.key));
  (await unlock(key, password)).fill(0);
  return { vault: value.vault, key };
}

/** What a new vault costs: its own rent, and the recovery key's account. */
export const vaultCost = async () => {
  const [rent, deposit] = await Promise.all([rentFor(VAULT_SIZE), rentFor(ACCOUNT_SIZE)]);
  return { rent, deposit, total: rent + deposit };
};

export async function openVault(wallet: Stored, recovery: Recovery, limit: bigint, delay: number, open: KeyHolder["open"]) {
  const { rent, deposit, total } = await vaultCost();
  const { sendable: spendable } = await walletState(wallet.address);
  if (spendable < total) throw new Error(`Opening a vault needs ${sol(total)} SOL in your wallet.`);
  await actOnVault(
    { type: "create", recovery: recovery.key.address, limit: limit.toString(), delay, rent: `${rent}`, deposit: `${deposit}` },
    [{ vault: wallet, open }]
  );
  await activateRecovery(recovery.key);
}

/** The recovery key needs its account on chain before it can sign. Safe to repeat. */
export async function activateRecovery(key: Vault) {
  if ((await walletState(key.address)).active) return;
  const { signature } = await relay<{ signature: string | null }>({ action: "activate", publicKey: key.publicKey });
  settled(signature ? await waitFor(signature) : "confirmed");
}
