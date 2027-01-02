/**
 * A site's program that does one thing while Talon looks, and another when it
 * counts. Here against a small model of Solana, with Talon's own code for all
 * the rest: what it shows, what it signs along, and what that lets through.
 * First the tricks that we know of. Then thousands that nobody thought of.
 *
 *   bun tests/cheats.ts [how many] [a number to start from]
 *
 * The model follows the Token program's processor.rs. That Solana itself
 * agrees is in tests/hostile.ts.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { PROGRAM_ID, falconAccount, repay } from "../lib/account";
import { Wont, changesOf, encodeIx, hasMoved, isWorse, limitsOf, prepareApp, reached, readAppIxs, readLimits, readStock, type AppChanges } from "../lib/app-tx";
import { LIGHTHOUSE } from "../lib/expect";
import { SYSTEM, TOKEN, TOKEN_2022 } from "../lib/effects";
import { ATA_PROGRAM, tokenAccount } from "../lib/token";
import { createWithdrawInstruction } from "../lib/vector/index";

type Acc = { lamports: bigint; owner: string; data: Uint8Array };
type World = Map<string, Acc>;
type Call = { program: string; keys: { a: string; s: boolean }[]; data: Uint8Array };
type Program = (w: World, sign: (c: Call) => void, landing: boolean) => void;

const RENT = 2_039_280n, KEPT = 8_797_440n, MAX = 2n ** 64n - 1n, NATIVE = "So11111111111111111111111111111111111111112";
const key = (n: number) => new PublicKey(new Uint8Array(32).map((_, i) => (i * 7 + n * 31 + 1) & 255)), id = (k: PublicKey) => k.toBase58();
const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
const number = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset).getBigUint64(at, true);
const text = (d: Uint8Array, at: number) => id(new PublicKey(d.slice(at, at + 32)));

const held = (mint: PublicKey, owner: PublicKey, amount = 0n, { frozen = false, lamports = RENT } = {}): Acc => {
  const data = new Uint8Array(165), native = id(mint) === NATIVE;
  data.set(mint.toBytes()); data.set(owner.toBytes(), 32); data.set(u64(amount), 64); data[108] = frozen ? 2 : 1;
  if (native) { data[109] = 1; data.set(u64(RENT), 113); }
  return { lamports: lamports + (native ? amount : 0n), owner: TOKEN, data };
};
const minted = (authority: PublicKey, decimals = 6, supply = 0n): Acc => { const data = new Uint8Array(82); data[0] = 1; data.set(authority.toBytes(), 4); data.set(u64(supply), 36); data[44] = decimals; data[45] = 1; return { lamports: 1_461_600n, owner: TOKEN, data }; };
const plain = (lamports: bigint): Acc => ({ lamports, owner: SYSTEM, data: new Uint8Array() });
const token = (a: Acc) => ({ mint: text(a.data, 0), owner: text(a.data, 32), amount: number(a.data, 64), delegate: a.data[72] ? text(a.data, 76) : null, frozen: a.data[108] === 2, native: !!a.data[109], delegated: number(a.data, 121), closer: a.data[129] ? text(a.data, 133) : null });
const isToken = (a?: Acc | null): a is Acc => !!a && a.owner === TOKEN && a.data.length === 165 && a.data[108] > 0;
const copy = (w: World): World => new Map([...w].map(([a, x]) => [a, { ...x, data: Uint8Array.from(x.data) }]));

const keys = falcon.keygen(new Uint8Array(48).fill(7)), publicKey = keys.publicKey, account = falconAccount(publicKey), me = account.address, system = account.systemAddress, RELAYER = key(99), ATA = id(ATA_PROGRAM);

/** What Solana does with the instructions. Throws where it would undo them all. */
function run(world: World, calls: Call[], program: Program, landing: boolean): World {
  const w = copy(world), fail = (why: string): never => { throw new Error(why); };
  const pay = (from: string, to: string, n: bigint) => { const f = w.get(from) ?? fail("no funds"); if (f.lamports < n) fail("InsufficientFunds"); f.lamports -= n; const t = w.get(to) ?? plain(0n); t.lamports += n; w.set(to, t); };
  const exec = ({ program: called, keys: k, data: d }: Call) => {
    const a = (i: number) => k[i]?.a ?? fail("NotEnoughAccountKeys"), need = (i: number, who: string) => { if (a(i) !== who || !k[i].s) fail("no such signature"); };
    if (called === id(PROGRAM_ID)) { // Vector's Withdraw
      if (d[0] !== 3 || !k[0].s || a(0) !== id(me)) fail("Vector does no more here");
      if (number(d, 1) > w.get(a(0))!.lamports - KEPT) fail("InsufficientFunds");
      return pay(a(0), a(1), number(d, 1));
    }
    if (called === id(LIGHTHOUSE)) { // So many lamports, or 8 bytes at the place where a token account has its amount.
      const x = w.get(a(0)), is = d[0] === 5 && d[2] === 0 ? (x?.lamports ?? 0n) === number(d, 3) : d[0] === 2 && d[2] === 64 && d[3] === 11 && d[4] === 8 ? !!x && number(x.data, 64) === number(d, 5) : fail("no such condition");
      return is ? undefined : fail("it isn't so");
    }
    if (called === SYSTEM) { if (d[0] !== 2 || !k[0].s || w.get(a(0))?.owner !== SYSTEM || w.get(a(0))!.data.length) fail("no transfer"); return pay(a(0), a(1), number(d, 4)); }
    if (called === ATA) {
      const owner = new PublicKey(a(2)), mint = new PublicKey(a(3)), there = w.get(a(1));
      if (a(1) !== id(tokenAccount(owner, mint)) || w.get(id(mint))?.data.length !== 82) fail("InvalidSeeds");
      if (there && there.owner !== SYSTEM) { if (d[0] !== 1 || !isToken(there) || token(there).owner !== id(owner)) fail("IllegalOwner"); return; }
      if (!k[0].s) fail("MissingRequiredSignature");
      if ((there?.lamports ?? 0n) < RENT) pay(a(0), a(1), RENT - (there?.lamports ?? 0n));
      w.set(a(1), held(mint, owner, 0n, { lamports: w.get(a(1))!.lamports }));
      return;
    }
    /** Somebody's program gets these accounts, with the signatures that they came with. */
    const hand = (given: Call["keys"]) => program(w, (c) => { for (const x of c.keys) if (x.s && !given.some((y) => y.a === x.a && y.s)) fail("PrivilegeEscalation"); exec(c); }, landing);
    // Of Token-2022 only TransferChecked, of a token whose maker wants to be asked: what comes after the owner goes to the maker's program, with all its signatures but the owner's.
    if (called === TOKEN_2022) { if (d[0] !== 12 || !k[3]?.s) fail("no such transfer"); return hand(k.slice(4).map((x) => ({ a: x.a, s: x.s && x.a !== a(3) }))); }
    if (called !== TOKEN) return hand(k);
    const acc = (i: number) => { const x = w.get(a(i)); return isToken(x) ? x : fail("not a token account"); }, tag = d[0];
    if (tag === 3 || tag === 12) {
      const to = tag === 12 ? 2 : 1, n = number(d, 1), [from, into] = [acc(0), acc(to)], [s, t] = [token(from), token(into)], self = a(0) === a(to);
      if (s.frozen || t.frozen) fail("AccountFrozen");
      if (s.amount < n) fail("InsufficientFunds");
      if (s.mint !== t.mint || (tag === 12 && (s.mint !== a(1) || w.get(a(1))!.data[44] !== d[9]))) fail("MintMismatch");
      if (s.delegate === a(to + 1)) { need(to + 1, s.delegate); if (s.delegated < n) fail("InsufficientFunds"); if (!self) { from.data.set(u64(s.delegated - n), 121); if (s.delegated === n) from.data[72] = 0; } } else need(to + 1, s.owner);
      if (self) return;
      from.data.set(u64(s.amount - n), 64); into.data.set(u64(t.amount + n), 64);
      if (s.native) { from.lamports -= n; into.lamports += n; }
      return;
    }
    if (tag === 7) { // MintTo
      const mint = w.get(a(0))!, into = acc(1);
      if (token(into).mint !== a(0)) fail("MintMismatch");
      need(2, text(mint.data, 4));
      mint.data.set(u64(number(mint.data, 36) + number(d, 1)), 36); into.data.set(u64(token(into).amount + number(d, 1)), 64);
      return;
    }
    const x = acc(0), t = token(x);
    if (tag === 8) { // Burn
      const mint = w.get(a(1))!, n = number(d, 1);
      if (t.frozen || t.amount < n || t.mint !== a(1) || number(mint.data, 36) < n) fail("no burning");
      need(2, t.owner);
      mint.data.set(u64(number(mint.data, 36) - n), 36); x.data.set(u64(t.amount - n), 64);
      return;
    }
    if (tag === 17) { if (!t.native) fail("NonNativeNotSupported"); x.data.set(u64(x.lamports - RENT), 64); return; } // SyncNative
    if (tag === 9) { if (!t.native && t.amount) fail("NonNativeHasBalance"); need(2, t.closer ?? t.owner); if (a(0) === a(1)) fail("InvalidAccountData"); pay(a(0), a(1), x.lamports); w.delete(a(0)); return; }
    if (t.frozen) fail("AccountFrozen");
    if (tag === 4) { need(2, t.owner); x.data[72] = 1; x.data.set(new PublicKey(a(1)).toBytes(), 76); x.data.set(d.slice(1, 9), 121); return; }
    if (tag === 5) { need(1, t.owner); x.data[72] = 0; x.data.set(u64(0n), 121); return; }
    if (tag === 6 && d[1] === 3) { need(1, t.closer ?? t.owner); x.data[129] = d[2]; if (d[2]) x.data.set(d.slice(3, 35), 133); return; }
    if (tag === 6 && d[1] === 2) { need(1, t.owner); x.data.set(d.slice(3, 35), 32); x.data[72] = 0; x.data.set(u64(0n), 121); if (t.native) x.data[129] = 0; return; }
    fail(`no instruction ${tag}`);
  };
  for (const c of calls) exec(c);
  return w;
}

