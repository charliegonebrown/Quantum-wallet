/**
 * Transactions that other apps ask for. Unlike everything else Talon sends,
 * these are instructions someone else wrote, so the browser and the relayer
 * both check them here, the same way, before anyone signs:
 *
 * - Only this wallet may sign them. The relayer's key may not appear at all, so
 *   it pays the fee and nothing else. And the wallet's second address, which
 *   Solana's own programs take deposits from, signs for those only.
 * - Nothing that could take the wallet away: no Vector, Falcon verifier, vault or
 *   stake program calls, no program upgrades, no votes about Talon's own programs, no handing
 *   over of accounts. Nor may any of those be passed to another program, which could then call it as this wallet.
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
import { BEYOND, LEFT_OPEN, SYSTEM, TOKEN, TOKEN_2022, WRAPPED, effects, isShared, ownerOf, stockIn, type State, type Watched } from "./effects";
import { toBase64 } from "./encoding";
import { holds, u64, type Condition } from "./expect";
import { GUARD } from "./guard";
import { NETWORK } from "./network";
import { MEMOS } from "./sign-in";
import { ATA_PROGRAM, KNOWN, closeTokenAccount, createTokenAccount, tokenAccount } from "./token";
import { createWithdrawInstruction } from "./vector/index";

type Account = ReturnType<typeof falconAccount>;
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
  // Whoever votes there has to name it, also through a program of their own.
  ...(NETWORK.council && { [NETWORK.council]: "It tries to vote on Talon's programs in your name. That is only done under Settings, Program updates." }),
};
/** Solana's own programs. They always do what an instruction says, whoever looks. Only Token-2022 may call one of a token's maker on the way (strangeIn). */
const PLAIN = new Set([SYSTEM, TOKEN, TOKEN_2022, ATA_PROGRAM.toBase58(), ...MEMOS]);
/** Where the Token programs look for the owner, in each instruction that an owner signs, and null in those that nobody does. Further on are the keys of an owner that is several people. */
const OWNER_AT: Record<number, number | null> = { 3: 2, 4: 2, 5: 1, 7: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 3, 13: 3, 14: 2, 15: 2, ...Object.fromEntries([0, 1, 2, 16, 17, 18, 19, 20, 21, 22, 23, 24].map((n) => [n, null])) };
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
  if (program !== SYSTEM && program !== ATA_PROGRAM.toBase58() && ix.keys.some((k) => k.isSigner && k.pubkey.toBase58() !== address)) return "It uses an address of your wallet that is only for deposits.";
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
    if (why) throw new Wont(why);
    return ix;
  });
}

/**
 * What Solana says an app's transaction does to the wallet. `left` is the SOL it could still spend after it,
 * `held` its token accounts that the transaction can reach, and `allows` who may spend its tokens from then on.
 * A program that Talon can't read could leave a token account of the wallet's open that wasn't shown, with somebody
 * let into it: `shut` has those, with the deposit for one. `strangers` are such programs that get its signature as well.
 */
export type AppChanges = {
  sol: string;
  left: string;
  tokens: { mint: string; change: string; decimals: number }[];
  held: { account: string; mint: string; program: string; decimals: number; before: string; after: string; locked: boolean; spender: Spender; unclosable: boolean }[];
  shut: Shut[];
  /** What the wallet had in each account of its own within reach when it was looked at: lamports, or tokens. */
  stock: Record<string, string>;
  allows: { mint: string; to: string; amount: string; decimals: number }[];
  strangers: string[];
  warnings: string[];
};
/** Who may spend from a token account without its owner, and how much. */
type Spender = { to: string; amount: string } | null;
type Shut = { mint: string; deposit: string };

/**
 * The programs that get the wallet's signature without Talon knowing all that they may do with it. A transaction says who signs it
 * only once for all of its instructions, so a site's all have the wallet down as a signer wherever they name it.
 */
