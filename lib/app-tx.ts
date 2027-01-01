/**
 * Transactions that other apps ask for. Unlike everything else Talon sends,
 * these are instructions someone else wrote, so the browser and the relayer
 * both check them here, the same way, before anyone signs:
 *
 * - Only this wallet may sign them. The relayer's key may not appear at all, so
 *   it pays the fee and nothing else. And the wallet's second address, which
 *   Solana's own programs take deposits from, signs for those only.
 * - Nothing that could take the wallet away: no Vector, Falcon verifier, vault or
 *   stake program calls, no program upgrades, no handing over of accounts. Nor may
 *   any of those programs be passed to another, which could then call it as this wallet.
 * - Limits on size, so the relayer can't be made to send something huge.
 *
 * What it would do to the wallet is shown from Solana's own simulation before
 * anything is signed (effects.ts). But a program that a site brings along can do
 * one thing in a simulation and another when it counts. So what was shown is
 * signed too, as the transaction's last instructions (Limits): if the wallet
 * isn't left with what it was told, Solana undoes all of it.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { FALCON512, NETWORK_FEE, PROGRAM_ID, falconAccount, isAddress, prepareSigned } from "./account";
import { SYSTEM, TOKEN, TOKEN_2022 } from "./effects";
import { toBase64 } from "./encoding";
import { GUARD } from "./guard";
import { MEMOS } from "./sign-in";
import { createWithdrawInstruction } from "./vector/index";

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
/** Programs that always do what an instruction says, whoever looks. */
const PLAIN = new Set([SYSTEM, TOKEN, TOKEN_2022, "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", ...MEMOS]);
/** Programs that keep what people own in a form that names nobody, so that no account shows it. */
const UNSEEN: Record<string, string> = { BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY: "compressed NFTs" };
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
  // What is at the second address is only passing through, and nothing at the end checks it.
  if (!PLAIN.has(program) && ix.keys.some((k) => k.isSigner && k.pubkey.toBase58() !== address)) return "It uses an address of your wallet that is only for deposits.";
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

/**
 * What Solana says an app's transaction does to the wallet. `left` is the SOL it could still spend after it,
 * `held` its token accounts that the transaction can reach, and `allows` who may spend its tokens from then on.
 */
export type AppChanges = {
  sol: string;
  left: string;
  tokens: { mint: string; change: string; decimals: number }[];
  held: { account: string; mint: string; program: string; decimals: number; before: string; after: string; frozen: boolean; spender: Spender; unclosable: boolean }[];
  allows: { mint: string; to: string; amount: string; decimals: number }[];
  warnings: string[];
};

/** Who may spend from a token account without its owner, and how much. */
type Spender = { to: string; amount: string } | null;
/** What the wallet must be left with. `spender` is the only one who may spend from that account besides it. With `unclosable`, nobody else may close it. */
export type Limits = {
  sol: string;
  tokens: { account: string; mint: string; program: string; decimals: number; least: string; spender: Spender; unclosable: boolean }[];
};
/** Prices move a little between looking and sending. What goes may be a twentieth more than shown, and what comes a twentieth less. */
const SLACK = 20n;
const least = (after: bigint, change: bigint) => { const value = after - (change < 0n ? -change : change) / SLACK; return String(value > 0n ? value : 0n); };
export const limitsOf = ({ sol, left, held }: AppChanges): Limits => ({
  sol: least(BigInt(left), BigInt(sol) + NETWORK_FEE),
  // The Token program does nothing with a frozen account, so nothing can be asked of it there.
  tokens: held.filter((t) => !t.frozen).map(({ account, mint, program, decimals, before, after, spender, unclosable }) => ({ account, mint, program, decimals, least: least(BigInt(after), BigInt(after) - BigInt(before)), spender, unclosable })),
});