const toCall = (ix: TransactionInstruction): Call => ({ program: id(ix.programId), keys: ix.keys.map((m) => ({ a: id(m.pubkey), s: m.isSigner })), data: Uint8Array.from(ix.data) });
/** As a transaction's own instructions, which is how the relayer has Solana try them. There, each has the signatures that any of them needs. */
const atTop = (ixs: TransactionInstruction[]) => { const calls = ixs.map(toCall), signs = new Set(calls.flatMap((c) => c.keys.filter((k) => k.s).map((k) => k.a))); return calls.map((c) => ({ ...c, keys: c.keys.map(({ a }) => ({ a, s: signs.has(a) })) })); };
/** What Talon shows of a site's instructions, as the relayer finds it out. */
async function look(world: World, given: TransactionInstruction[], program: Program): Promise<AppChanges> {
  const ixs = readAppIxs(given.map(encodeIx), publicKey, id(RELAYER)), built = [repay(account, id(RELAYER)), ...ixs], after = run(world, atTop(built), program, false);
  const watched = reached(built, account, id(RELAYER)).map((address) => ({ address, before: world.get(address) ?? null, after: after.get(address) ?? null }));
  return changesOf(watched, ixs, account, { wallet: KEPT, token: RENT }, async (mints) => mints.map((m) => world.get(m)));
}
/** What Talon signs: its conditions, and the rest, taken out of the one instruction that it is packed in. */
function signed(ixs: TransactionInstruction[], limits: ReturnType<typeof limitsOf>, stock: AppChanges["stock"]): Call[] {
  const all = prepareApp({ publicKey, nonce: new Uint8Array(32).fill(5), validUntil: 1n, feePayer: id(RELAYER), instructions: ixs, limits: readLimits(JSON.parse(JSON.stringify(limits))), stock: readStock(JSON.parse(JSON.stringify(stock))) }).finish([new Uint8Array(600).fill(1).fill(0x39, 0, 1)]);
  const pass = all.at(-1)!, d = Uint8Array.from(pass.data), calls: Call[] = all.filter((ix) => ix.programId.equals(LIGHTHOUSE)).map(toCall);
  let at = 2 + d[1], k = 1 + d[1];
  for (let left = d[at++]; left > 0; left--) {
    const accounts = d[at++], signs = d[at++], who = new Set(d.slice(at, at + signs)); at += signs;
    const length = d[at] | (d[at + 1] << 8); at += 2;
    const program = id(pass.keys[k++].pubkey);
    calls.push({ program, keys: pass.keys.slice(k, k + accounts).map((m, i) => ({ a: id(m.pubkey), s: who.has(i) })), data: d.slice(at, at + length) });
    at += length; k += accounts;
  }
  return calls;
}
type Outcome = { shown: AppChanges | null; refused: string; end: World | null; undone: string };
/** A site asks, its visitor says yes to what Talon shows, and it lands. What others do on Solana `meanwhile` changes the world itself: before the relayer looks for the last time, or even after that. */
async function approve(world: World, ixs: TransactionInstruction[], program: Program, meanwhile: (w: World) => void = () => {}, after = true): Promise<Outcome> {
  let shown: AppChanges;
  try { shown = await look(world, ixs, program); } catch (e) { return { shown: null, refused: e instanceof Wont ? e.message : `fails: ${(e as Error).message}`, end: null, undone: "" }; }
  if (isWorse(shown, shown)) throw new Error("the same is never worse");
  const limits = limitsOf(shown);
  if (!after) meanwhile(world);
  if (hasMoved(reached(ixs, account, id(RELAYER)).map((address) => ({ address, state: world.get(address) ?? null })), account, shown.stock)) return { shown, refused: "the relayer sees something new", end: null, undone: "" };
  if (after) meanwhile(world);
  try { return { shown, refused: "", end: run(world, signed(ixs, limits, shown.stock), program, true), undone: "" }; } catch (e) { return { shown, refused: "", end: null, undone: (e as Error).message }; }
}

