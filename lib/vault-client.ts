"use client";
/** Vaults, for the screens: finding one, acting on it, and its recovery file. */
import { useCallback } from "react";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { ACCOUNT_SIZE } from "./account";
import { findVaults, expirySlot, rentFor, waitFor, walletState, type FoundVault } from "./chain";
import { fromBase64, toBase64 } from "./encoding";
import { VAULT_SIZE } from "./guard";
import { backupText, createVault, parseBackup, unlock, type Stored, type Vault } from "./vault";
import { prepareVault, program, type VaultOp } from "./vault-ops";
import { deliver, relay, sol, useLive } from "./wallet";
import { PublicKey } from "@solana/web3.js";

export type { FoundVault } from "./chain";
export function useVaults(address: string) {
  const load = useCallback(() => findVaults(address), [address]);
  return useLive<FoundVault[]>(load, 20, `vaults/${address}`);
}

/** A key that signs: what it is, and how to open it. */
type KeyHolder = { vault: Vault; open: () => Promise<Uint8Array> };

/** Signs `op` with each key and sends it. Returns once the chain has confirmed it. */
export async function actOnVault(op: VaultOp, holders: KeyHolder[]) {
  const [validUntil, { payer }, states] = await Promise.all([
    expirySlot(),
    relay<{ payer: string }>(),
    Promise.all(holders.map(({ vault }) => walletState(vault.address))),
  ]);
  const signers = holders.map(({ vault }, i) => {
    const { nonce } = states[i];
    if (!nonce) throw new Error("A key this needs isn't activated on Solana yet.");
    return { publicKey: fromBase64(vault.publicKey, 897), nonce };
  });
  const prepared = prepareVault(op, signers, validUntil, payer);
  const signatures: string[] = [];
  for (const [i, { open }] of holders.entries()) {
    const secret = await open();
    try {
      signatures.push(toBase64(falcon.sign(prepared.messages[i], secret)));
    } finally {
      secret.fill(0);
    }
  }
  const id = await deliver(
    {
      action: "vault",
      feePayer: payer,
      op,
      validUntil: validUntil.toString(),
      signers: signers.map((s, i) => ({ publicKey: holders[i].vault.publicKey, nonce: toBase64(s.nonce), falconSignature: signatures[i] })),
    },
    holders[0].vault.address,
    prepared.digest
  );
  await settled(id);
}

async function settled(id: string | null) {
  const result = id ? await waitFor(id) : "confirmed";
  if (result === "failed") throw new Error("Solana refused this. Nothing changed.");
  if (result === "unknown") throw new Error("Devnet is slow to confirm. Check the vault again in a minute.");
}

/** Does what has waited. It needs no signature: the owner signed when they asked. */
export async function finishWaiting(vault: string, to: string, id: bigint) {
  const { signature } = await relay<{ signature: string }>({ action: "vault-execute", vault, to, id: id.toString() });
  await settled(signature);
}

// ── The recovery key ─────────────────────────────────────────────────

/** A recovery key and the vault it is for. The key inside is encrypted, as a backup is. */
export type Recovery = { vault: string; key: Vault };

export async function createRecovery(wallet: Stored, password: string): Promise<Recovery> {
  return { vault: program.address(new PublicKey(wallet.address)).toBase58(), key: await createVault(password) };
}
export const recoveryText = ({ vault, key }: Recovery) =>
  JSON.stringify({ app: "talon-recovery", version: 1, network: "devnet", vault, key: JSON.parse(backupText(key)) }, null, 2);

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
  await settled(signature);
}
