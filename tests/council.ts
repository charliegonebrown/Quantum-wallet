/**
 * Three wallets that decide about Talon's programs together (lib/council.ts), on
 * the Squads program as it is on devnet or on mainnet: what GitHub does for them
 * (scripts/council.ts), what each signs in Talon, and that nobody gets around
 * them. An update goes live, one is stopped, and a lost wallet is replaced. How
 * to run it is in harness.ts. Local only. NEXT_PUBLIC_COUNCIL names the council,
 * whose key is in CREATE_FILE: an address is known before anything is there.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { keccak_256 } from "@noble/hashes/sha3";
import { controllersOfPrograms, councilNow, programControl, type Proposal } from "../lib/chain";
import { EVERYTHING, NO_VOTE, carryOut, changeAt, councilFrom, propose, seatOf, vote, voters, votesAt, type Change } from "../lib/council";
import { FALCON512, PROGRAM_ID } from "../lib/account";
import { toBase64 } from "../lib/encoding";
import { holds } from "../lib/expect";
import { signMessage } from "../lib/message";
import { NETWORK } from "../lib/network";
import { LIVE_HEADER, LOADER, PROGRAM_NAMES, UPLOAD_HEADER, approveUpdate, moveControl, programData } from "../lib/programs";
import { act, balance, bytesAt, check, connection, local, payer, refusals, run, send, sleep, wallet, type Wallet } from "./harness";

if (!local) throw new Error("This one is for a local validator.");
const WAITS = 25, github = payer.publicKey;
const create = await Keypair.fromSeed(Uint8Array.from(JSON.parse(readFileSync(process.env.CREATE_FILE!, "utf8"))).slice(0, 32)), council = councilFrom(create.publicKey), at = council.toBase58(), seat = seatOf(council);
check(process.env.NEXT_PUBLIC_COUNCIL === at, "the council's address is known before it is there");
const script = (args: string[], env: Record<string, string> = {}) => execFileSync("bun", ["scripts/council.ts", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } }).trim();
const fails = (args: string[], env?: Record<string, string>) => { try { return script(args, env) && ""; } catch (e) { return String((e as { stderr: string }).stderr); } };

const [owner, second, third, fresh, thief] = [await wallet(), await wallet(), await wallet(), await wallet(), await wallet()], id = (w: Wallet) => w.account.address.toBase58();
await send([owner, second, third, fresh, thief].map((w) => SystemProgram.transfer({ fromPubkey: github, toPubkey: w.account.address, lamports: 20_000_000 })));
const word = (w: Wallet, says = "I will approve updates to Talon") => signMessage({ address: id(w), publicKey: toBase64(w.publicKey) } as Parameters<typeof signMessage>[0], says, async () => w.secretKey.slice());
const loader = (tag: number, keys: [PublicKey, boolean, boolean][]) => new TransactionInstruction({ programId: LOADER, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from([tag, 0, 0, 0]) });
const controls = async () => Object.values(await controllersOfPrograms()), live = async (so: string) => { const code = (await bytesAt(programData("guard")))!.subarray(LIVE_HEADER), wanted = readFileSync(so); return Buffer.compare(code.subarray(0, wanted.length), wanted) === 0 && code.subarray(wanted.length).every((b) => b === 0); };
/** The version that Talon expects, and what is there instead: another program altogether, so that nothing could take one for the other. */
const GOOD = "programs-out/guard.so", OTHER = "programs-out/vector.so";

// ── Made, with the word of each wallet ───────────────────────────────

await send(PROGRAM_NAMES.map((name) => loader(4, [[programData(name), false, true], [github, true, false], [owner.account.address, false, false]])));
check((await controls()).every((c) => c === id(owner)) && (await programControl()) === "falcon", "one wallet controls all three programs, as now");
const words = { PROOF_1: await word(owner), PROOF_2: await word(second), PROOF_3: await word(third) };
check(/must say/.test(fails(["make", `${WAITS}`], { ...words, PROOF_3: await word(third, "Hello") })) && /Three different/.test(fails(["make", `${WAITS}`], { ...words, PROOF_3: words.PROOF_2 })) && /not valid/.test(fails(["make", `${WAITS}`], { ...words, PROOF_3: words.PROOF_2.replace(id(second), id(third)) })), "no council without the word of three wallets");
console.log(`      ${script(["make", `${WAITS}`], words)}`);
const now = async () => (await councilNow(at)).council, asked = async (index?: number) => { const { proposals } = await councilNow(at), p = index ? proposals.find((x) => x.index === index) : proposals.sort((a, b) => b.index - a.index)[0]; if (!p) throw new Error("No such proposal"); return p; };
{ const c = await now(); check(c.needs === 2 && c.waits === WAITS && voters(c).sort().join() === [owner, second, third].map(id).sort().join() && c.members.find((m) => m.address === github.toBase58())?.may === NO_VOTE && c.members.length === 4, "two of three decide, and GitHub's key has no vote"); }

