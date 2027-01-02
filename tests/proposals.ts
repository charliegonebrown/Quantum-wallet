/**
 * What Talon makes of a council's proposals (lib/council.ts, lib/chain.ts), if
 * whoever may propose has bad intentions: nothing may pass for something else,
 * hide something else, or stop everybody from seeing. Against a pretend node
 * with accounts as Squads writes them, since no validator could hold as many.
 * That Solana does what Talon reads is in tests/council.ts.
 *
 *   NEXT_PUBLIC_COUNCIL=HB1m8uu3j3sQ9QGh3FfEXcu5L35JYWC2B9UmFaWAYYLr bun tests/proposals.ts
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes, hexToBytes } from "@noble/hashes/utils";
import { FALCON512, PROGRAM_ID, falconAccount } from "../lib/account";
import { encodeIx, readAppIxs } from "../lib/app-tx";
import { councilNow, type Proposal } from "../lib/chain";
import { EVERYTHING, NO_VOTE, SQUADS, changeAt, propose, readChange, seatOf, vote, votesAt, type Change } from "../lib/council";
import { toBase64 } from "../lib/encoding";
import { NETWORK } from "../lib/network";
import { LOADER, PROGRAM_NAMES, programData } from "../lib/programs";
import builds from "../lib/programs.json";
import { arrange, waitingFor, type Updates } from "../lib/updates";
import { prepareVault } from "../lib/vault-ops";

let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; console.log(`ok    ${what}`); };
const key = (n: number) => new PublicKey(sha256(Uint8Array.of(n & 255, n >> 8))), id = (k: PublicKey) => k.toBase58() as string;
const mark = (name: string) => sha256(new TextEncoder().encode(`account:${name}`)).slice(0, 8);
const int = (n: number, size: number) => { const b = new Uint8Array(size); let v = BigInt(n); for (let i = 0; i < size; i++, v >>= 8n) b[i] = Number(v & 255n); return b; };
const COUNCIL = key(200), at = id(COUNCIL), seat = id(seatOf(COUNCIL)), [A, B, C, GITHUB, THIEF] = [1, 2, 3, 4, 5].map(key), NOW = Math.floor(Date.now() / 1000), HOUR = 3600;
if (NETWORK.council !== at) throw new Error(`NEXT_PUBLIC_COUNCIL has to be ${at}`);

// ── A pretend node ───────────────────────────────────────────────────

type State = "draft" | "open" | "declined" | "approved" | "running" | "done" | "stopped";
const STATES = ["draft", "open", "declined", "approved", "running", "done", "stopped"];
const accounts = new Map<string, { owner: string; data: Uint8Array }>();
let calls = 0, sent = 0;
globalThis.fetch = (async (_: unknown, init: { body: string }) => {
  const { method, params } = JSON.parse(init.body), slice = params[1]?.dataSlice;
  const shown = (address: string) => { const a = accounts.get(address); return a ? { lamports: 1, owner: a.owner, space: a.data.length, data: [toBase64(slice ? a.data.slice(slice.offset, slice.offset + slice.length) : a.data), "base64"] } : null; };
  const fits = (data: Uint8Array, f: { memcmp: { offset: number; bytes: string; encoding: string } }) => Uint8Array.from(atob(f.memcmp.bytes), (c) => c.charCodeAt(0)).every((byte, i) => data[f.memcmp.offset + i] === byte);
  const result = method === "getAccountInfo" ? { value: shown(params[0]) } : method === "getMultipleAccounts" ? { value: params[0].map(shown) }
    : method === "getProgramAccounts" ? [...accounts].filter(([, a]) => a.owner === params[0] && params[1].filters.every((f: Parameters<typeof fits>[1]) => fits(a.data, f))).map(([pubkey]) => ({ pubkey, account: shown(pubkey) })) : undefined;
  if (result === undefined) throw new Error(method);
  const text = JSON.stringify({ result });
  calls++; sent += text.length;
  return new Response(text);
}) as unknown as typeof fetch;

function council(proposals: number, settled = 0) {
  const members = [[A, EVERYTHING], [B, EVERYTHING], [C, EVERYTHING], [GITHUB, NO_VOTE]] as [PublicKey, number][];
  accounts.set(at, { owner: id(SQUADS), data: concatBytes(mark("Multisig"), key(199).toBytes(), new Uint8Array(32), int(2, 2), int(24 * HOUR, 4), int(proposals, 8), int(settled, 8), Uint8Array.of(0, 254), int(4, 4), ...members.flatMap(([k, may]) => [k.toBytes(), Uint8Array.of(may)]), new Uint8Array(66)) });
}
function proposal(index: number, state: State, when: number, approved: PublicKey[], what: Uint8Array | null) {
  accounts.set(id(votesAt(COUNCIL, index)), { owner: id(SQUADS), data: concatBytes(mark("Proposal"), COUNCIL.toBytes(), int(index, 8), Uint8Array.of(STATES.indexOf(state)), ...(state === "running" ? [] : [int(when, 8)]), Uint8Array.of(255), ...[approved, [], []].flatMap((l) => [int(l.length, 4), ...l.map((k) => k.toBytes())]), new Uint8Array(200)) });
  if (what) accounts.set(id(changeAt(COUNCIL, index)), { owner: id(SQUADS), data: what });
}
const head = (index: number) => [COUNCIL.toBytes(), GITHUB.toBytes(), int(index, 8), Uint8Array.of(255)];
const asked = (index: number, message: Uint8Array, seatIndex = 0, signers: number[] = []) => concatBytes(mark("VaultTransaction"), ...head(index), Uint8Array.of(seatIndex, 253), int(signers.length, 4), Uint8Array.from(signers), message);
/** A proposal as Squads keeps it, from the instruction that asks for it. */
function kept(index: number, change: Change, ...more: [number?, number[]?, Uint8Array?]) {
  const data = Uint8Array.from(propose(COUNCIL, index - 1, GITHUB, change)[0].data);
  if (change.kind === "replace") return concatBytes(mark("ConfigTransaction"), ...head(index), data.slice(8, -1));
  const m = data.slice(14, -1), out = [m.slice(0, 3)];
  let p = 3;
  const take = (n: number) => m.slice(p, (p += n)), many = take(1)[0];
  out.push(int(many, 4), take(32 * many));
  const ixs = take(1)[0];
  out.push(int(ixs, 4));
  for (let i = 0; i < ixs; i++) { out.push(take(1)); const on = take(1)[0]; out.push(int(on, 4), take(on)); const [low, high] = take(2), length = low | (high << 8); out.push(int(length, 4), take(length)); }
  return asked(index, concatBytes(...out, int(take(1)[0], 4), more[2] ?? new Uint8Array()), more[0], more[1]);
}
const wallet = (k: PublicKey) => accounts.set(id(k), { owner: id(PROGRAM_ID), data: concatBytes(new Uint8Array(64).fill(7), FALCON512.toBytes(), new Uint8Array(1040)) });
const upload = (k: PublicKey, code: Uint8Array, holder = seat) => accounts.set(id(k), { owner: id(LOADER), data: concatBytes(Uint8Array.of(1, 0, 0, 0, 1), new PublicKey(holder).toBytes(), code) });
const controls = (holder: string) => { for (const name of PROGRAM_NAMES) accounts.set(id(programData(name)), { owner: id(LOADER), data: concatBytes(Uint8Array.of(3, 0, 0, 0), new Uint8Array(8), Uint8Array.of(1), new PublicKey(holder).toBytes()) }); };
/** Something that Talon never asks for: nothing at all, here. */
const ODD = concatBytes(Uint8Array.of(1, 0, 1), int(0, 4), int(0, 4), int(0, 4));
const fresh = (holder = seat) => { accounts.clear(); [A, B, C, THIEF].forEach(wallet); controls(holder); calls = sent = 0; };
/** As the home screen's alarm reads it (lib/updates.ts, useAlarm). */
const alarm = async () => (await councilNow(at, "approved")).proposals.filter((p) => !p.change).map((p) => p.from);
const updates = async (number?: number): Promise<Updates> => { const now = await councilNow(at, number); return { mine: [], uploads: [], council: { ...now.council, has: [...PROGRAM_NAMES] }, proposals: now.proposals, more: now.more }; };
const good = (name: (typeof PROGRAM_NAMES)[number], where: PublicKey): Change => ({ kind: "update", program: name, upload: id(where), size: builds[name].size, hash: toBase64(hexToBytes(builds[name].keccak)) });

