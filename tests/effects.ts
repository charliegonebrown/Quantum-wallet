/**
 * What Talon says a transaction does to a wallet (lib/effects.ts), from made-up
 * accounts: no Solana needed. Run with bun, or node with type stripping.
 */
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "../lib/account";
import { isWorse, limitsOf, readLimits, type AppChanges } from "../lib/app-tx";
import { SYSTEM, TOKEN, TOKEN_2022, effects, isShared, stockIn, type State, type Watched } from "../lib/effects";
import { tokenAccount } from "../lib/token";

let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };
const key = (n: number) => new Uint8Array(32).map((_, i) => (i * 7 + n * 31 + 1) & 255), text = (k: Uint8Array) => new PublicKey(k).toBase58();
const [VECTOR, SYS, FRIEND, THIEF, MINT, OTHER_PROGRAM] = [1, 2, 3, 4, 5, 6].map(key);
const wallet = { vector: text(VECTOR), system: text(SYS) };
const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
const option = (k: Uint8Array | null) => (k ? [1, 0, 0, 0, ...k] : new Array(36).fill(0));
const RENT = 2_039_280n;
type Account = { owner?: Uint8Array; mint?: Uint8Array; amount?: bigint; delegate?: Uint8Array | null; delegated?: bigint; closer?: Uint8Array | null; state?: number; extra?: number[]; lamports?: bigint; program?: string };
const token = ({ owner = VECTOR, mint = MINT, amount = 100n, delegate = null, delegated = 0n, closer = null, state = 1, extra = [], lamports = RENT, program = TOKEN }: Account = {}): State =>
  ({ lamports, owner: program, data: Uint8Array.from([...mint, ...owner, ...u64(amount), ...option(delegate), state, ...new Array(12).fill(0), ...u64(delegated), ...option(closer), ...extra]) });
const mint = (authority: Uint8Array | null, supply = 5n, freeze: Uint8Array | null = null): State =>
  ({ lamports: 1_461_600n, owner: TOKEN, data: Uint8Array.from([...option(authority), ...u64(supply), 6, 1, ...option(freeze)]) });
const vector = (lamports: bigint, nonce = 9, rest = 3): State => ({ lamports, owner: PROGRAM_ID.toBase58(), data: new Uint8Array(1136).fill(rest).fill(nonce, 0, 32) });
const plain = (lamports: bigint): State => ({ lamports, owner: SYSTEM, data: new Uint8Array() });
const held = (k: Uint8Array | null, lamports = 10n, tail = 0): State => ({ lamports, owner: text(OTHER_PROGRAM), data: Uint8Array.from([1, 2, 3, ...(k ?? new Array(32).fill(0)), tail]) });
let n = 0;
/** An account of a new address, before and after. */
const at = (before: State, after: State): Watched => ({ address: text(new Uint8Array(32).fill(200).fill(++n & 255, 0, 1).fill((n >> 8) & 255, 1, 2).fill(n >> 16, 2, 3)), before, after });
const me = (before: State, after: State): Watched => ({ address: wallet.vector, before, after });
const of = (...watched: Watched[]) => effects(watched, wallet, { there: true, signs: true });
const known = (...watched: Watched[]) => effects(watched, wallet, { there: false, signs: false }).warnings, unsigned = (...watched: Watched[]) => effects(watched, wallet, { there: true, signs: false }).warnings;
const quiet = (...watched: Watched[]) => { const e = of(...watched); return !e.refusal && !e.warnings.length && !e.allows.length; };

check(token()!.data.length === 165 && mint(null)!.data.length === 82, "the test's accounts have the real sizes");

// SOL and tokens, wherever in the transaction they are.
check(of(me(vector(500n), vector(300n))).sol === -200n, "SOL that leaves the wallet");
check(of({ address: wallet.system, before: plain(5n), after: null }, me(vector(1n), vector(4n))).sol === -2n, "SOL at both of its addresses");
for (const place of [0, 1, 39, 40, 41, 63]) {
  const all = Array.from({ length: 63 }, () => at(plain(1n), plain(1n)));
  all.splice(place, 0, at(token({ amount: 700n }), token({ amount: 0n })));
  const { tokens } = of(...all);
  check(tokens.length === 1 && tokens[0].before === 700n && tokens[0].after === 0n, `tokens that leave from account ${place} of 64`);
}
check(of(at(token({ owner: FRIEND }), token({ owner: FRIEND, amount: 9n }))).tokens.length === 0, "someone else's tokens aren't the wallet's");
check(of(at(null, token({ amount: 8n }))).tokens[0].after === 8n, "a token account opened for the wallet");
check(of(at(token({ amount: 8n }), null)).tokens[0].after === 0n, "one that is emptied and closed");
check(of(at(token(), null)).gone[0].mint === text(MINT) && of(at(token(), plain(1n))).gone.length === 1 && !of(at(token(), token()), at(token({ owner: FRIEND }), null), at(null, null)).gone.length, "and that it is gone, so that it can be held to that");