// ── What Talon lets a wallet sign ────────────────────────────────────

const say = (w: Wallet, p: Proposal, how: "approve" | "decline" | "stop") => run({ type: "vote", council: at, index: p.index, vote: how }, [w], p.given);
const done = (w: Wallet, p: Proposal, change = p.change!) => run({ type: "carryOut", council: at, index: p.index, change }, [w], p.given);
const state = async () => [...(await Promise.all([council, ...PROGRAM_NAMES.map(programData)].map(async (a) => Buffer.from((await bytesAt(a))!).toString("base64")))), ...(await Promise.all(Array.from({ length: (await now()).proposals }, async (_, i) => Buffer.from((await bytesAt(votesAt(council, i + 1)))!).toString("base64"))))].join();
const refused = refusals(state), [UNAUTHORIZED, NOT_A_MEMBER, STALE, WRONG_STATE, ALREADY, WRONG_ACCOUNT, TOO_EARLY] = [6004, 6005, 6007, 6008, 6010, 6014, 6021], OTHERWISE = 6001;
const waited = (p: Proposal) => sleep(Math.max(0, p.from * 1000 - Date.now()) + 4000);
/** GitHub proposes something directly, as whoever had its key could. */
const sneak = async (change: Change) => { await send(propose(council, (await now()).proposals, github, change)); await sleep(1000); return asked(); };

// ── The council takes the programs over ──────────────────────────────

console.log(`      ${script(["take", ...PROGRAM_NAMES])}`);
script(["take", ...PROGRAM_NAMES]);
const take = await asked();
check(take.index === 1 && take.change?.kind === "take" && take.change.from === id(owner) && take.change.programs.length === 3, "it is asked to take them over, once, however often that is run");
await refused("somebody else's vote", () => say(thief, take, "approve"), NOT_A_MEMBER);
await refused("a vote of GitHub's key", () => send([vote(council, 1, github, "approve")]), UNAUTHORIZED);
await say(owner, take, "approve");
await refused("one wallet's vote counting twice", async () => say(owner, await asked(1), "approve"), ALREADY);
await refused("carrying out what one wallet approved", async () => done(owner, await asked(1)), WRONG_STATE);
await say(second, take, "approve");
const taken = await asked(1);
check(taken.state === "approved" && taken.approved.length === 2 && Math.abs(taken.from - Date.now() / 1000 - WAITS) < 15, "two have approved, and it waits");
await refused("carrying it out before its time", () => done(owner, taken), TOO_EARLY);
await waited(taken);
/** As it would have to be, if the wallet that has the programs doesn't sign. */
const alone = (by: PublicKey) => { const ix = carryOut(council, 1, by, taken.change!); for (const k of ix.keys) if (k.pubkey.equals(owner.account.address)) k.isSigner = false; return ix; };
await refused("another wallet taking them without the one who has them", () => act([second], [alone(second.account.address)]), WRONG_ACCOUNT);
await refused("GitHub's key doing that", () => send([alone(github)]), WRONG_ACCOUNT);
await done(owner, taken);
check((await controls()).every((c) => c === seat.toBase58()) && (await programControl()) === "shared", "the council has all three programs, and the three wallets are all Falcon wallets");
await refused("the wallet that had them putting something live", () => act([owner], [approveUpdate(owner.account.address, "guard", seat)]));
await refused("it taking them back", () => act([owner], [moveControl(owner.account.address, owner.account.address, "guard")]));

// ── An update ────────────────────────────────────────────────────────