// ── What a proposal is taken for ─────────────────────────────────────

const samples: Change[] = [good("guard", key(300)), { kind: "discard", upload: id(key(300)) }, { kind: "take", programs: [...PROGRAM_NAMES], from: id(A) }, { kind: "replace", old: id(A), next: id(THIEF), votes: true }, { kind: "replace", old: id(GITHUB), next: id(THIEF), votes: false }];
for (const change of samples) {
  const data = kept(7, change), text = JSON.stringify(change), same: number[] = [];
  if (JSON.stringify(readChange(at, 7, data)) !== text) throw new Error(`FAILED: ${change.kind} isn't read as it was asked`);
  for (let i = 0; i < data.length; i++) for (const x of [1, 128, 255]) { const d = Uint8Array.from(data); d[i] ^= x; if (JSON.stringify(readChange(at, 7, d)) === text) same.push(i); }
  // Who proposed it, and the two numbers that Squads found for its addresses.
  check(same.every((i) => (i >= 40 && i < 72) || i === 80 || (change.kind !== "replace" && i === 82)), `${change.kind}: a byte changed anywhere, and it isn't taken for the same (${data.length * 3} tries)`);
}
const one = samples[0];
check([readChange(at, 7, kept(7, one, 1)), readChange(at, 7, kept(7, one, 0, [255])), readChange(at, 7, kept(7, one, 0, [], new Uint8Array(1))), readChange(at, 8, kept(7, one)), readChange(id(THIEF), 7, kept(7, one))].every((c) => c === null), "nor from another seat, with a signer of Squads' own, with more behind it, under another number, or another council's");