const strangersIn = (instructions: TransactionInstruction[], mine: Set<string>) => [...new Set(instructions.filter((ix) => {
  const program = ix.programId.toBase58(), signs = (k?: TransactionInstruction["keys"][number]) => !!k?.isSigner && mine.has(k.pubkey.toBase58());
  if (program === PROGRAM_ID.toBase58() || !ix.keys.some(signs)) return false;
  if (program !== TOKEN && program !== TOKEN_2022) return !PLAIN.has(program);
  const at = OWNER_AT[ix.data[0]];
  return at === undefined || (at !== null && (!signs(ix.keys[at]) || (program === TOKEN_2022 && ix.keys.slice(at + 1).some(signs))));
}).map((ix) => ix.programId.toBase58()))];

/**
 * Whether there is any other program in it. Without the wallet's signature it can still do one thing while somebody looks,
 * and another when it counts, and so hide what the instructions beside it do. While Talon looks it has that signature too,
 * because Solana gives a whole transaction the signatures that one of its instructions needs. Token-2022 calls one that the
 * token's maker chose (a transfer hook), and hands it the accounts that come after the owner.
 */
const strangeIn = (instructions: TransactionInstruction[]) => instructions.some(({ programId, keys, data }) => {
  const at = OWNER_AT[data[0]];
  return programId.toBase58() === TOKEN_2022 ? at === undefined || (at !== null && keys.length > at + 1) : !PLAIN.has(programId.toBase58()) && !programId.equals(PROGRAM_ID);
});

/** Every account that a transaction can write to: Solana lets it change no other. All of them, however many. What isn't looked at can't be shown. The wallet's two come first. */
export const reached = (instructions: TransactionInstruction[], { address, systemAddress }: Account, feePayer: string) =>
  [...new Set([address, systemAddress, ...instructions.flatMap((ix) => ix.keys.filter((k) => k.isWritable).map((k) => k.pubkey))].map(String))].filter((a) => a !== feePayer);

/** Talon won't sign this, and why, in a sentence. */
export class Wont extends Error {
  constructor(why: string) { super(`Talon won't sign this. ${why}`); }
}

/**
 * What an app's transaction does, from the accounts that it can reach, in that order, before and after the simulation.
 * `deposits` are what Solana keeps for the wallet's own account, and for a token account. `read` gets the accounts of tokens.
 */