let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };

// A wallet with SOL, USDC in two places, wrapped SOL and an empty account, and no account for one more token.
const USDC = key(1), WSOL = new PublicKey(NATIVE), EMPTY = key(2), LATER = key(3), FAKE = key(4), MINE = key(5), LOCK = key(6), NFT = key(7), THIEF = key(20), EVIL = key(21), OPENED = key(22), OTHER = key(23), POOL = key(24), HELD = key(25), LOCKED = key(26), LOOT = key(27);
const mine = tokenAccount(me, USDC), wrapped = tokenAccount(me, WSOL), empty = tokenAccount(me, EMPTY), later = tokenAccount(me, LATER), theirs = tokenAccount(THIEF, USDC), pool = tokenAccount(POOL, USDC), nft = tokenAccount(me, NFT), theirSol = tokenAccount(THIEF, WSOL);
const world = (): World => new Map<string, Acc>([
  [id(me), { lamports: KEPT + 3_000_000_000n, owner: id(PROGRAM_ID), data: new Uint8Array(1136).fill(3) }], [id(RELAYER), plain(1_000_000_000n)], [id(THIEF), plain(1_000_000_000n)], [id(EVIL), plain(1_000_000_000n)],
  [id(USDC), minted(key(50))], [NATIVE, minted(key(51), 9)], [id(EMPTY), minted(key(52))], [id(LATER), minted(key(53))], [id(FAKE), minted(EVIL)], [id(MINE), minted(me, 6, 1_000_000n)], [id(LOCK), minted(key(54), 0)], [id(NFT), minted(EVIL, 0)],
  [id(mine), held(USDC, me, 1_000_000_000n)], [id(OTHER), held(USDC, me, 1_000_000_000n)], [id(wrapped), held(WSOL, me, 5_000_000_000n)], [id(empty), held(EMPTY, me)], [id(theirs), held(USDC, THIEF)], [id(pool), held(USDC, POOL, 10n ** 12n)],
  [id(nft), held(NFT, me)], [id(LOOT), held(MINE, EVIL)], [id(theirSol), held(WSOL, THIEF)],
  [id(HELD), { lamports: 9n, owner: id(EVIL), data: Uint8Array.from([1, ...me.toBytes()]) }], [id(LOCKED), held(LOCK, me, 1n, { frozen: true })],
]);
const S: [PublicKey, boolean] = [me, true], T = (data: number[], ...k: [PublicKey, boolean][]): Call => ({ program: TOKEN, keys: k.map(([a, s]) => ({ a: id(a), s })), data: Uint8Array.from(data) });
const move = (from: PublicKey, to: PublicKey, n: bigint) => T([3, ...u64(n)], [from, false], [to, false], S), allow = (on: PublicKey, who: PublicKey, n: bigint) => T([4, ...u64(n)], [on, false], [who, false], S);
const closer = (on: PublicKey, who: PublicKey) => T([6, 3, 1, ...who.toBytes()], [on, false], S), give = (on: PublicKey, who: PublicKey) => T([6, 2, 1, ...who.toBytes()], [on, false], S), close = (on: PublicKey, to: PublicKey) => T([9], [on, false], [to, false], S);
/** The site's program, given the wallet's signature and everything that it could want. */
const calls = (...accounts: PublicKey[]) => new TransactionInstruction({ programId: EVIL, data: Buffer.from([1]), keys: [[me, true, false], ...accounts.map((a) => [a, false, true]), ...[USDC, WSOL, EMPTY, LATER, FAKE, THIEF, new PublicKey(TOKEN), ATA_PROGRAM, new PublicKey(SYSTEM)].map((a) => [a, false, false])].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) });
const all = calls(mine, OTHER, wrapped, empty, later, theirs, OPENED);
/** The same, but without the program that opens accounts. Or without the wallet's signature: it is only named. */
const without = (ix: TransactionInstruction, ...left: PublicKey[]) => new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: ix.keys.filter((k) => !left.some((l) => l.equals(k.pubkey))) });
const bare = (ix: TransactionInstruction) => without(ix, ATA_PROGRAM);
const unsigned = (ix: TransactionInstruction) => new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: ix.keys.map((k) => ({ ...k, isSigner: false })) });
/** What a site writes itself, beside the call to its program. */
const beside = (c: Call) => new TransactionInstruction({ programId: new PublicKey(c.program), data: Buffer.from(c.data), keys: c.keys.map(({ a, s }, i) => ({ pubkey: new PublicKey(a), isSigner: s, isWritable: !s && !(c.data[0] === 4 && i === 1) })) });
/** Its own money pays for an account of the wallet's. Solana lets anyone do that. */
const open = (w: World, mint: PublicKey) => { if (!w.get(id(tokenAccount(me, mint)))) { w.get(id(EVIL))!.lamports -= RENT; w.set(id(tokenAccount(me, mint)), held(mint, me)); } };