// ── What Talon expects ───────────────────────────────────────────────

fresh(id(A));
council(20);
const code = new Uint8Array(builds.guard.size).fill(7), [UP, BAD, GONE] = [key(300), key(301), key(302)];
upload(BAD, code);
const odd: [string, Change][] = [
  ["a vote for somebody in the place of GitHub's key", { kind: "replace", old: id(GITHUB), next: id(THIEF), votes: true }],
  ["a vote for an ordinary key", { kind: "replace", old: id(C), next: id(key(50)), votes: true }],
  ["a wallet's place without its vote", { kind: "replace", old: id(C), next: id(THIEF), votes: false }],
  ["a second vote for one that has one", { kind: "replace", old: id(C), next: id(B), votes: true }],
  ["programs from somebody who doesn't have them", { kind: "take", programs: ["guard"], from: id(THIEF) }],
  ["programs in an order of their own", { kind: "take", programs: ["vector", "guard"], from: id(A) }],
  ["the same program twice", { kind: "take", programs: ["guard", "guard"], from: id(A) }],
  ["an upload that isn't there, deleted", { kind: "discard", upload: id(GONE) }],
  ["a version that isn't this one", { kind: "update", program: "guard", upload: id(BAD), size: code.length, hash: toBase64(keccak_256(code)) }],
  ["one that only says it is this one", good("guard", BAD)],
  ["one whose upload isn't there", good("guard", GONE)],
  ["one program's version for another", { ...good("vector", BAD), program: "guard" } as Change],
];
odd.forEach(([, change], i) => proposal(i + 1, "open", NOW, [], kept(i + 1, change)));
{ const { proposals } = await councilNow(at); for (const [i, [what]] of odd.entries()) check(proposals.find((p) => p.index === i + 1)!.change === null, `Talon doesn't know: ${what}`); }
proposal(13, "open", NOW, [], kept(13, { kind: "take", programs: [...PROGRAM_NAMES], from: id(A) }));
proposal(14, "open", NOW, [], kept(14, { kind: "replace", old: id(C), next: id(THIEF), votes: true }));
proposal(15, "open", NOW, [], kept(15, { kind: "discard", upload: id(BAD) }));
{ const { proposals } = await councilNow(at), of = (n: number) => proposals.find((p) => p.index === n)!;
  check([13, 14, 15].every((n) => of(n).change), "it knows programs from whoever has them, a wallet for a wallet, and an upload that is the council's");
  check(of(14).given.filter((c) => c.account === id(THIEF)).length === 2, "and a vote for a new wallet says that it is a Falcon wallet"); }