let uploads = 0;
/** What GitHub does with a new version: uploads it, and hands it to whoever may put it live. */
function handIn(so: string, to = seat.toBase58()) {
  const key = `council-upload-keypair-${uploads++}.json`;
  execFileSync("solana-keygen", ["new", "--no-bip39-passphrase", "--silent", "--force", "-o", key]);
  execFileSync("scripts/hand-in.sh", ["guard", so, to, key], { stdio: ["ignore", "ignore", "inherit"] });
  return execFileSync("solana-keygen", ["pubkey", key], { encoding: "utf8" }).trim();
}
const before = await live(OTHER), upload = handIn(GOOD);
console.log(`      ${script(["propose", "guard", upload])}`);
const update = await asked();
check(update.change?.kind === "update" && update.change.program === "guard" && update.change.upload === upload && before, "a new version is proposed, and Talon knows it as the one it expects");
await refused("the key that uploaded it putting it live", () => send([approveUpdate(github, "guard", new PublicKey(upload))]));
await say(owner, update, "approve");
await say(third, update, "approve");
const approved = await asked(update.index);
await say(second, approved, "stop");
check((await asked(update.index)).state === "approved" && (await asked(update.index)).stopped.length === 1, "one wallet wants it stopped, which takes two");
await say(third, await asked(update.index), "stop");
await sleep(WAITS * 1000);
await refused("carrying out what two have stopped", () => done(owner, approved), WRONG_STATE);
check(await live(OTHER), "an approved update is stopped while it waits, and nothing changes");

// Again, and this time it goes live. GitHub carries it out, or any of the wallets.
script(["propose", "guard", upload]);
const again = await asked();
check(again.index === update.index + 1 && again.change?.kind === "update", "it is proposed again, under a number of its own");
await say(second, again, "decline");
await say(second, again, "approve");
await say(third, await asked(again.index), "approve");
check(/waits until/.test(script(["finish"])), "GitHub can't hurry it");
await waited(await asked(again.index));
const DEPLOYER = new PublicKey(NETWORK.deployer), had = await balance(DEPLOYER);
await refused("carrying out something else in its name", async () => done(owner, await asked(again.index), { kind: "discard", upload }));
await sleep(30_000);
console.log(`      ${script(["finish"])}`);
check((await live(GOOD)) && !(await bytesAt(new PublicKey(upload))) && (await balance(DEPLOYER)) > had, "two wallets approved it, it waited, and it is live, byte for byte. Its deposit is back");

// ── Whoever has GitHub's key, or one wallet's ────────────────────────

const bad = handIn(OTHER), code = (await bytesAt(new PublicKey(bad)))!.subarray(UPLOAD_HEADER);
const evil = await sneak({ kind: "update", program: "guard", upload: bad, size: code.length, hash: toBase64(keccak_256(code)) });
check(evil.change === null, "another program is proposed, and Talon says that it doesn't know it");
// A node that lies: it says of this number what was said of a good one.
const lied = { ...evil, given: [...evil.given.slice(0, 2), { ...(evil.given[2] as { hash: string }), hash: (again.given[2] as { hash: string }).hash }] } as Proposal;
await refused("a vote for it by a wallet that was told it is the good one", () => say(second, lied, "approve"), OTHERWISE);
// Its own hash on a good upload, and a good hash on its own.
const other = handIn(GOOD), mixed = await sneak({ kind: "update", program: "guard", upload: bad, size: readFileSync(GOOD).length, hash: toBase64(keccak_256(readFileSync(GOOD))) });
check(mixed.change === null, "the same with the good version's hash on it: the upload doesn't have that");
await say(owner, mixed, "approve");
await say(second, mixed, "approve");
await waited(await asked(mixed.index));
await refused("and Solana refuses it, even if two wallets had approved it", () => send([carryOut(council, mixed.index, github, { kind: "update", program: "guard", upload: bad, size: readFileSync(GOOD).length, hash: toBase64(keccak_256(readFileSync(GOOD))) })]), OTHERWISE);
// Who decides, changed in ways that would do more than put one wallet in the place of another.
const ordinary = (await Keypair.generate()).publicKey.toBase58(), odd = [];
for (const [what, old, next, votes] of [["a vote for somebody in the place of GitHub's key", github.toBase58(), id(thief), true], ["a wallet's vote for an ordinary key", id(third), ordinary, true], ["a wallet's place without its vote", id(third), id(thief), false], ["a wallet's place for one that has a vote already", id(third), id(second), true]] as const) {
  odd.push(await sneak({ kind: "replace", old, next, votes }));
  check(odd.at(-1)!.change === null, `${what} is proposed, and Talon says that it doesn't know it`);
}
// A node that lies about the second of these: it is a Falcon wallet, it says.
await refused("a vote for the ordinary key by a wallet that was told it is a Falcon wallet", () => say(owner, { ...odd[1], given: [...odd[1].given, { account: ordinary, owner: PROGRAM_ID.toBase58() }, holds(ordinary, 64, FALCON512.toBytes())] }, "approve"), OTHERWISE);
const takeover = await sneak({ kind: "replace", old: id(second), next: id(thief), votes: true });
check(takeover.change?.kind === "replace" && takeover.change.next === id(thief), "somebody else is proposed for a wallet's place, and Talon says so");
await refused("that, without any vote", () => send([carryOut(council, takeover.index, github, takeover.change!)]), WRONG_STATE);
for (const p of [evil, ...odd, takeover]) { await say(owner, p, "decline"); await say(third, p, "decline"); }
await say(owner, await asked(mixed.index), "stop"); await say(second, await asked(mixed.index), "stop");
check((await councilNow(at)).proposals.length === 0, "two wallets decline all that, and nothing is left to decide");

