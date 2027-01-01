/**
 * Transactions that other apps ask for. Unlike everything else Talon sends,
 * these are instructions someone else wrote, so the browser and the relayer
 * both check them here, the same way, before anyone signs:
 *
 * - Only this wallet may sign them, as its address or its system address.
 *   The relayer's key may not appear at all, so it pays the fee and nothing else.
 * - Nothing that could take the wallet away: no Vector, Falcon verifier, vault or
 *   stake program calls, no program upgrades, no handing over of accounts. Nor may
 *   any of those programs be passed to another, which could then call it as this wallet.
 * - Limits on size, so the relayer can't be made to send something huge.
 *
 * What it would do to the wallet is shown from Solana's own simulation before
 * the owner approves (effects.ts), and the Falcon signature covers every instruction.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { FALCON512, PROGRAM_ID, falconAccount, prepareSigned } from "./account";
import { SYSTEM, TOKEN, TOKEN_2022 } from "./effects";
import { toBase64 } from "./encoding";
import { GUARD } from "./guard";

type AppIx = { programId: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };

export const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const FORBIDDEN: Record<string, string> = {
  [PROGRAM_ID.toBase58()]: "It tries to change your wallet's key.",
  [FALCON512.toBase58()]: "It calls the Falcon verifier directly.",
  [GUARD.toBase58()]: "It tries to change your vault. Use the Vault screen for that.",
  Stake11111111111111111111111111111111111111: "It tries to change your staked SOL. Use the Stake screen for that.",
  BPFLoaderUpgradeab1e11111111111111111111111: "It tries to change a program.",
  BPFLoader2111111111111111111111111111111111: "It tries to change a program.",
  BPFLoader1111111111111111111111111111111111: "It tries to change a program.",
  LoaderV411111111111111111111111111111111111: "It tries to change a program.",
  [COMPUTE_BUDGET]: "It sets its own fees.",
};
const MAX_IXS = 12, MAX_KEYS = 32, MAX_DATA = 3000;

export const encodeIx = (ix: TransactionInstruction): AppIx => ({
  programId: ix.programId.toBase58(),
  keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: toBase64(ix.data),
});

/** Why Talon won't sign an instruction, or null. */
export function refusal(ix: TransactionInstruction, mine: Set<string>, relayer: string, address: string): string | null {
  const program = ix.programId.toBase58();
  // One Vector instruction is fine: paying SOL out of this wallet, which is how an app's SOL transfer is done.
  const withdrawal = program === PROGRAM_ID.toBase58() && ix.data.length === 9 && ix.data[0] === 3 && ix.keys.length === 2 && ix.keys[0].pubkey.toBase58() === address && ix.keys[0].isSigner && !ix.keys[1].isSigner;
  if (FORBIDDEN[program] && !withdrawal) return FORBIDDEN[program];
  const passed = ix.keys.find((k) => FORBIDDEN[k.pubkey.toBase58()]);
  if (passed) return FORBIDDEN[passed.pubkey.toBase58()];
  if (program === relayer || ix.keys.some((k) => k.pubkey.toBase58() === relayer)) return "It uses Talon's fee payer.";
  const other = ix.keys.find((k) => k.isSigner && !mine.has(k.pubkey.toBase58()));
  if (other) return "It needs a signature from another key as well. Talon can't do that yet.";
  const signs = ix.keys.some((k) => k.isSigner && mine.has(k.pubkey.toBase58()));
  const kind = ix.data.length >= 4 ? new DataView(ix.data.buffer, ix.data.byteOffset).getUint32(0, true) : -1;
  // Assign and Allocate (with or without a seed) hand an account to a program.
  if (program === SYSTEM && signs && [1, 8, 9, 10].includes(kind)) return "It tries to hand one of your accounts to a program.";
  if (program === TOKEN || program === TOKEN_2022) {
    if (ix.data[0] === 6) return "It tries to hand over control of a token account or token.";
    // The deposit in a token account goes with it.
    if (ix.data[0] === 9 && signs && !mine.has(ix.keys[1]?.pubkey.toBase58())) return "It tries to close one of your token accounts and give its deposit away.";
  }
  return null;
}

/** The instructions in a request, checked. Throws a plain sentence. */
export function readAppIxs(raw: unknown, publicKey: Uint8Array, relayer: string): TransactionInstruction[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_IXS) throw new Error("Bad instructions.");
  const account = falconAccount(publicKey);
  const mine = new Set([account.address.toBase58(), account.systemAddress.toBase58()]);
  let size = 0;
  return raw.map((r: any) => {
    if (typeof r?.programId !== "string" || !Array.isArray(r.keys) || r.keys.length > MAX_KEYS || typeof r.data !== "string") throw new Error("Bad instructions.");
    if (r.data.length > 4 * Math.ceil(MAX_DATA / 3)) throw new Error("This transaction is too large.");
    let data: Uint8Array;
    try { data = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)); } catch { throw new Error("Bad instructions."); }
    size += data.length + r.keys.length * 34;
    if (size > MAX_DATA) throw new Error("This transaction is too large.");
    const ix = new TransactionInstruction({
      programId: new PublicKey(r.programId),
      keys: r.keys.map((k: any) => {
        if (typeof k?.pubkey !== "string" || typeof k.isSigner !== "boolean" || typeof k.isWritable !== "boolean") throw new Error("Bad instructions.");
        return { pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable };
      }),
      data: Buffer.from(data),
    });
    const why = refusal(ix, mine, relayer, account.address.toBase58());
    if (why) throw new Error(`Talon won't sign this. ${why}`);
    return ix;
  });
}

/** The app's instructions, with the network fee repaid first, as for everything else the wallet signs. */
export function prepareApp(p: { publicKey: Uint8Array; nonce: Uint8Array; validUntil: bigint; feePayer: string; instructions: TransactionInstruction[] }) {
  const account = falconAccount(p.publicKey);
  return prepareSigned({ signers: [{ account, nonce: p.nonce }], feePayer: p.feePayer, validUntil: p.validUntil, instructions: p.instructions, repaidBy: account });
}

/** What Solana says an app's transaction does to the wallet. `allows`: who may spend its tokens from then on. */
export type AppChanges = {
  sol: string;
  tokens: { mint: string; change: string; decimals: number }[];
  allows: { mint: string; to: string; amount: string; decimals: number }[];
  warnings: string[];
};
