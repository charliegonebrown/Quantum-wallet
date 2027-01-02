/**
 * The council that decides about Talon's programs (lib/council.ts), for GitHub.
 * With its ordinary key, this can make one, propose, and carry out what was
 * approved and has waited. It can't approve anything: that is up to the wallets,
 * in Talon.
 *
 *   make <seconds>               a new one of the wallets that signed PROOF_1, PROOF_2 and PROOF_3: two
 *                                of them decide, and then it waits that long. CREATE_FILE holds the key
 *                                that its address comes from
 *   take <program>...            proposes that it takes programs over from whoever has them now
 *   propose <program> <upload>   proposes to put an upload live (scripts/hand-in.sh made it)
 *   discard <upload>             proposes to delete one
 *   replace <wallet>             proposes that the wallet that signed PROOF_1 takes that one's place
 *   rekey <address>              proposes that another key of GitHub's takes the place of this one
 *   finish                       carries out what was approved and has waited
 *   address                      prints the address that the one with the key in CREATE_FILE has, or will have
 *   seat                         prints the address that the council acts from, if there is one
 *   show                         says who decides, and what is still to come
 *
 * It is the one that lib/network.ts names. Nothing that it says here counts for
 * the wallets that decide. Talon reads each proposal from Solana by itself.
 */
import { Keypair, PublicKey } from "@solana/web3.js";
import { keccak_256 } from "@noble/hashes/sha3";
import { councilNow, type Proposal } from "../lib/chain";
import { EVERYTHING, NO_VOTE, SETTINGS, carryOut, councilFrom, makeCouncil, propose, seatOf, treasuryIn, voters, type Change } from "../lib/council";
import { NETWORK } from "../lib/network";
import { LIVE_HEADER, PROGRAM_NAMES, UPLOAD_HEADER, controllerOf, programData, type ProgramName } from "../lib/programs";
import { toBase64 } from "../lib/encoding";
import { bytesAt, keyIn, payer, send, sleep } from "./payer";
import { pledgedBy } from "./pledge";

const NEEDS = 2;
const program = (text: string): ProgramName => { const name = PROGRAM_NAMES.find((n) => n === text); if (!name) throw new Error(`No program ${text}`); return name; };
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** A change in words. */
function said(change: Change | null): string {
  switch (change?.kind) {
    case "update": return `the new ${change.program} program, from ${change.upload}`;
    case "discard": return `deleting the upload ${change.upload}`;
    case "take": return `taking ${change.programs.join(", ")} over from ${change.from}`;
    case "replace": return `${change.next} in the place of ${change.old}${change.votes ? "" : ", without a vote"}`;
  }
  return "something that Talon doesn't know, or doesn't expect";
}
const when = (seconds: number) => new Date(seconds * 1000).toISOString().replace("T", " ").slice(0, 16);

const createKey = () => Keypair.fromSeed(keyIn(process.env.CREATE_FILE!).slice(0, 32));
async function make(waits: number) {
  const create = await createKey(), address = councilFrom(create.publicKey);
  const wallets = [];
  for (const proof of [process.env.PROOF_1, process.env.PROOF_2, process.env.PROOF_3]) wallets.push(await pledgedBy(proof ?? ""));
  if (new Set(wallets).size !== 3) throw new Error("Three different wallets are needed");
  if (!(await bytesAt(address))) {
    const members = [...wallets.map((w) => ({ address: w, may: EVERYTHING })), { address: payer.publicKey.toBase58() as string, may: NO_VOTE }];
    await send([makeCouncil(payer.publicKey, create.publicKey, treasuryIn((await bytesAt(SETTINGS))!), NEEDS, waits, members)], [create]);
  }
  for (let i = 0; i < 20 && !(await bytesAt(address)); i++) await sleep(1000);
  const { council } = await councilNow(address.toBase58());
  if (council.needs !== NEEDS || council.waits !== waits || voters(council).sort().join() !== wallets.sort().join()) throw new Error(`${address.toBase58()} is there already, and decides otherwise`);
  console.log(`The council is ${address.toBase58()}. Its seat is ${council.seat}.`);
}