/** The limits in a request, with nothing else in them. Throws if they aren't. */
export function readLimits(raw: unknown): Limits {
  const bad = () => new Error("Bad limits."), amount = (v: unknown) => { if (typeof v !== "string" || !/^\d{1,20}$/.test(v) || BigInt(v) >> 64n) throw bad(); return v; };
  const { sol, tokens } = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(tokens) || tokens.length > 40) throw bad();
  return {
    sol: amount(sol),
    tokens: tokens.map((t: any) => {
      if (![t?.account, t?.mint].every((a) => typeof a === "string" && isAddress(a)) || ![TOKEN, TOKEN_2022].includes(t.program) || !Number.isInteger(t.decimals) || t.decimals < 0 || t.decimals > 255 || typeof t.unclosable !== "boolean" || t.spender === undefined || (t.spender && !(typeof t.spender.to === "string" && isAddress(t.spender.to)))) throw bad();
      return { account: t.account, mint: t.mint, program: t.program, decimals: t.decimals, least: amount(t.least), spender: t.spender ? { to: t.spender.to, amount: amount(t.spender.amount) } : null, unclosable: t.unclosable };
    }),
  };
}

/** The limits as instructions. Each is something that only the wallet can do, and that fails if its account isn't as it must be. */
function holdTo(me: PublicKey, { sol, tokens }: Limits): TransactionInstruction[] {
  const owner = { pubkey: me, isSigner: true, isWritable: false };
  return [
    // From the wallet to itself, which moves nothing, but needs so much to be there.
    createWithdrawInstruction(me, me, BigInt(sol)),
    ...tokens.flatMap((t) => {
      const account = { pubkey: new PublicKey(t.account), isSigner: false, isWritable: true }, mint = { pubkey: new PublicKey(t.mint), isSigner: false, isWritable: false };
      const token = (data: number[], ...keys: TransactionInstruction["keys"]) => new TransactionInstruction({ programId: new PublicKey(t.program), keys, data: Buffer.from(data) });
      const u64 = (value: string) => { const bytes = new Uint8Array(8); new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true); return bytes; }, amount = u64(t.least);
      return [
        // Approve, or Revoke: whoever else was let in meanwhile is out again, and the one who was shown may spend what was shown.
        t.spender ? token([4, ...u64(t.spender.amount)], account, { pubkey: new PublicKey(t.spender.to), isSigner: false, isWritable: false }, owner) : token([5], account, owner),
        ...(t.unclosable ? [token([6, 3, 0], account, owner)] : []), // SetAuthority: nobody else may close it. Fails if somebody else may by now.
        t.program === TOKEN ? token([3, ...amount], account, account, owner) : token([12, ...amount, t.decimals], account, mint, account, owner), // Transfer, to itself.
      ];
    }),
  ];
}

/** What the instructions could do that no account would show. */
export const unseen = (instructions: TransactionInstruction[]) =>
  [...new Set(instructions.flatMap((ix) => [ix.programId, ...ix.keys.map((k) => k.pubkey)]).flatMap((a) => UNSEEN[a.toBase58()] ?? []))].map((what) => `It could move ${what} of yours, which Talon can't show.`);

/** Whether it does worse now than what its owner has read: more goes, less comes, someone else is let in, or there is more to say. */
export function isWorse(now: AppChanges, read: AppChanges): boolean {
  const was = new Map(read.tokens.map((t) => [t.mint, BigInt(t.change)])), is = new Map(now.tokens.map((t) => [t.mint, BigInt(t.change)]));
  const less = (after: bigint, before: bigint) => after < before - (before < 0n ? -before : before) / SLACK;
  return less(BigInt(now.sol) + NETWORK_FEE, BigInt(read.sol) + NETWORK_FEE)
    || [...new Set([...was.keys(), ...is.keys()])].some((mint) => less(is.get(mint) ?? 0n, was.get(mint) ?? 0n))
    || now.allows.some((a) => !read.allows.some((b) => a.mint === b.mint && a.to === b.to && BigInt(a.amount) <= BigInt(b.amount)))
    || now.warnings.some((w) => !read.warnings.includes(w));
}

/** The app's instructions, with the network fee repaid first, as for everything else the wallet signs, and then what must be left. */
export function prepareApp(p: { publicKey: Uint8Array; nonce: Uint8Array; validUntil: bigint; feePayer: string; instructions: TransactionInstruction[]; limits: Limits }) {
  const account = falconAccount(p.publicKey);
  return prepareSigned({ signers: [{ account, nonce: p.nonce }], feePayer: p.feePayer, validUntil: p.validUntil, instructions: [...p.instructions, ...holdTo(account.address, p.limits)], repaidBy: account });
}