export async function changesOf(watched: Watched[], instructions: TransactionInstruction[], account: Account, deposits: { wallet: bigint; token: bigint }, read: (mints: string[]) => Promise<({ data: Uint8Array } | null | undefined)[]>): Promise<AppChanges> {
  const me = account.address, wallet = { vector: me.toBase58(), system: account.systemAddress.toBase58() };
  const mine = new Set([wallet.vector, wallet.system]), strangers = strangersIn(instructions, mine), strange = { signs: strangers.length > 0, there: strangers.length > 0 || strangeIn(instructions) };
  const { sol, tokens, held, gone, allows, refusal, warnings } = effects(watched, wallet, strange);
  if (refusal) throw new Wont(refusal);
  const moved = new Map<string, bigint>();
  for (const t of tokens) moved.set(t.mint, (moved.get(t.mint) ?? 0n) + t.after - t.before);
  // Who owns what it can change, as far as they are in the transaction and can't be changed themselves. One may be the wallet and others together.
  const keys = new Set<string>(instructions.flatMap((ix) => ix.keys.map((k) => k.pubkey.toBase58()))), owners = [...new Set(watched.flatMap((w) => ownerOf(w.before) ?? []))].filter((a) => keys.has(a) && !watched.some((w) => w.address === a));
  // A token that the transaction makes itself is only in the simulation yet.
  const mints = [...new Set([...moved.keys(), ...held.map((t) => t.mint)])], there = await read([...mints, ...owners]), shared = there.slice(mints.length).some((a) => a && isShared(a.data, mine));
  const decimals = (mint: string) => (watched.find((w) => w.address === mint)?.after ?? there[mints.indexOf(mint)])?.data[44] ?? 0;
  const left = (watched[0].after?.lamports ?? 0n) - deposits.wallet, said = new Set(warnings), shut: Shut[] = [];
  if (strange.there) {
    const named = [...new Map(instructions.flatMap((ix) => [ix.programId, ...ix.keys.map((k) => k.pubkey)]).map((a) => [a.toBase58(), a])).values()];
    if (strange.signs) for (const a of named) if (UNSEEN[a.toBase58()]) said.add(`It could also move ${UNSEEN[a.toBase58()]} of yours, which Talon can't show. ${BEYOND}`);
    // A token account that isn't there at the end could be, with someone let into it. The program may never close it, or have it opened. Or anybody opens it just before, which Solana lets everyone do, and then the program needs no more than its address. So each one is looked for that could be there, by the tokens that are named, or that matter.
    const at = (mint: PublicKey, program?: PublicKey) => tokenAccount(me, mint, program).toBase58(), open = new Set(gone.map((t) => t.account));
    const empty = new Map(watched.slice(2).filter(({ after }) => !after || (after.owner === SYSTEM && !after.data.length)).map(({ address, after }) => [address, after?.lamports ?? 0n]));
    const mints = new Map([...named, ...[...gone.map((t) => t.mint), ...Object.keys(KNOWN), WRAPPED].map((mint) => new PublicKey(mint))].map((a) => [a.toBase58(), a]));
    if (empty.size) for (const [address, mint] of mints) {
      const sol = empty.get(at(mint));
      if (empty.has(at(mint, new PublicKey(TOKEN_2022)))) open.add(at(mint, new PublicKey(TOKEN_2022)));
      if (sol === undefined) continue;
      if (left < deposits.token) { open.add(at(mint)); continue; }
      open.delete(at(mint));
      shut.push({ mint: address, deposit: String(deposits.token > sol ? deposits.token - sol : 0n) });
    }
    if (open.size) said.add(LEFT_OPEN);
    if (shared) said.add(`It could also move tokens that you share with others. ${BEYOND}`);
  }
  return {
    sol: String(sol),
    left: String(left),
    held: held.map(({ before, after, spender, ...t }) => ({ ...t, before: String(before), after: String(after), spender: spender && { to: spender.to, amount: String(spender.amount) }, decimals: decimals(t.mint) })),
    tokens: [...moved].filter(([, change]) => change !== 0n).map(([mint, change]) => ({ mint, change: String(change), decimals: decimals(mint) })),
    allows: allows.map(({ mint, to, amount }) => ({ mint, to, amount: String(amount), decimals: decimals(mint) })),
    shut,
    stock: Object.fromEntries(watched.map(({ address, before }) => [address, stockIn(address, before, mine)] as const).filter(([, n]) => n !== null).map(([address, n]) => [address, String(n)])),
    strangers,
    warnings: [...said],
  };
}

/**
 * What the wallet must be left with. `spender` is the only one who may spend from that account besides it. With
 * `unclosable`, nobody else may close it. And none of its token accounts in `shut` may be there.
 */
export type Limits = {
  sol: string;
  tokens: { account: string; mint: string; program: string; decimals: number; least: string; spender: Spender; unclosable: boolean }[];
  shut: Shut[];
};
/**
 * Prices move a little between looking and sending. What goes may be a twentieth more than its owner has read, and what comes
 * a twentieth less. Crumbs needn't come at all: a few units of a token that divides into millions, left over on the way to another.
 */