// An upload that won't be used, and its deposit.
console.log(`      ${script(["discard", bad])}`);
const drop = await asked();
await say(owner, drop, "approve"); await say(third, drop, "approve");
await waited(await asked(drop.index));
await done(third, await asked(drop.index));
check(!(await bytesAt(new PublicKey(bad))), "an upload that won't be used is deleted, and any of the wallets can carry that out");

// ── A wallet is lost ─────────────────────────────────────────────────

const open = await sneak({ kind: "discard", upload: other }), given = async (p: Proposal) => { await say(owner, p, "approve"); await say(third, await asked(p.index), "approve"); return asked(p.index); };
// The lost one had approved two things before: they count, as far as Squads still carries them out.
const kept = await given(await sneak({ kind: "discard", upload: handIn(OTHER) })), gone = await given(await sneak({ kind: "replace", old: id(second), next: id(thief), votes: true }));
console.log(`      ${script(["replace", id(third)], { PROOF_1: await word(fresh) })}`);
const swap = await asked();
check(swap.change?.kind === "replace" && swap.change.old === id(third) && swap.change.next === id(fresh), "a new wallet is proposed for the place of a lost one");
await say(owner, swap, "approve"); await say(second, swap, "approve");
await waited(await asked(swap.index));
await done(second, await asked(swap.index));
{ const c = await now(); check(voters(c).sort().join() === [owner, second, fresh].map(id).sort().join() && c.needs === 2 && c.waits === WAITS && c.members.length === 4 && c.members.find((m) => m.address === id(fresh))?.may === EVERYTHING, "it has the vote now, and the lost one has none. Nothing else has changed"); }
check((await councilNow(at)).proposals.map((p) => p.index).join() === `${kept.index}`, "what was open before that is void, and so is another change of who decides, even approved. Only what was approved about programs isn't");
await refused("carrying out that other change", () => send([carryOut(council, gone.index, github, gone.change!)]), STALE);
await done(fresh, await asked(kept.index));
await refused("a vote on it", () => say(owner, { ...open, given: open.given.slice(2) }, "approve"), STALE);
const last = await sneak({ kind: "discard", upload: other });
await refused("the lost wallet voting on something new", () => say(third, last, "approve"), NOT_A_MEMBER);
await refused("a vote signed for the council as it was before", () => say(fresh, { ...last, given: [...open.given.slice(0, 2), last.given[2]] }, "approve"), OTHERWISE);
await say(fresh, last, "approve"); await say(second, last, "approve");
// ── GitHub gets another key ──────────────────────────────────────────

const key = await Keypair.generate();
await send([SystemProgram.transfer({ fromPubkey: github, toPubkey: key.publicKey, lamports: 1_000_000_000 })]);
console.log(`      ${script(["rekey", key.publicKey.toBase58()])}`);
const rekey = await asked();
check(rekey.change?.kind === "replace" && !rekey.change.votes && rekey.change.old === github.toBase58(), "another key is proposed for GitHub's place, without a vote, and Talon says so");
await say(owner, rekey, "approve"); await say(fresh, rekey, "approve");
await waited(await asked(rekey.index));
await done(owner, await asked(rekey.index));
{ const c = await now(); check(voters(c).length === 3 && c.members.length === 4 && c.members.find((m) => m.address === key.publicKey.toBase58())?.may === NO_VOTE && !c.members.some((m) => m.address === github.toBase58()), "the wallets agree, and GitHub's old key has no place there any more"); }
await refused("the old key proposing something", () => send(propose(council, rekey.index, github, { kind: "discard", upload: other })), NOT_A_MEMBER);
await send(propose(council, rekey.index, key.publicKey, { kind: "discard", upload: other }), [key]);
await sleep(1000);
check((await asked()).index === rekey.index + 1 && (await asked()).change?.kind === "discard", "the new one can");
console.log(script(["show"]).split("\n").map((l) => `      ${l}`).join("\n"));
console.log("\nTwo of three wallets decide, in the open, and nobody gets around them.");
process.exit(0);
