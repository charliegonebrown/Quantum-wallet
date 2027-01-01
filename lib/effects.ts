/**
 * What a transaction does to a wallet, from every account that it can write
 * to: as it is now, and as Solana's simulation leaves it. Solana lets a
 * transaction change no other account, so nothing it does is outside them.
 * What can't be read is said, not skipped.
 *
 * SOL and ordinary tokens can be held to what is shown here (app-tx.ts). Some
 * things can't be, and a stranger's program may leave them alone in the
 * simulation only. Then it is worth a word that they are within reach.
 */
import { PublicKey } from "@solana/web3.js";
import { NETWORK_FEE, PROGRAM_ID } from "./account";
import { tokenAccount } from "./token";

export const SYSTEM = "11111111111111111111111111111111";
export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

/** An account of a transaction. Null where there is none, before or after. */
export type State = { lamports: bigint; owner: string; data: Uint8Array } | null;
export type Watched = { address: string; before: State; after: State };

/** A token account of the wallet that changes. Opened ones start with nothing, closed ones end with it. */
export type Moved = { account: string; mint: string; before: bigint; after: bigint };
/** A token account of the wallet that is there afterwards, changed or not, with who may spend from it, and whether nobody else may close it. From a `locked` one its owner can't send. */
export type Held = { account: string; mint: string; program: string; before: bigint; after: bigint; locked: boolean; spender: { to: string; amount: bigint } | null; unclosable: boolean };
/** Someone who may spend the wallet's tokens from now on, without asking. */
export type Allowed = { mint: string; to: string; amount: bigint };
export type Effects = {
  /** Lamports: what the wallet has more, or less. */
  sol: bigint;
  tokens: Moved[];
  held: Held[];
  /** Token accounts of the wallet that were there, and aren't afterwards. */
  gone: { account: string; mint: string }[];
  allows: Allowed[];
  /** Why this may not be signed at all, in a sentence. */
  refusal: string | null;
  warnings: string[];
};

/** Said of what nothing at the end of a transaction can check. */
export const BEYOND = "Talon couldn't stop that.";
export const LEFT_OPEN = `It could also leave a token account of yours open, and let someone else spend what arrives there. ${BEYOND}`;
export const WRAPPED = "So11111111111111111111111111111111111111112";
const base58 = (bytes: Uint8Array) => new PublicKey(bytes).toBase58();
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const number = (data: Uint8Array, at: number) => new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(at, true);
/** An optional key: four bytes that say whether it is there, then the key. */
const optional = (data: Uint8Array, at: number) => (data[at] === 1 ? base58(data.slice(at + 4, at + 36)) : null);

/** What kind of account the Token programs say this is. Token-2022 writes it after the first 165 bytes, when there is more. */
function kind(state: State): "account" | "mint" | null {
  if (!state || (state.owner !== TOKEN && state.owner !== TOKEN_2022)) return null;
  const { data } = state;
  if (data.length === 165) return data[108] === 0 ? null : "account";
  if (data.length === 82) return "mint";
  if (state.owner !== TOKEN_2022 || data.length === 355 || data.length < 166) return null;
  return data[165] === 2 ? "account" : data[165] === 1 ? "mint" : null;
}
/** Frozen, or for a kind of token that nobody can send. Token-2022 writes that after the first 166 bytes, in a row of numbers (13 is this one), lengths and contents. */
function locked({ owner, data }: NonNullable<State>): boolean {
  if (owner === TOKEN_2022) for (let at = 166; at + 4 <= data.length; at += 4 + (data[at + 2] | (data[at + 3] << 8))) if (data[at] === 13 && data[at + 1] === 0) return true;
  return data[108] === 2;
}
const readToken = (state: State) => {
  if (!state || kind(state) !== "account") return null;
  const { data } = state;
  return { mint: base58(data.slice(0, 32)), owner: base58(data.slice(32, 64)), amount: number(data, 64), delegate: optional(data, 72), locked: locked(state), delegated: number(data, 121), closer: optional(data, 129) };
};