// ── Nobody can keep others from seeing ───────────────────────────────

fresh();
council(3);
proposal(1, "approved", NOW, [A, B], asked(1, ODD));
for (const [what, data] of [["an empty account that belongs to Vector", new Uint8Array()], ["one that is all zeros", new Uint8Array(1136)], ["a nonce of Vector's", new Uint8Array(72).fill(1)], ["a huge one", new Uint8Array(3_000_000).fill(9)]] as const) {
  accounts.set(id(key(77)), { owner: id(PROGRAM_ID), data });
  for (const state of ["open", "draft", "running"] as const) {
    proposal(2, state, NOW, [], kept(2, { kind: "replace", old: id(C), next: id(key(77)), votes: true }));
    proposal(3, state, NOW, [], null);
    if ((await alarm()).length !== 1 || (await councilNow(at)).proposals.some((p) => p.index > 1 && p.change)) throw new Error(`FAILED: ${what}, ${state}`);
  }
  check(true, `${what}, proposed for a wallet's place: everybody still sees what was approved`);
}
proposal(4, "approved", NOW - 23 * HOUR, [A, B], asked(4, ODD));
proposal(5, "approved", NOW, [A, B], asked(5, ODD));
check(Math.min(...(await alarm())) === NOW + HOUR, "of several, the alarm names the one that can happen first");
// What was approved and can only do what Talon knows, or nothing at all any more, is no reason for one.
fresh();
council(9, 4);
accounts.set(id(key(60)), { owner: id(PROGRAM_ID), data: new Uint8Array(1136) });
proposal(1, "approved", NOW, [A, B], kept(1, { kind: "take", programs: ["guard"], from: id(THIEF) }));
proposal(2, "approved", NOW, [A, B], kept(2, good("falcon", GONE)));
proposal(3, "approved", NOW, [A, B], kept(3, { kind: "discard", upload: id(GONE) }));
proposal(4, "approved", NOW, [A, B], kept(4, { kind: "replace", old: id(C), next: id(key(60)), votes: true }));
check((await alarm()).length === 0, "nothing that is harmless, or void since who decides has changed, sets it off");
proposal(5, "approved", NOW, [A, B], kept(5, { kind: "replace", old: id(C), next: id(key(60)), votes: true }));
proposal(6, "approved", NOW, [A, B], kept(6, { kind: "update", program: "guard", upload: id(BAD), size: code.length, hash: toBase64(keccak_256(code)) }));
check((await alarm()).length === 2, "a vote for something that isn't a wallet does, and so does an older or other version of a program");

// ── Nobody can bury what matters ─────────────────────────────────────