const SLACK = 20n, CRUMBS = 100n;
const atWorst = (change: bigint, decimals = 0) => (decimals >= 6 && change > 0n && change <= CRUMBS ? 0n : change - (change < 0n ? -change : change) / SLACK);
const changeOf = ({ tokens }: AppChanges, mint: string) => BigInt(tokens.find((t) => t.mint === mint)?.change ?? 0);
/** From what it does `now`, and what its owner has `read` of it. */
export function limitsOf(now: AppChanges, read = now): Limits {
  const less = (from: string, by: bigint) => String(BigInt(from) > by ? BigInt(from) - by : 0n), room = (is: bigint, was: bigint, decimals?: number) => (is > atWorst(was, decimals) ? is - atWorst(was, decimals) : 0n);
  const size = (t: AppChanges["held"][number]) => { const change = BigInt(t.after) - BigInt(t.before); return change < 0n ? -change : change; };
  // The room there is for a token goes to the account that moves most of it. What only passes between accounts of the wallet shows as no change, so nothing of it may go missing.
  const most = new Map<string, AppChanges["held"][number]>();
  for (const t of now.held) { const other = most.get(t.mint); if (!other || size(t) > size(other)) most.set(t.mint, t); }
  return {
    sol: less(now.left, room(BigInt(now.sol) + NETWORK_FEE, BigInt(read.sol) + NETWORK_FEE)),
    // From a locked one nothing can be sent, also not to itself, so nothing can be asked of it.
    tokens: now.held.filter((t) => !t.locked).map((t) => ({ account: t.account, mint: t.mint, program: t.program, decimals: t.decimals, least: less(t.after, most.get(t.mint) === t ? room(changeOf(now, t.mint), changeOf(read, t.mint), t.decimals) : 0n), spender: t.spender, unclosable: t.unclosable })),
    shut: now.shut,
  };
}

/** The limits in a request, with nothing else in them. Throws if they aren't. */
export function readLimits(raw: unknown): Limits {
  const bad = () => new Error("Bad limits."), amount = (v: unknown) => { if (typeof v !== "string" || !/^\d{1,20}$/.test(v) || BigInt(v) >> 64n) throw bad(); return v; };
  const address = (v: unknown) => { if (typeof v !== "string" || !isAddress(v)) throw bad(); return v; };
  const { sol, tokens, shut } = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(tokens) || tokens.length > 40 || !Array.isArray(shut) || shut.length > 20) throw bad();
  return {
    sol: amount(sol),
    tokens: tokens.map((t: any) => {
      if (![TOKEN, TOKEN_2022].includes(t?.program) || !Number.isInteger(t.decimals) || t.decimals < 0 || t.decimals > 255 || typeof t.unclosable !== "boolean" || t.spender === undefined) throw bad();
      return { account: address(t.account), mint: address(t.mint), program: t.program, decimals: t.decimals, least: amount(t.least), spender: t.spender ? { to: address(t.spender.to), amount: amount(t.spender.amount) } : null, unclosable: t.unclosable };
    }),
    shut: shut.map((s: any) => ({ mint: address(s?.mint), deposit: amount(s.deposit) })),
  };
}

/**
 * Whether the wallet has something else by now than the `stock` it had when it was looked at: `reach` is every account that the
 * transaction can change, as it is. What arrives meanwhile could pass for what the site promised, and nothing would hold an
 * account that somebody opened. So the relayer asks right before it sends, and Solana as it lands (`had`).
 */
export function hasMoved(reach: { address: string; state: State }[], { address, systemAddress }: Account, stock: Record<string, unknown>): boolean {
  const mine = new Set([address.toBase58(), systemAddress.toBase58()]);
  return reach.some((a) => { const now = stockIn(a.address, a.state, mine); return now === null ? a.address in stock : stock[a.address] !== String(now); });
}