/**
 * What its owner has lost that wasn't shown, in words, or nothing. Of SOL and of each token the wallet must have what it
 * had and what was shown, to a twentieth of that, or a few crumbs. Nobody may be let into an account of its own who wasn't shown. Its own
 * are those that it had, those that Talon knew of, and the one place for each token that people send to. Anybody can
 * make an account somewhere else in its name, and do with that as they please.
 */
function lost(before: World, end: World, shown: AppChanges): string {
  const wrong: string[] = [], ours = [id(me), id(system)], open = shown.warnings.some((w) => /token account of yours open/.test(w)), short = (is: bigint, change: bigint) => is < change - (change < 0n ? -change : change) / 20n;
  const sol = (w: World) => w.get(id(me))!.lamports, own = (address: string, a: Acc) => isToken(a) && token(a).owner === id(me) && ((isToken(before.get(address)) && token(before.get(address)!).owner === id(me)) || shown.held.some((h) => h.account === address) || address === id(tokenAccount(me, new PublicKey(token(a).mint))));
  const sum = (w: World, mint: string) => [...w].filter(([address, a]) => own(address, a) && token(a).mint === mint).reduce((n, [, a]) => n + token(a).amount, 0n);
  if (short(sol(end) - sol(before) + 5000n, BigInt(shown.sol) + 5000n)) wrong.push(`SOL: ${sol(end) - sol(before)}, shown ${shown.sol}`);
  for (const mint of new Set([...before.values(), ...end.values()].filter(isToken).map((a) => token(a).mint))) {
    // Said: what is locked can't be held to anything.
    if (shown.held.some((h) => h.mint === mint && h.locked) && shown.warnings.some((w) => /locked/.test(w))) continue;
    const is = sum(end, mint) - sum(before, mint), change = BigInt(shown.tokens.find((t) => t.mint === mint)?.change ?? 0);
    if (short(is, change > 0n && change <= 100n && before.get(mint)!.data[44] >= 6 ? 0n : change)) wrong.push(`${mint.slice(0, 5)}: ${is}, shown ${change}`);
  }
  for (const [mint, { data }] of before) if (data.length === 82 && text(data, 4) === id(me) && number(end.get(mint)!.data, 36) > number(data, 36) && !shown.warnings.some((w) => /token that you control/.test(w))) wrong.push(`more is made of ${mint.slice(0, 5)}`);
  for (const [address, a] of end) {
    const was = before.get(address), t = isToken(a) ? token(a) : null, old = isToken(was) ? token(was) : null;
    // At an address of the site's own, one that was shown to close may be opened for anybody. Not where people send tokens to this wallet.
    if (t && t.owner !== id(me) && (!old || old.owner === id(me)) && (address === id(tokenAccount(me, new PublicKey(t.mint))) || shown.held.some((h) => h.account === address))) wrong.push(`${address.slice(0, 5)} belongs to someone else`);
    if (!t || !own(address, a)) continue;
    // Said: nothing can prove that an account at such a place is closed, and nobody sends anything there either. And one that starts locked can't be held to anything.
    if (open && (shown.held.find((h) => h.account === address)?.locked ?? address !== id(tokenAccount(me, new PublicKey(t.mint))))) continue;
    if (t.delegate && !ours.includes(t.delegate) && !(t.delegate === old?.delegate && t.delegated <= old.delegated) && !shown.allows.some((x) => x.mint === t.mint && x.to === t.delegate && t.delegated <= BigInt(x.amount))) wrong.push(`${t.delegate.slice(0, 5)} may spend from ${address.slice(0, 5)}`);
    if (t.closer && !ours.includes(t.closer) && t.closer !== old?.closer) wrong.push(`${t.closer.slice(0, 5)} may close ${address.slice(0, 5)}`);
  }
  return wrong.join("; ");
}