const [action, ...rest] = process.argv.slice(2);
if (action === "make") await make(Number(rest[0]));
if (action === "address") console.log(councilFrom((await createKey()).publicKey).toBase58());
if (action === "seat" && NETWORK.council) console.log(seatOf(new PublicKey(NETWORK.council)).toBase58());
if (["make", "address", "seat"].includes(action)) process.exit(0);
if (!NETWORK.council) throw new Error("There is no council yet (lib/network.ts)");
const address = new PublicKey(NETWORK.council), now = (all = false) => councilNow(address.toBase58(), all);

/** Proposes it, unless the same is still to be decided. */
async function ask(change: Change) {
  const { council, proposals } = await now(), same = proposals.find((p) => JSON.stringify(p.change) === JSON.stringify(change));
  const number = same?.index ?? council.proposals + 1;
  if (!same) await send(propose(address, council.proposals, payer.publicKey, change));
  const there = async () => (await now()).proposals.find((p) => p.index === number);
  for (let i = 0; i < 20 && !(await there()); i++) await sleep(1000);
  // As Talon will read it. If it can't, nobody could approve it.
  if (JSON.stringify((await there())?.change) !== JSON.stringify(change)) throw new Error(`Talon doesn't read number ${number} as ${said(change)}`);
  console.log(`Number ${number}: ${said(change)}. ${council.needs} wallets have to approve it in Talon (Settings, Program updates). Then it waits ${council.waits} seconds.`);
}
async function finish({ index, change, from, state }: Proposal) {
  const what = `Number ${index}: ${said(change)}.`;
  if (state !== "approved") return console.log(`${what} Not approved yet.`);
  // Solana's clock can be a little behind.
  if (from + 30 > Date.now() / 1000) return console.log(`${what} Approved. It waits until ${when(from)} UTC.`);
  if (!change) return console.log(`${what} Approved, and not carried out from here.`);
  if (change.kind === "take") return console.log(`${what} Approved. ${short(change.from)} carries it out in Talon.`);
  await send([carryOut(address, index, payer.publicKey, change)]);
  console.log(`${what} Done.`);
}

if (action === "take") {
  const programs = rest.map(program), from = [];
  for (const name of programs) from.push(controllerOf((await bytesAt(programData(name)))!.subarray(0, LIVE_HEADER)));
  if (!programs.length || !from[0] || from.some((f) => f !== from[0])) throw new Error("These programs aren't all in the same hands");
  await ask({ kind: "take", programs, from: from[0] });
} else if (action === "propose") {
  const code = (await bytesAt(new PublicKey(rest[1])))!.subarray(UPLOAD_HEADER);
  await ask({ kind: "update", program: program(rest[0]), upload: rest[1], size: code.length, hash: toBase64(keccak_256(code)) });
} else if (action === "discard") await ask({ kind: "discard", upload: rest[0] });
else if (action === "replace") await ask({ kind: "replace", old: rest[0], next: await pledgedBy(process.env.PROOF_1 ?? ""), votes: true });
else if (action === "rekey") await ask({ kind: "replace", old: payer.publicKey.toBase58(), next: new PublicKey(rest[0]).toBase58(), votes: false });
else if (action === "finish") for (const p of (await now(true)).proposals.reverse()) await finish(p);
else if (action === "show") {
  const { council, proposals } = await now(true);
  console.log(`${council.needs} of these decide, and then it waits ${council.waits} seconds: ${voters(council).join(", ")}`);
  for (const p of proposals) console.log(`Number ${p.index}, ${p.state}${p.state === "approved" ? `, from ${when(p.from)} UTC` : ""}: ${said(p.change)}. Approved by ${p.approved.map(short).join(", ") || "nobody"}.`);
} else throw new Error("make, take, propose, discard, replace, rekey, finish, address, seat or show");
process.exit(0);