fresh();
const MANY = 5000, real = MANY / 2;
council(20_000);
const realCode = crypto.getRandomValues(new Uint8Array(64));
for (let i = 1; i <= MANY; i++) {
  if (i === real) continue;
  const n = 1000 + i;
  // Uploads of a byte each are cheap, and the council's if somebody says so. So are Falcon wallets.
  if (i % 4 === 0) upload(key(n), realCode.slice(0, 1));
  if (i % 4 === 1) wallet(key(n));
  proposal(i, "open", NOW, [], i % 4 === 0 ? kept(i, { kind: "discard", upload: id(key(n)) }) : i % 4 === 1 ? kept(i, { kind: "replace", old: id(C), next: id(key(n)), votes: true }) : i % 4 === 2 ? kept(i, good("guard", BAD)) : asked(i, ODD));
}
upload(BAD, new Uint8Array(1_000_000));
proposal(real, "open", NOW, [A], kept(real, { kind: "replace", old: id(C), next: id(THIEF), votes: true }));
calls = sent = 0;
let seen = await updates();
const first = arrange(seen);
check(calls < 12 && sent < 2_000_000, `${MANY} proposals at once: ${calls} questions and ${(sent / 1e6).toFixed(1)} MB, and Talon has an answer`);
check(first.shown.length <= 12 && first.hidden + first.shown.length === MANY, `it shows ${first.shown.length} of them, and says how many more there are`);
const linked = arrange(await updates(real), real);
check(linked.shown[0].index === real && linked.shown[0].change?.kind === "replace" && linked.shown[0].approved.length === 1, "and whoever was sent a link to one sees that one first");
proposal(3, "approved", NOW, [A, B], asked(3, ODD));
calls = 0;
check((await alarm()).length === 1 && calls < 6, "an approved one among them is found at once");
check(arrange(await updates()).shown[0].index === 3, "and comes first");
// The same thing asked again and again: everybody has to approve the same one.
fresh();
council(60);
upload(UP, code);
localStorageOf().setItem(`talon/seen/1/code/${id(UP)}`, JSON.stringify({ at: 1, value: toBase64(hexToBytes(builds.guard.keccak)) }));
for (let i = 1; i <= 50; i++) proposal(i, "open", NOW, i === 20 ? [A] : [], kept(i, good("guard", UP)));
seen = await updates();
check(arrange(seen).shown.length === 1 && arrange(seen).shown[0].index === 20 && waitingFor(seen, id(B)).length > 0, "fifty times the same update: one card, for the one that somebody has approved already");

// ── Nobody else can have a wallet vote ───────────────────────────────

const keys = falcon.keygen(new Uint8Array(48).fill(7)), mine = falconAccount(keys.publicKey), me = mine.address as PublicKey, relayer = new PublicKey(NETWORK.deployer); // Any ordinary key will do.
const refusedAs = (ix: TransactionInstruction) => { try { readAppIxs([encodeIx(ix)], keys.publicKey, id(relayer)); return ""; } catch (e) { return (e as Error).message; } };
const own = (...on: PublicKey[]) => new TransactionInstruction({ programId: key(21), data: Buffer.from([1]), keys: [me, ...on].map((pubkey, i) => ({ pubkey, isSigner: i === 0, isWritable: true })) });
check(/vote on Talon's programs/.test(refusedAs(vote(COUNCIL, 5, me, "approve"))), "a site asks a wallet for its vote, and Talon refuses");
check(/vote on Talon's programs/.test(refusedAs(own(SQUADS, COUNCIL, votesAt(COUNCIL, 5)))), "a program of the site's that would vote, too");
check(refusedAs(own(SQUADS, votesAt(COUNCIL, 5))) === "", "without the council's account, which Squads needs for any vote, there is nothing to refuse");
const give = (from: PublicKey) => () => prepareVault({ type: "carryOut", council: at, index: 1, change: { kind: "take", programs: ["guard"], from: id(from) } }, [{ publicKey: keys.publicKey, nonce: new Uint8Array(32).fill(5) }], 1n, id(relayer), [{ account: id(changeAt(COUNCIL, 1)), at: 0, bytes: "AA==" }]);
const throws = (work: () => unknown) => { try { work(); return ""; } catch (e) { return (e as Error).message; } };
check([relayer, A].every((k) => throws(give(k)) === "Bad operation") && throws(give(me)) === "", "only the wallet that has the programs can be made to sign that it gives them away, and never the relayer");

console.log(`\n${checks} checks: nothing passes for something else, and nothing hides what matters.`);
process.exit(0);

/** A browser's storage, for what Talon remembers (lib/cache.ts). */
function localStorageOf() {
  const kept = new Map<string, string>();
  return ((globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }) as Storage;
}