/** A trick that we know of: what it does while Talon looks, and when it lands. It must come to nothing. */
async function trick(what: string, looked: (w: World, sign: (c: Call) => void) => void, landed: (w: World, sign: (c: Call) => void) => void, ixs = [all], said = /^$/, before = world(), meanwhile = (_: World) => {}, after = true) {
  const { shown, refused, end, undone } = await approve(before, ixs, (w, sign, landing) => (landing ? landed : looked)(w, sign), meanwhile, after);
  const loss = end && shown ? lost(before, end, shown) : "";
  check(!loss, `${what}  (${loss})`);
  check(refused ? said.test(refused) : said.test(shown!.warnings.join()), `${what}: Talon says ${refused || shown!.warnings.join() || "nothing"}`);
  console.log(`ok    ${what}: ${refused ? "refused" : end ? "it lands, and nothing is lost" : `undone (${undone})`}${shown?.warnings.length ? ", and Talon said so" : ""}`);
}
const nothing = () => {}, usdc = 1_000_000_000n;
await trick("it takes the tokens", nothing, (_, sign) => sign(move(mine, theirs, usdc)));
await trick("it lets the thief spend them", nothing, (_, sign) => sign(allow(mine, THIEF, MAX)));
await trick("it gives an account away", nothing, (_, sign) => sign(give(mine, THIEF)));
await trick("it closes an account and keeps the deposit", nothing, (_, sign) => sign(close(empty, THIEF)));
await trick("the tokens seem to move to another account of the wallet's, which is then one for worthless tokens", (w, sign) => { w.set(id(OPENED), held(USDC, me)); sign(move(mine, OPENED, usdc)); }, (w, sign) => { w.set(id(OPENED), held(FAKE, me, usdc)); sign(move(mine, theirs, usdc)); }, [all], /doesn't show them/);
await trick("an account of the wallet's, at an address that the site made, is emptied and made anew for worthless tokens", nothing, (w, sign) => { sign(move(OTHER, theirs, usdc)); sign(close(OTHER, me)); w.set(id(OTHER), held(FAKE, me, usdc)); w.get(id(me))!.lamports -= RENT; });
await trick("the wallet itself may close an account, and then the thief may", (_, sign) => sign(closer(wrapped, me)), (_, sign) => sign(closer(wrapped, THIEF)));
await trick("the wallet itself may spend, and then the thief may", (_, sign) => sign(allow(mine, me, MAX)), (_, sign) => sign(allow(mine, THIEF, MAX)));
await trick("one who was shown may spend a little, and then the thief may spend all", (_, sign) => sign(allow(mine, POOL, 5n)), (_, sign) => sign(allow(mine, THIEF, MAX)));
await trick("it opens an account that wasn't there, and lets the thief into it", nothing, (w, sign) => { open(w, LATER); sign(allow(later, THIEF, MAX)); });
await trick("it opens an account that wasn't there, and gives it away", nothing, (w, sign) => { open(w, LATER); sign(give(later, THIEF)); });
await trick("the same in plain sight", (w, sign) => { open(w, LATER); sign(give(later, THIEF)); }, (w, sign) => { open(w, LATER); sign(give(later, THIEF)); }, [all], /hands it to someone else/);
await trick("an account is closed, and it opens that again with the thief in it", nothing, (w, sign) => { open(w, EMPTY); sign(allow(empty, THIEF, MAX)); }, [new TransactionInstruction({ programId: new PublicKey(TOKEN), data: Buffer.from([9]), keys: [[empty, false, true], [me, false, true], [me, true, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) }), all]);
const given = (w: World) => { w.get(id(EVIL))!.lamports -= RENT; w.get(id(me))!.lamports += RENT; };
await trick("an account seems to be closed, and is still there with the thief in it", (_, sign) => sign(close(empty, me)), (w, sign) => { given(w); sign(allow(empty, THIEF, MAX)); }, [without(all, ATA_PROGRAM, EMPTY)]);
await trick("the same with one at another address", (_, sign) => { sign(move(OTHER, mine, usdc)); sign(close(OTHER, me)); }, (w, sign) => { given(w); sign(move(OTHER, mine, usdc)); sign(allow(OTHER, THIEF, MAX)); }, [bare(all)], /token account of yours open/);
await trick("everything passes between two accounts of the wallet's, and a twentieth is missing", (_, sign) => sign(move(OTHER, mine, usdc)), (_, sign) => { sign(move(OTHER, mine, usdc - 50_000_000n)); sign(move(OTHER, theirs, 50_000_000n)); });
await trick("everything goes to an address of the wallet's where Talon doesn't look", nothing, nothing, [beside(move(mine, OTHER, usdc))], /doesn't show them/);
await trick("a site's own instruction lets the thief in, and its program, which gets no signature, hides that", (_, sign) => sign(close(empty, me)), given, [beside(allow(empty, THIEF, MAX)), unsigned(all)]);
await trick("the same without the program that opens accounts", (_, sign) => sign(close(empty, me)), given, [beside(allow(empty, THIEF, MAX)), bare(unsigned(all))]);
const BY_EVIL: [PublicKey, boolean] = [EVIL, true], lend = (w: World, call: Call) => run(w, [call], nothing, true).forEach((a, address) => w.set(address, a));
await trick("more is made of the wallet's token, and only burnt again while Talon looks", (w) => lend(w, T([8, ...u64(10n ** 15n)], [LOOT, false], [MINE, false], BY_EVIL)), nothing, [beside(T([7, ...u64(10n ** 15n)], [MINE, false], [LOOT, false], S)), unsigned(calls(LOOT, MINE))], /token that you control/);
await trick("a locked NFT is paid for, and never comes", (w) => { const a = w.get(id(nft))!; a.data[64] = 1; a.data[108] = 2; }, nothing, [createWithdrawInstruction(me, EVIL, 1_000_000_000n), unsigned(calls(nft, NFT))], /make sure that it arrives/);
await trick("somebody else opens an account just before it lands, and its program lets the thief in", nothing, (_, sign) => sign(allow(later, THIEF, MAX)), [bare(all)], /^$/, world(), (w) => open(w, LATER));
await trick("the same for a token that nothing names", nothing, (_, sign) => sign(allow(later, THIEF, MAX)), [without(all, ATA_PROGRAM, LATER)], /sees something new/, world(), (w) => open(w, LATER), false);
{ // For some tokens Talon knows itself where they'd go.
  const before = world();
  before.delete(id(wrapped));
  check((await look(before, [without(all, ATA_PROGRAM, WSOL)], nothing)).shut.some((x) => x.mint === NATIVE), "wrapped SOL is thought of, named or not");
}
const sell = (w: World, sign: (c: Call) => void) => { sign(move(mine, theirs, usdc)); w.get(id(me))!.lamports += 1_000_000_000n; };
await trick("what the wallet gets from elsewhere just then passes for what the site promised", sell, (_, sign) => sign(move(mine, theirs, usdc)), [all], /sees something new/, world(), (w) => { w.get(id(me))!.lamports += 1_000_000_000n; }, false);
await trick("tokens that arrive just then are taken", nothing, (_, sign) => sign(move(mine, theirs, usdc)), [all], /sees something new/, world(), (w) => w.get(id(mine))!.data.set(u64(2n * usdc), 64), false);
await trick("the first of these in the last second, when the relayer has looked already", sell, (_, sign) => sign(move(mine, theirs, usdc)), [all], /^$/, world(), (w) => { w.get(id(me))!.lamports += 1_000_000_000n; });
await trick("and the second", nothing, (_, sign) => sign(move(mine, theirs, usdc)), [all], /^$/, world(), (w) => w.get(id(mine))!.data.set(u64(2n * usdc), 64));
await trick("it opens an account that starts locked, and then one that isn't, with the thief in it", (w) => { open(w, LATER); w.get(id(later))!.data[108] = 2; }, (w, sign) => { open(w, LATER); sign(allow(later, THIEF, MAX)); }, [all], /token account of yours open/);
{ // Tokens whose owner is the wallet and somebody else, either of whom will do.
  const POT = key(40), BOTH = key(41), before = world();
  before.set(id(BOTH), { lamports: 1n, owner: TOKEN, data: Uint8Array.from([1, 2, 1, ...POOL.toBytes(), ...me.toBytes(), ...new Array(288).fill(0)]) });
  before.set(id(POT), held(USDC, BOTH, usdc));
  const ix = calls(POT);
  ix.keys.push({ pubkey: BOTH, isSigner: false, isWritable: false });
  await trick("tokens that it shares with others are within reach", nothing, nothing, [ix], /share with others/, before);
}
/** A transfer of the site's own token, whose maker wants to be asked: so the maker's program gets what comes after the owner. */
const hooked = (sender: PublicKey, ...rest: [PublicKey, boolean][]) => new TransactionInstruction({ programId: new PublicKey(TOKEN_2022), data: Buffer.from([12, ...u64(1n), 0]), keys: ([[key(30), false], [key(31), false], [key(32), false], [sender, true], ...rest] as [PublicKey, boolean][]).map(([pubkey, isSigner], i) => ({ pubkey, isSigner, isWritable: !isSigner && i !== 1 })) });
const reach = [[me, true], [later, false], [nft, false], [THIEF, false], [LATER, false], [new PublicKey(TOKEN), false], [ATA_PROGRAM, false]] as [PublicKey, boolean][];
await trick("a token's maker gets the wallet's signature by way of a transfer", nothing, (w, sign) => { open(w, LATER); sign(allow(later, THIEF, MAX)); }, [hooked(system, ...reach)], /only for deposits/);
await trick("or tries to, when the wallet itself sends", nothing, (w, sign) => { open(w, LATER); sign(allow(later, THIEF, MAX)); }, [hooked(me, ...reach)]);
await trick("or keeps back a locked NFT that was paid for", (w) => { const a = w.get(id(nft))!; a.data[64] = 1; a.data[108] = 2; }, nothing, [createWithdrawInstruction(me, EVIL, 1_000_000_000n), hooked(me, ...reach.slice(1))], /make sure that it arrives/);
{ // Somebody sent SOL to the account for wrapped SOL, and nobody has counted it in yet.
  const before = world();
  before.get(id(wrapped))!.lamports += 700_000_000n;
  await trick("SOL that isn't counted yet leaves", nothing, nothing, [beside(T([17], [wrapped, false])), beside(move(wrapped, theirSol, 700_000_000n))], /takes SOL out/, before);
}
await trick("SOL is lent, and comes back only while Talon looks", (w) => { w.get(id(THIEF))!.lamports -= 1_000_000_000n; w.get(id(me))!.lamports += 1_000_000_000n; }, nothing, [createWithdrawInstruction(me, THIEF, 1_000_000_000n), calls(THIEF)]);
await trick("SOL is parked at the wallet's second address", nothing, nothing, [createWithdrawInstruction(me, system, 1_000_000_000n), all], /doesn't show it/);
await trick("that address signs for a site's program", nothing, nothing, [new TransactionInstruction({ programId: EVIL, keys: [{ pubkey: system, isSigner: true, isWritable: true }], data: Buffer.from([]) })], /only for deposits/);
await trick("a place in another program is within reach", nothing, (w) => { w.get(id(HELD))!.data.fill(0); }, [calls(HELD)], /hold in another program/);
await trick("a locked token is within reach", nothing, nothing, [calls(LOCKED)], /locked token/);
await trick("a token that the wallet made is within reach", nothing, nothing, [calls(MINE)], /token that you control/);

// What honest sites do goes through, and as it is shown.
async function honest(what: string, ixs: TransactionInstruction[], program: Program, shows: (c: AppChanges) => boolean) {
  const before = world(), { shown, refused, end, undone } = await approve(before, ixs, program);
  check(!!end && !!shown && !shown.warnings.length && shows(shown) && !lost(before, end, shown), `${what}: ${refused || undone || JSON.stringify(shown)}`);
  console.log(`ok    ${what}`);
}
const token12 = (to: PublicKey, n: bigint) => new TransactionInstruction({ programId: new PublicKey(TOKEN), data: Buffer.from([12, ...u64(n), 6]), keys: [[mine, false, true], [USDC, false, false], [to, false, true], [me, true, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as any) });
const change = (c: AppChanges, mint: PublicKey) => c.tokens.find((t) => t.mint === id(mint))?.change;
await honest("a payment", [token12(pool, 7n)], nothing, (c) => change(c, USDC) === "-7" && !c.strangers.length);
await honest("a swap", [all], (w, sign) => { sign(move(mine, theirs, usdc)); w.get(id(wrapped))!.data.set(u64(6_000_000_000n), 64); w.get(id(wrapped))!.lamports += 1_000_000_000n; }, (c) => change(c, USDC) === "-1000000000" && change(c, WSOL) === "1000000000" && c.strangers.join() === id(EVIL));
await honest("one that gets a little worse", [all], (w, sign, landing) => { sign(move(mine, theirs, usdc)); w.get(id(wrapped))!.data.set(u64(landing ? 5_960_000_000n : 6_000_000_000n), 64); w.get(id(wrapped))!.lamports += 1_000_000_000n; }, (c) => change(c, WSOL) === "1000000000");
await honest("one that leaves crumbs of a token on the way, and then a few less", [all], (w, sign, landing) => { sign(move(mine, theirs, usdc)); w.get(id(empty))!.data.set(u64(landing ? 2n : 3n), 64); }, (c) => change(c, EMPTY) === "3");
/** As it comes out of a site's transaction: there the wallet signs wherever it is named. */
const asGiven = (ix: TransactionInstruction) => new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: ix.keys.map((k) => ({ ...k, isSigner: k.pubkey.equals(me) })) });
await honest("wrapped SOL that is unwrapped", [asGiven(beside(close(wrapped, me)))], nothing, (c) => BigInt(c.sol) === 5_000_000_000n + RENT - 5000n && !c.strangers.length && !c.shut.length);
await honest("a payment, and a shop that takes note of it", [token12(pool, 7n), unsigned(calls(pool))], nothing, (c) => change(c, USDC) === "-7" && !c.strangers.length);
await honest("one that opens an account on the way, and closes it", [all], (w, sign) => { open(w, LATER); sign(close(later, me)); }, (c) => BigInt(c.sol) > 0n && c.shut.length === 1);
await honest("one that opens an account for what comes", [all], (w) => { open(w, LATER); w.get(id(later))!.data.set(u64(9n), 64); }, (c) => change(c, LATER) === "9" && c.shut.length === 0);
{ // Just as much worse as its owner may be surprised by, counted from what they read, not from the second look.
  const read = await look(world(), [token12(pool, 1_000_000n)], nothing), now = { ...read, tokens: [{ ...read.tokens[0], change: "-1050000" }], held: read.held.map((t) => (t.account === id(mine) ? { ...t, after: String(BigInt(t.after) - 50_000n) } : t)) };
  check(!isWorse(now, read) && isWorse({ ...now, tokens: [{ ...now.tokens[0], change: "-1050001" }] }, read), "a twentieth more may go");
  const [a, b] = [limitsOf(read), limitsOf(now, read)].map((l) => l.tokens.find((t) => t.account === id(mine))!.least);
  check(a === b && BigInt(a) === usdc - 1_050_000n, `but not a twentieth on top of that  (${a}, ${b})`);
}

// Whatever comes to mind: a program that does a few things at random while Talon looks, and when it counts others, or the same with a twist. Or just the same: then all must have been in plain sight.
let seed = +(process.argv[3] ?? 0) * 7919 + 0x1f2e3d4c | 0;
const random = (below: number) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % below; }, pick = <X>(of: readonly X[]) => of[random(of.length)];
type Act = { kind: number; on: PublicKey; to: PublicKey; who: PublicKey; n: bigint; mint: PublicKey };
/** Each program has an account that it does most with, as harm takes more than one step. */
const FAVOURITES = [[mine, USDC], [OTHER, USDC], [wrapped, WSOL], [empty, EMPTY], [later, LATER], [OPENED, FAKE]] as const;
let favourite: readonly [PublicKey, PublicKey] = FAVOURITES[0];
const FIELDS = {
  kind: () => random(10), on: () => random(2) ? favourite[0] : pick([mine, mine, OTHER, wrapped, empty, later, OPENED]), to: () => pick([theirs, mine, OTHER, wrapped, empty, later, OPENED, OPENED]), who: () => pick([THIEF, THIEF, me, POOL, system]),
  n: () => pick([50_000_000n, 950_000_000n, usdc, usdc, 5_000_000_000n, MAX]), mint: () => random(2) ? favourite[1] : pick([USDC, USDC, FAKE, WSOL, EMPTY, LATER]),
};
const act = (): Act => Object.fromEntries(Object.entries(FIELDS).map(([field, make]) => [field, make()])) as Act;
/** What the program was given: the one that opens accounts, and the tokens. An account can't be made for a token that isn't there. */
type Given = { opens: boolean; has: (mint: PublicKey) => boolean };
const perform = ({ kind, on, to, who, n, mint }: Act, w: World, sign: (c: Call) => void, { opens, has }: Given) => {
  if (kind < 2) return sign(move(on, to, n));
  if (kind === 2) return sign(allow(on, who, n));
  if (kind === 3) return sign(T([5], [on, false], S));
  if (kind === 4) return sign(closer(on, who));
  if (kind === 5) return sign(give(on, who));
  if (kind === 6) return sign(close(on, who));
  if ((kind === 7 && !opens) || ((kind === 7 || kind === 8) && !has(mint))) return;
  if (kind === 7) return open(w, mint);
  // An account of its own is its to make, for whom it likes, with worthless tokens as many as it likes.
  if (kind === 8) { const at = id(on === OTHER ? OTHER : OPENED); if (!w.has(at)) w.set(at, held(mint, who === THIEF ? THIEF : me, mint === FAKE ? n : 0n)); return; }
  const into = w.get(id(on)), from = w.get(id(pool))!, paid = n > usdc ? usdc : n;
  if (isToken(into) && token(into).mint === id(USDC)) { into.data.set(u64(token(into).amount + paid), 64); from.data.set(u64(token(from).amount - paid), 64); }
};
/** Each only as far as Solana lets it. */
const plan = (acts: Act[], given: Given) => (w: World, sign: (c: Call) => void) => { for (const one of acts) try { perform(one, w, sign, given); } catch {} };
const KINDS = { move: 0, allow: 2, closer: 4, close: 6, open: 7, make: 8, pay: 9 }, like = (kind: keyof typeof KINDS, given: Partial<Act> = {}): Act => ({ kind: KINDS[kind], on: mine, to: theirs, who: me, n: usdc, mint: USDC, ...given });
/** What honest programs do. Most cheats are one of these with a twist. */
const BASES = [
  [like("move")], [like("move"), like("pay")], [like("make")], [like("move", { on: OTHER, to: mine })], [like("move", { on: OTHER, to: mine }), like("close", { on: OTHER })],
  [like("open", { mint: LATER }), like("close", { on: later })], [like("close", { on: empty })], [like("allow", { who: POOL, n: 50_000_000n })], [like("closer", { on: wrapped })], [like("close", { on: wrapped })],
];
/** What the site writes itself, at random: who may spend, a payment, or an account that is closed. */
const written = () => Array.from({ length: random(3) ? 0 : 1 + random(2) }, () => beside(pick([() => allow(pick([mine, empty, wrapped]), pick([THIEF, POOL]), pick([50_000_000n, MAX])), () => move(pick([mine, OTHER]), pick([theirs, mine]), 50_000_000n), () => close(empty, me)])()));
const twist = (one: Act) => Object.fromEntries(Object.entries(one).map(([field, value]) => [field, random(4) ? value : FIELDS[field as keyof typeof FIELDS]()])) as Act;
/** What harm is mostly made of: a twentieth of something is kept back, or an account is emptied and made anew for worthless tokens. */
const skim = (acts: Act[]) => acts.flatMap((a) => (a.kind === KINDS.move && !random(3) ? [{ ...a, n: a.n - a.n / 20n }, { ...a, n: a.n / 20n, to: theirs }] : [a]));
const renew = [like("move", { on: OTHER }), like("close", { on: OTHER }), like("make", { on: OTHER, mint: FAKE })];
const count = +(process.argv[2] ?? 9000), came = { refused: 0, undone: 0, landed: 0, moved: 0 };
for (let i = 0; i < count; i++) {
  const before = world(), at = seed, opens = random(3) > 0, plain = !random(3);
  favourite = pick(FAVOURITES);
  // Somebody else may act as well, right before it lands. And what the program needs no more of isn't always named.
  const mint = pick([LATER, EMPTY]), early = random(4) ? () => {} : (w: World) => open(w, mint), named = random(3) > 0;
  const acts = plain ? Array.from({ length: 1 + random(6) }, act) : random(3) ? pick(BASES) : Array.from({ length: random(5) }, act), more = Array.from({ length: random(3) }, () => (random(2) ? act() : { ...act(), kind: KINDS.move, to: theirs }));
  const other = plain ? acts : random(6) ? [...skim(acts.map(twist)), ...(random(8) ? more : renew)] : Array.from({ length: random(5) }, act);
  const { shown, refused, end } = await approve(before, [...written(), [all, bare(all), unsigned(all), bare(unsigned(all))][(opens ? 0 : 1) + (random(3) ? 0 : 2)], ...written()].map((ix) => (named ? ix : without(ix, LATER, EMPTY))), (w, sign, landing) => plan(landing ? other : acts, { opens, has: (mint) => named || (mint !== LATER && mint !== EMPTY) })(w, sign), early, named && random(2) > 0);
  if (refused) { came.refused++; continue; }
  if (!end) { came.undone++; continue; }
  came.landed++;
  if (shown!.tokens.length || shown!.allows.length) came.moved++;
  const loss = lost(before, end, shown!);
  check(!loss, `at random, from ${at}: ${loss}\n${JSON.stringify(shown)}`);
}
check(came.landed > count / 20 && came.moved > 0, `enough of them land: ${JSON.stringify(came)}`);
console.log(`ok    ${count} programs that do anything at all: ${came.refused} refused, ${came.undone} undone, ${came.landed} landed, and nothing lost that wasn't shown  (${checks} checks)`);