/** Whose token account this is. Null if it is none. */
export const ownerOf = (state: State): string | null => readToken(state)?.owner ?? null;
/** What is in an account of the wallet's: SOL in `mine`, its own two, and tokens in its token accounts. Null if it isn't the wallet's. */
export const stockIn = (address: string, state: State, mine: Set<string>) => {
  if (mine.has(address)) return state?.lamports ?? 0n;
  const t = readToken(state);
  return t && mine.has(t.owner) ? t.amount : null;
};
/** Whether this is an owner of token accounts that is several people (a multisig), and the wallet is one of them. */
export const isShared = (data: Uint8Array, mine: Set<string>) => data.length === 355 && Array.from({ length: Math.min(data[1], 11) }, (_, i) => base58(data.slice(3 + 32 * i, 35 + 32 * i))).some((a) => mine.has(a));

function names(data: Uint8Array, key: Uint8Array, at: number): boolean {
  if (at + key.length > data.length) return false;
  for (let i = 0; i < key.length; i++) if (data[at + i] !== key[i]) return false;
  return true;
}
/** Every place where `data` names `key`. */
function places(data: Uint8Array, key: Uint8Array): number[] {
  const found: number[] = [];
  for (let at = data.indexOf(key[0]); at >= 0; at = data.indexOf(key[0], at + 1)) if (names(data, key, at)) found.push(at);
  return found;
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && names(a, b, 0);

/** A program that Talon can't read: whether there is one in the transaction, and whether one gets the wallet's signature too. */
export type Strange = { there: boolean; signs: boolean };
/** `vector` holds the wallet's SOL and tokens. `system` is the address it uses where Solana wants an ordinary one. */
export function effects(watched: Watched[], wallet: { vector: string; system: string }, strange: Strange): Effects {
  /** The one place where people send a token to this wallet, and where Talon looks for it. */
  const usual = (address: string, mint: string, program: string) => address === tokenAccount(new PublicKey(wallet.vector), new PublicKey(mint), new PublicKey(program)).toBase58();
  const mine = new Set([wallet.vector, wallet.system]), keys = [...mine].map((a) => new PublicKey(a).toBytes());
  const tokens: Moved[] = [], held: Held[] = [], gone: Effects["gone"] = [], allows: Allowed[] = [], warnings = new Set<string>();
  let sol = 0n, closed = 0n, refusal: string | null = null;
  const refuse = (why: string) => { refusal ??= why; };
  for (const { address, before, after } of watched) {
    if (mine.has(address)) {
      sol += (after?.lamports ?? 0n) - (before?.lamports ?? 0n);
      if (address === wallet.system) {
        if (after && (after.owner !== SYSTEM || after.data.length > 0)) refuse("It hands your wallet's account to a program.");
        // It only passes deposits on. What stays in it is in no balance that Talon shows.
        if ((after?.lamports ?? 0n) > (before?.lamports ?? 0n)) refuse("It leaves SOL where your wallet doesn't show it.");
      } else if (before?.owner === PROGRAM_ID.toBase58()) {
        // The key and who checks it stay. Only the nonce, the first 32 bytes, moves on.
        if (after?.owner !== before.owner || !same(after.data.subarray(32), before.data.subarray(32))) refuse("It changes your wallet's key.");
      }
      continue;
    }
    const b = readToken(before), a = readToken(after);
    const had = !!b && mine.has(b.owner), has = !!a && mine.has(a.owner);
    if (had || has) {
      if (had && a && !has) refuse("It hands one of your token accounts to someone else.");
      if (had && has && a.mint !== b.mint) refuse("It turns one of your token accounts into another.");
      const moved = { account: address, mint: (has ? a : b!).mint, before: had ? b.amount : 0n, after: has ? a.amount : 0n };
      if (moved.before !== moved.after) tokens.push(moved);
      // What an account holds for Solana, its deposit, is its owner's too.
      if (had && !a) { closed += before!.lamports; gone.push({ account: address, mint: b.mint }); }
      if (!has) continue;
      if (moved.after > moved.before && !usual(address, a.mint, after!.owner)) refuse("It leaves tokens where your wallet doesn't show them.");
      const was = had ? b : null;
      held.push({ ...moved, program: after!.owner, locked: a.locked || !!was?.locked, spender: a.delegate ? { to: a.delegate, amount: a.delegated } : null, unclosable: !a.closer || mine.has(a.closer) });
      if (a.delegate && !mine.has(a.delegate) && (a.delegate !== was?.delegate || a.delegated > was.delegated)) allows.push({ mint: a.mint, to: a.delegate, amount: a.delegated });
      if (a.closer && !mine.has(a.closer) && a.closer !== was?.closer) refuse("It lets someone else close one of your token accounts, and keep the SOL in it.");
      if (a.locked && was && !was.locked) warnings.add("It freezes one of your token accounts, so you couldn't send what is in it.");
      if (strange.there && was?.locked) warnings.add(`It could also move a locked token of yours, such as some NFTs. ${BEYOND}`);
      else if (strange.there && a.locked && moved.after > moved.before) warnings.add("What it gives you is locked, as some NFTs are. Talon can't make sure that it arrives.");
      else if (strange.there && a.locked && !was) warnings.add(LEFT_OPEN);
      // Where SOL is wrapped, it is the amount, and only what comes on top of that.
      const other = (state: State, amount: bigint) => state!.lamports - (a.mint === WRAPPED ? amount : 0n);
      if (had && after!.lamports < before!.lamports && other(after, a.amount) < other(before, b.amount)) warnings.add("It takes SOL out of one of your token accounts.");
      continue;
    }
    if (a && !b && usual(address, a.mint, after!.owner)) refuse("It opens one of your token accounts and hands it to someone else.");
    // Someone else's token account: what it gains or loses is theirs. But this wallet may be let into it.
    if (b?.delegate && mine.has(b.delegate)) {
      if (!a || a.amount < b.amount) warnings.add("It spends tokens that someone else lets you spend.");
      else if (strange.there) warnings.add(`It could also spend tokens that someone else lets you spend. ${BEYOND}`);
    }
    if (b || a) continue;
    if (!before) continue;
    // Anything else that names this wallet is something it holds: a token it made, a name, a place in some other program.
    const named = keys.flatMap((key) => places(before.data, key).map((at) => [key, at] as const));
    if (!named.length) continue;
    const kept = !!after && after.owner === before.owner && named.every(([key, at]) => names(after.data, key, at));
    if (kind(before) === "mint") {
      if (!kept) refuse("It hands over control of a token that you control.");
      else if (kind(after) === "mint" && number(after.data, 36) > number(before.data, 36)) warnings.add("It makes more of a token that you control.");
      else if (!same(after.data, before.data)) warnings.add("It changes a token that you control.");
      else if (strange.there) warnings.add(`It could also change a token that you control. ${BEYOND}`);
    } else if (!kept) warnings.add(`It closes or gives away something that you hold in another program (${short(before.owner)}).`);
    else if (after.lamports < before.lamports || !same(after.data, before.data)) warnings.add(`It changes something that you hold in another program (${short(before.owner)}), which Talon can't read.`);
    else if (strange.signs) warnings.add(`It could also change something that you hold in another program (${short(before.owner)}). ${BEYOND}`);
  }
  // A deposit that comes back shows as SOL. One that may not is worth a word.
  if (closed > 0n && sol + NETWORK_FEE < closed) warnings.add("It closes a token account of yours. Solana holds a deposit in it, which may go to someone else.");
  return { sol, tokens, held, gone, allows, refusal, warnings: [...warnings] };
}