/** The limits as instructions. Each is something that only the wallet can do, and that fails if its account isn't as it must be. */
function holdTo({ address: me, systemAddress }: Account, { sol, tokens, shut }: Limits): TransactionInstruction[] {
  const owner = { pubkey: me, isSigner: true, isWritable: false };
  return [
    // Opens the account, which fails if it is there, and closes it again. The deposit goes there and back.
    ...shut.flatMap(({ mint, deposit }) => [
      createWithdrawInstruction(me, systemAddress, BigInt(deposit)),
      createTokenAccount(systemAddress, me, new PublicKey(mint), true),
      closeTokenAccount(tokenAccount(me, new PublicKey(mint)), me, me),
    ]),
    // From the wallet to itself, which moves nothing, but needs so much to be there.
    createWithdrawInstruction(me, me, BigInt(sol)),
    ...tokens.flatMap((t) => {
      const account = { pubkey: new PublicKey(t.account), isSigner: false, isWritable: true }, mint = { pubkey: new PublicKey(t.mint), isSigner: false, isWritable: false };
      const token = (data: number[], ...keys: TransactionInstruction["keys"]) => new TransactionInstruction({ programId: new PublicKey(t.program), keys, data: Buffer.from(data) });
      return [
        // Approve, or Revoke: whoever else was let in meanwhile is out again, and the one who was shown may spend what was shown.
        t.spender ? token([4, ...u64(t.spender.amount)], account, { pubkey: new PublicKey(t.spender.to), isSigner: false, isWritable: false }, owner) : token([5], account, owner),
        ...(t.unclosable ? [token([6, 3, 0], account, owner)] : []), // SetAuthority: nobody else may close it. Fails if somebody else may by now.
        token([12, ...u64(t.least), t.decimals], account, mint, account, owner), // TransferChecked, to itself: so much must be there, and of this token.
      ];
    }),
  ];
}

/** Whether it does worse now than what its owner has read: more goes, less comes, someone else is let in, or there is more to say. */
export function isWorse(now: AppChanges, read: AppChanges): boolean {
  return BigInt(now.sol) + NETWORK_FEE < atWorst(BigInt(read.sol) + NETWORK_FEE)
    || [...now.tokens, ...read.tokens].some(({ mint, decimals }) => changeOf(now, mint) < atWorst(changeOf(read, mint), decimals))
    || now.allows.some((a) => !read.allows.some((b) => a.mint === b.mint && a.to === b.to && BigInt(a.amount) <= BigInt(b.amount)))
    || now.warnings.some((w) => !read.warnings.includes(w));
}

/** What the wallet had when it was looked at, as conditions (lib/expect.ts). Nothing may have come or gone since, for the reason above. */
function had({ address, systemAddress }: Account, stock: Record<string, string>): Condition[] {
  const mine = [address.toBase58(), systemAddress.toBase58()] as string[];
  return Object.entries(stock).sort(([a], [b]) => (a < b ? -1 : 1)).map(([account, n]) => (mine.includes(account) ? { account, lamports: n } : holds(account, 64, u64(n))));
}
/** The stock in a request, with nothing else in it. Throws if it isn't one. */
export function readStock(raw: unknown): Record<string, string> | null {
  if (raw === null) return null;
  const list = typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw as object) : null;
  if (!list || list.length > MAX_IXS * MAX_KEYS + 2 || list.some(([a, n]) => !isAddress(a) || typeof n !== "string" || !/^\d{1,20}$/.test(n) || BigInt(n) >> 64n)) throw new Error("Bad stock.");
  return Object.fromEntries(list);
}

/** The app's instructions, with the network fee repaid first, as for everything else the wallet signs, and then what must be left. Without `stock`, nobody looked. */
export function prepareApp(p: { publicKey: Uint8Array; nonce: Uint8Array; validUntil: bigint; feePayer: string; instructions: TransactionInstruction[]; limits: Limits; stock: Record<string, string> | null }) {
  const account = falconAccount(p.publicKey);
  const prepare = (given: Condition[]) => prepareSigned({ signers: [{ account, nonce: p.nonce }], feePayer: p.feePayer, validUntil: p.validUntil, instructions: [...p.instructions, ...holdTo(account, p.limits)], repaidBy: account, given });
  try {
    return prepare(p.stock ? had(account, p.stock) : []);
  } catch (e) {
    // The largest transactions have no room for that. Then the relayer's look, right before it sends, has to do.
    if (!p.stock || !/of a V1 transaction$/.test((e as Error).message)) throw e;
    return prepare([]);
  }
}