// Control of a token account.
const allows = (before: Account, after: Account) => of(at(token(before), token(after))).allows;
check(allows({}, { delegate: THIEF, delegated: 50n })[0].to === text(THIEF), "a new delegate");
check(allows({ delegate: FRIEND, delegated: 50n }, { delegate: THIEF, delegated: 50n })[0].to === text(THIEF), "a delegate swapped for another");
check(allows({ delegate: FRIEND, delegated: 50n }, { delegate: FRIEND, delegated: 51n })[0].amount === 51n, "the same delegate, allowed more");
check(!allows({ delegate: FRIEND, delegated: 50n }, { delegate: FRIEND, delegated: 50n }).length, "a delegate that stays as it was");
check(!allows({ delegate: FRIEND, delegated: 50n }, { delegate: FRIEND, delegated: 20n, amount: 70n }).length, "one that used some of what it may");
check(!allows({ delegate: FRIEND, delegated: 50n }, {}).length && !allows({}, { delegate: SYS, delegated: 9n }).length, "a delegate taken away, or that is the wallet itself");
check(of(at(null, token({ delegate: THIEF, delegated: 1n }))).allows.length === 1, "a delegate on an account that is opened");
const warns = (before: State, after: State, what: RegExp) => of(at(before, after)).warnings.some((w) => what.test(w));
const refuses = (before: State, after: State, what: RegExp) => what.test(of(at(before, after)).refusal ?? "");
check(refuses(token(), token({ closer: THIEF }), /close one of your/) && refuses(null, token({ closer: THIEF, amount: 0n }), /close one of your/), "a new close authority");
check(refuses(token({ closer: FRIEND }), token({ closer: THIEF }), /close one of your/), "a close authority swapped for another");
check(quiet(at(token({ closer: FRIEND }), token({ closer: FRIEND }))) && quiet(at(token({ closer: FRIEND }), token())), "one that stays, or goes");
check(/hands one of your token accounts/.test(of(at(token(), token({ owner: THIEF }))).refusal ?? ""), "a token account given away is refused");
check(of(at(token(), token({ owner: THIEF }))).tokens[0].after === 0n, "and what was in it counts as gone");
const PLACE = tokenAccount(new PublicKey(VECTOR), new PublicKey(MINT)).toBase58(), place = (before: State, after: State) => of({ address: PLACE, before, after }).refusal;
check(/opens one of your token accounts/.test(place(null, token({ owner: THIEF })) ?? "") && !!place(plain(1n), token({ owner: THIEF })), "the place where people send a token to this wallet, opened for someone else");
check(!place(null, token()) && !place(token({ owner: THIEF }), token({ owner: THIEF })) && !of(at(null, token({ owner: THIEF }))).refusal, "but not if it is the wallet's, was theirs before, or is another address");
check(/doesn't show them/.test(of(at(token(), token({ amount: 101n }))).refusal ?? "") && !!of(at(null, token())).refusal && !of(at(token(), token()), at(token(), token({ amount: 9n })), at(null, token({ amount: 0n }))).refusal, "tokens that arrive anywhere else, where Talon doesn't look for them, but not ones that leave there");
check(warns(token(), token({ state: 2 }), /freezes/), "a token account that is frozen");
check(warns(token({ state: 2 }), token({ state: 2 }), /locked token/) && warns(token({ state: 2 }), token({ state: 2, amount: 0n }), /locked token/), "a locked one within reach, which nothing at the end can check");
check(warns(null, token({ state: 2, amount: 1n }), /make sure that it arrives/) && warns(null, token({ state: 2, amount: 0n }), /token account of yours open/), "and one that is to come, or to be opened");
check(warns(token({ lamports: RENT + 9n }), token(), /takes SOL out/) && quiet(at(token({ lamports: RENT + 9n, mint: new PublicKey("So11111111111111111111111111111111111111112").toBytes() }), token({ amount: 91n, mint: new PublicKey("So11111111111111111111111111111111111111112").toBytes() }))), "SOL that was sent to a token account by mistake, and is taken");

// Deposits of accounts that close.
check(warns(token({ amount: 0n }), null, /deposit/), "a closed account whose deposit goes elsewhere");
check(quiet(me(vector(9_000_000n), vector(7_995_000n))) && quiet(me(vector(9_000n), vector(4_000n)), at(token(), token({ amount: 1n }))), "SOL or tokens that are paid, with no account closed, need no warning");
check(quiet(at(token({ amount: 0n }), null), me(vector(0n), vector(RENT - 5_000n))), "one whose deposit comes back, less the network fee");
check(warns(token({ amount: 0n }), plain(1n), /deposit/), "a closed account that someone put a little SOL in");

// Token-2022, whose accounts can be longer.
const long = (o: Account) => token({ ...o, program: TOKEN_2022, extra: [2, 7, 0, 0, 0] });
check(of(at(long({ amount: 3n }), long({ amount: 1n }))).tokens[0].after === 1n, "a Token-2022 account with more in it");
// Tokens that nobody can send, as badges are: after two other things that Token-2022 wrote there.
const badge = (o: Account) => token({ ...o, program: TOKEN_2022, extra: [2, 7, 0, 0, 0, 2, 0, 8, 0, ...u64(13n), 13, 0, 0, 0] });
check(of(at(badge({}), badge({}))).held[0].locked && !of(at(long({}), long({}))).held[0].locked && !of(at(token({ extra: [2, 13, 0, 0, 0], program: TOKEN_2022 }), null)).held.length, "a token that nobody can send counts as locked");
check(warns(badge({}), badge({}), /locked token/) && warns(null, badge({ amount: 1n }), /make sure that it arrives/) && !of(at(badge({}), badge({}))).warnings.some((w) => /freezes/.test(w)), "and that is said of it");
check(!of(at(token({ program: TOKEN_2022, extra: [2, 13] }), token({ program: TOKEN_2022, extra: [2, 9, 0, 255, 255, 13, 0] }))).held[0].locked, "one that is cut short isn't read any further");
const bigMint: State = { lamports: 1n, owner: TOKEN_2022, data: Uint8Array.from([...option(VECTOR), ...u64(5n), 6, 1, ...option(null), ...new Array(83).fill(0), 1, 9, 9]) };
check(!!of(at(bigMint, { ...bigMint, data: Uint8Array.from([...option(THIEF), ...bigMint.data.slice(36)]) })).refusal, "a Token-2022 mint given away is refused");

// Tokens that the wallet made.
check(/control of a token/.test(of(at(mint(VECTOR), mint(THIEF))).refusal ?? "") && !!of(at(mint(FRIEND, 1n, VECTOR), mint(FRIEND, 1n, null))).refusal, "a token's authority given away is refused");
check(warns(mint(VECTOR, 5n), mint(VECTOR, 6n), /makes more/), "more made of a token that the wallet controls");
check(quiet(at(mint(FRIEND, 5n), mint(FRIEND, 6n))) && warns(mint(VECTOR), mint(VECTOR), /could also change a token/), "more made of somebody else's, and one of its own within reach");

// What others let the wallet spend.
const lent = (amount: bigint) => token({ owner: FRIEND, delegate: VECTOR, delegated: 50n, amount });
check(warns(lent(90n), lent(40n), /spends tokens that someone else lets you/) && unsigned(at(lent(90n), lent(90n))).some((w) => /could also spend tokens that someone else/.test(w)) && !known(at(lent(90n), lent(90n))).length, "tokens of someone else that the wallet may spend");
const ours = new Set([wallet.vector, wallet.system]), any = text(THIEF);
check(stockIn(wallet.vector, vector(7n), ours) === 7n && stockIn(wallet.system, null, ours) === 0n && stockIn(any, token({ amount: 9n }), ours) === 9n && stockIn(any, token({ owner: SYS, state: 2 }), ours) === 100n && stockIn(any, token({ owner: FRIEND }), ours) === null && stockIn(any, mint(VECTOR), ours) === null && stockIn(any, plain(5n), ours) === null, "what the wallet has, by account");
const shared = (...who: Uint8Array[]) => Uint8Array.from([1, who.length, 1, ...who.flatMap((k) => [...k]), ...new Array(32 * (11 - who.length)).fill(0)]);
check(isShared(shared(FRIEND, VECTOR), ours) && !isShared(shared(FRIEND, THIEF), ours) && !isShared(token()!.data, ours), "an owner that is the wallet and others together");

// What other programs keep for the wallet.
check(warns(held(VECTOR), held(THIEF), /gives away/) && warns(held(VECTOR), null, /gives away/) && warns(held(SYS), held(null), /gives away/), "something held elsewhere that is closed or given away");
check(warns(held(VECTOR), { ...held(VECTOR)!, owner: text(THIEF) }, /gives away/), "or that changes its program");
check(warns(held(VECTOR), held(VECTOR, 10n, 9), /can't read/) && warns(held(VECTOR), held(VECTOR, 9n), /can't read/), "something held elsewhere that changes, or loses SOL");
check(warns(held(VECTOR), held(VECTOR), /could also change something/) && warns(held(VECTOR), held(VECTOR, 11n), /could also change something/), "or is only within reach: another time it may");
check(quiet(at(held(FRIEND), held(THIEF))), "and nothing said of what isn't the wallet's");
check(!known(at(held(VECTOR), held(VECTOR)), at(mint(VECTOR), mint(VECTOR)), at(token({ state: 2 }), token({ state: 2 }))).length && known(at(held(VECTOR), held(VECTOR, 10n, 9))).length === 1, "Solana's own programs do what they say, so only what does happen is worth a word");
check(unsigned(at(mint(VECTOR), mint(VECTOR)), at(token({ state: 2 }), token({ state: 2 })), at(null, token({ state: 2, amount: 1n }))).length === 3 && !unsigned(at(held(VECTOR), held(VECTOR))).length, "a program without the wallet's signature can hide what the site's own instructions do, but gets at nothing in other programs");

// The wallet itself.
check(quiet(me(vector(9n, 1), vector(9n, 2))), "its nonce moves with every transaction");
check(/wallet's key/.test(of(me(vector(9n), vector(9n, 9, 4))).refusal ?? "") && !!of(me(vector(9n), null)).refusal, "a change of its key, or its end, is refused");
check(!!of({ address: wallet.system, before: null, after: { lamports: 1n, owner: text(THIEF), data: new Uint8Array() } }).refusal, "its other address handed to a program is refused");
check(/doesn't show it/.test(of(me(vector(9n), vector(4n)), { address: wallet.system, before: null, after: plain(5n) }).refusal ?? "") && quiet(me(vector(9n), vector(9n)), { address: wallet.system, before: plain(5n), after: plain(5n) }), "and so is SOL that stays there, where no balance shows it");

// Token accounts that the transaction reaches, for what must be left in them.
const reach = (before: Account | null, after: Account | null) => of(at(before && token(before), after && token(after))).held[0];
check(reach({}, {}).spender === null && reach({}, {}).unclosable && reach({}, { closer: VECTOR }).unclosable && reach({}, {}).after === 100n, "one that stays as it is, and is the wallet's alone");
const into = reach({}, { delegate: FRIEND, delegated: 7n }).spender;
check(into?.to === text(FRIEND) && into.amount === 7n && !reach({ closer: FRIEND }, { closer: FRIEND }).unclosable && reach({ delegate: FRIEND }, {}).spender === null, "one that somebody else is let into, or out of");
check(reach({}, null) === undefined && reach({ owner: FRIEND }, { owner: FRIEND }) === undefined && reach({ state: 2 }, { state: 2 }).locked, "not one that is gone, or someone else's");

// What must be left: as shown, or a twentieth of the change worse.
const shown = (sol: string, left: string, before: string, after: string, locked = false): AppChanges => ({ sol, left, tokens: before === after ? [] : [{ mint: text(MINT), change: String(BigInt(after) - BigInt(before)), decimals: 6 }], allows: [], warnings: [], strangers: [], shut: [], stock: {}, held: [{ account: text(THIEF), mint: text(MINT), program: TOKEN, decimals: 6, before, after, locked, spender: null, unclosable: false }] });
const must = (c: AppChanges) => { const l = limitsOf(c); return [l.sol, l.tokens[0]?.least].join(); };
check(must(shown("-5000", "900", "70", "70")) === "900,70", "nothing but the network fee: exactly that");
check(must(shown("-1005000", "9000000", "0", "2000")) === "8950000,1900", "a swap: a twentieth either way");
check(must(shown("-5000", "0", "2000", "1000")) === "0,950" && must(shown("-2000005000", "10", "1", "0")) === "0,0", "never less than nothing");
check(limitsOf(shown("0", "0", "1", "1", true)).tokens.length === 0, "nothing of an account that is locked");
const good = limitsOf(shown("-5000", "900", "70", "70"));
check(JSON.stringify(readLimits(JSON.parse(JSON.stringify({ ...good, more: 1 })))) === JSON.stringify(good), "limits are read as they were written, and nothing with them");
const not = (raw: unknown) => { try { readLimits(raw); return false; } catch { return true; } };
const but = (change: object) => ({ ...good, tokens: [{ ...good.tokens[0], ...change }] });
check([null, {}, { sol: "1" }, { sol: "1", tokens: [] }, { sol: "1", shut: [] }, { ...good, sol: 1 }, { ...good, sol: "-1" }, { ...good, sol: "18446744073709551616" }, { ...good, tokens: Array(41).fill(good.tokens[0]) }, { ...good, shut: Array(21).fill({ mint: text(MINT), deposit: "1" }) }, { ...good, shut: [{ mint: "x", deposit: "1" }] }, { ...good, shut: [{ mint: text(MINT), deposit: 1 }] }, but({ program: SYSTEM }), but({ account: "x" }), but({ mint: 5 }), but({ decimals: 1.5 }), but({ decimals: 256 }), but({ least: "1e3" }), but({ spender: undefined }), but({ spender: 1 }), but({ spender: { to: "x", amount: "1" } }), but({ spender: { to: text(FRIEND), amount: 1 } }), but({ unclosable: undefined })].every(not), "anything else isn't limits");

check(readLimits(but({ spender: { to: text(FRIEND), amount: "7", more: 1 } })).tokens[0].spender?.amount === "7", "someone who may spend, and how much");

// Looked at once more, when its owner has read it and says yes.
const read = (sol: string, change: string | null, allows: AppChanges["allows"] = [], warnings: string[] = [], decimals = 6): AppChanges => ({ sol, left: "0", held: [], strangers: [], shut: [], stock: {}, tokens: change === null ? [] : [{ mint: text(MINT), change, decimals }], allows, warnings });
const friend = (amount: string) => [{ mint: text(MINT), to: text(FRIEND), amount, decimals: 6 }];
check(!isWorse(read("-5000", "1000"), read("-5000", "1000")) && !isWorse(read("-5000", "950"), read("-5000", "1000")) && !isWorse(read("-4000", "9000"), read("-1005000", "1000")), "the same, a little worse, or better");
check(isWorse(read("-5000", "949"), read("-5000", "1000")) && isWorse(read("-1106000", "1000"), read("-1005000", "1000")) && isWorse(read("-5000", null), read("-5000", "1000")) && isWorse(read("-5000", "-1"), read("-5000", null)), "much less comes, more goes, it doesn't come at all, or something else goes");
const nft = (change: string | null) => read("-5000", change, [], [], 0);
check(!isWorse(read("-5000", null), read("-5000", "100")) && isWorse(read("-5000", null), read("-5000", "101")) && isWorse(read("-5000", "-1"), read("-5000", "100")) && isWorse(nft(null), nft("1")), "crumbs needn't come, but none may go, and an NFT is no crumb");
check(limitsOf(shown("-5000", "0", "70", "73")).tokens[0].least === "70" && limitsOf({ ...shown("-5000", "0", "0", "1"), held: shown("-5000", "0", "0", "1").held.map((t) => ({ ...t, decimals: 0 })) }).tokens[0].least === "1", "and Solana holds it to that");
check(isWorse(read("-5000", null, friend("2")), read("-5000", null)) && isWorse(read("-5000", null, friend("2")), read("-5000", null, friend("1"))) && !isWorse(read("-5000", null, friend("1")), read("-5000", null, friend("2"))), "someone is let in, or may spend more");
check(isWorse(read("-5000", null, [], ["a"]), read("-5000", null, [], ["b"])) && !isWorse(read("-5000", null), read("-5000", null, [], ["b"])), "or there is more to say");

// Whatever a program writes, reading it can't fail.
let seed = 0x2545f491;
const random = (below: number) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % below; };
for (let i = 0; i < 20_000; i++) {
  const any = (): State => (random(5) === 0 ? null : { lamports: BigInt(random(1e6)), owner: [TOKEN, TOKEN_2022, text(OTHER_PROGRAM), SYSTEM][random(4)], data: Uint8Array.from({ length: [0, 31, 82, 164, 165, 166, 170, 355, 400][random(9)] }, () => random(3)).fill(1, 0, random(9)) });
  const e = of(at(any(), any()), at(any(), any()), me(any(), any()));
  check(typeof e.sol === "bigint" && Array.isArray(e.warnings), "any bytes");
}
console.log(`ok    what a transaction does is told as it is  (${checks} checks)`);
