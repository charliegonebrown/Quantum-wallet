/**
 * Changing Talon's programs together. Whoever may change them could take what is
 * in every wallet, so that shouldn't be up to one key. With a council, several
 * wallets approve a change, then it waits, for everyone to see, and only then
 * can it go live.
 *
 * Squads keeps count (github.com/Squads-Protocol/v4): a program that four firms
 * have audited, and that nobody can change on mainnet. Whatever can sign on
 * Solana can have a vote there, and a Talon wallet can sign, through Vector. So
 * every vote is a Falcon-512 signature. GitHub's ordinary key may propose
 * something and carry out what was approved. It has no vote.
 *
 * What others say of a proposal counts for nothing. Talon knows it by what Squads
 * would run: only if that is, byte for byte, what Talon would write for a change
 * itself, it is that change. And a vote is signed with a hash of exactly that
 * (lib/expect.ts), and with who else decides and how long it waits.
 */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { keccak_256 } from "@noble/hashes/sha3";
import { concatBytes } from "@noble/hashes/utils";
import { toBase64 } from "./encoding";
import { asInstructions, holds, u64, type Condition } from "./expect";
import { derive } from "./pda";
import { LOADER, PROGRAMS, PROGRAM_NAMES, UPLOAD_HEADER, approveUpdate, declineUpdate, holdsCode, moveControl, programData, type ProgramName } from "./programs";

export const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");

// ── Where things are ─────────────────────────────────────────────────

const utf8 = new TextEncoder(), MULTISIG = utf8.encode("multisig"), TRANSACTION = utf8.encode("transaction");
const NOBODY = SystemProgram.programId.toBase58() as string;
export const councilFrom = (createKey: PublicKey) => derive(SQUADS, MULTISIG, MULTISIG, createKey.toBytes());
/** The address that has the council's power. Squads signs for it with what the council approved, and nobody else can. */
export const seatOf = (council: PublicKey) => derive(SQUADS, MULTISIG, council.toBytes(), utf8.encode("vault"), Uint8Array.of(0));
/** What a proposal would do, and the votes on it. Proposals are numbered, from 1. */
export const changeAt = (council: PublicKey, index: number) => derive(SQUADS, MULTISIG, council.toBytes(), TRANSACTION, u64(index));
export const votesAt = (council: PublicKey, index: number) => derive(SQUADS, MULTISIG, council.toBytes(), TRANSACTION, u64(index), utf8.encode("proposal"));
/** What Squads charges for a new council, and who gets it. */
export const SETTINGS = derive(SQUADS, MULTISIG, utf8.encode("program_config"));

// ── What is in them ──────────────────────────────────────────────────

/** The first bytes of each kind of account, and of each instruction: a hash of its name. */
const mark = (kind: "account" | "global", name: string) => sha256(utf8.encode(`${kind}:${name}`)).slice(0, 8);
function reader(data: Uint8Array, name: string) {
  if (mark("account", name).some((byte, i) => data[i] !== byte)) throw new Error(`Not a ${name}`);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 8;
  const next = (size: number) => { at += size; if (at > data.length) throw new Error(`Not a ${name}`); return at - size; };
  return {
    /** How far it has read. */
    at: () => at,
    u8: () => view.getUint8(next(1)), u16: () => view.getUint16(next(2), true), u32: () => view.getUint32(next(4), true),
    u64: () => Number(view.getBigUint64(next(8), true)),
    key: () => { const from = next(32); return new PublicKey(data.slice(from, from + 32)).toBase58() as string; },
    list: <T>(one: () => T, count = view.getUint32(next(4), true)): T[] => { if (count > 1000) throw new Error(`Not a ${name}`); return Array.from({ length: count }, one); },
    rest: () => data.slice(at),
  };
}

/** What a member may do, added up: 1 is to propose, 2 to vote, 4 to carry out. A wallet may do all of it, and GitHub's key anything but vote. */
export const VOTE = 2, CARRY_OUT = 4, EVERYTHING = 7, NO_VOTE = 5;
export type Member = { address: string; may: number };
export type Council = {
  address: string;
  seat: string;
  /** So many of those with a vote must approve. As many can stop it again. */
  needs: number;
  /** Seconds between that and when it can be carried out. */
  waits: number;
  members: Member[];
  /** How many proposals there were. Up to `settled`, no more votes count: who decides has changed since. */
  proposals: number;
  settled: number;
  /** That it decides as it was read, for a vote to be signed with. Not how many proposals it had: there can be more by then. */
  given: Condition[];
};
/** Throws if somebody could change who decides without the council. */
export function readCouncil(address: string, data: Uint8Array): Council {
  const r = reader(data, "Multisig");
  r.key(); // What its address comes from.
  const first = r.at(), above = r.key(), needs = r.u16(), waits = r.u32(), then = r.at(), proposals = r.u64(), settled = r.u64(), second = r.at();
  if (r.u8()) r.key(); // Who gets the deposits of old proposals.
  r.u8();
  const members = r.list(() => ({ address: r.key(), may: r.u8() }));
  if (above !== NOBODY) throw new Error("Somebody stands above this council");
  const given = [holds(address, first, data.slice(first, then)), holds(address, second, data.slice(second, r.at()))];
  return { address, seat: seatOf(new PublicKey(address)).toBase58(), needs, waits, members, proposals, settled, given };
}
export const voters = ({ members }: Council) => members.filter((m) => m.may & VOTE).map((m) => m.address);

const STATES = ["draft", "open", "declined", "approved", "running", "done", "stopped"] as const;
export type Votes = { index: number; state: (typeof STATES)[number]; at: number; approved: string[]; declined: string[]; stopped: string[] };
export function readVotes(council: string, data: Uint8Array): Votes {
  const r = reader(data, "Proposal");
  if (r.key() !== council) throw new Error("Another council's");
  const index = r.u64(), state = STATES[r.u8()], at = state === "running" ? 0 : r.u64();
  r.u8();
  const [approved, declined, stopped] = [0, 1, 2].map(() => r.list(r.key));
  return { index, state, at, approved, declined, stopped };
}

/** How to ask a node for the council's proposals in one state, however many others there are. Their numbers are in `NUMBER`. */
export const proposalsIn = (council: string, state: Votes["state"]) => [[0, mark("account", "Proposal")], [8, new PublicKey(council).toBytes()], [48, Uint8Array.of(STATES.indexOf(state))]]
  .map(([offset, bytes]) => ({ memcmp: { offset, bytes: toBase64(bytes as Uint8Array), encoding: "base64" } }));
export const NUMBER = { offset: 40, length: 8 };

// ── What a proposal would do ─────────────────────────────────────────

export type Change =
  /** Puts an upload live, if it has this code. */
  | { kind: "update"; program: ProgramName; upload: string; size: number; hash: string }
  /** Deletes an upload that won't be used. */
  | { kind: "discard"; upload: string }
  /** The council gets programs from whoever has them now, who signs too as it is carried out. */
  | { kind: "take"; programs: ProgramName[]; from: string }
  /** One member's place goes to another: a wallet's, or that of GitHub's key, which has no vote. */
  | { kind: "replace"; old: string; next: string; votes: boolean };

const key = (address: string) => new PublicKey(address);
/** A change that the council's seat signs, unlike one of the council itself. */
type Seated = Exclude<Change, { kind: "replace" }>;
function instructionsOf(council: PublicKey, change: Seated): TransactionInstruction[] {
  const seat = seatOf(council);
  switch (change.kind) {
    case "update": return [...asInstructions(holdsCode(change.upload, change.size, change.hash)), approveUpdate(seat, change.program, key(change.upload))];
    case "discard": return [declineUpdate(seat, key(change.upload))];
    case "take": return change.programs.map((name) => moveControl(key(change.from), seat, name));
  }
}
const size = (length: number, bytes: number) => { const out = new Uint8Array(bytes); for (let i = 0; i < bytes; i++) out[i] = (length >>> (8 * i)) & 255; return out; };
/** Everything that the instructions name, once: first who signs, and among those and among the rest, first what changes. */
function accountsOf(instructions: TransactionInstruction[]) {
  const flags = new Map<string, number>();
  const add = (address: PublicKey, flag: number) => flags.set(address.toBase58(), (flags.get(address.toBase58()) ?? 0) | flag);
  for (const ix of instructions) for (const k of ix.keys) add(k.pubkey, (k.isSigner ? 2 : 0) | (k.isWritable ? 1 : 0));
  for (const ix of instructions) add(ix.programId, 0);
  return [...flags].sort(([, a], [, b]) => b - a).map(([address, flag]) => ({ address, signs: flag > 1, writes: flag % 2 === 1 }));
}
/** The instructions in the form that Squads takes. It keeps them with longer lengths (`kept`). */
function pack(instructions: TransactionInstruction[], kept: boolean): Uint8Array {
  const accounts = accountsOf(instructions), place = (a: PublicKey) => accounts.findIndex(({ address }) => address === a.toBase58()), few = kept ? 4 : 1;
  return concatBytes(
    Uint8Array.of(accounts.filter((a) => a.signs).length, accounts.filter((a) => a.signs && a.writes).length, accounts.filter((a) => !a.signs && a.writes).length),
    size(accounts.length, few), ...accounts.map(({ address }) => key(address).toBytes()),
    size(instructions.length, few),
    ...instructions.flatMap((ix) => [Uint8Array.of(place(ix.programId)), size(ix.keys.length, few), Uint8Array.from(ix.keys.map((k) => place(k.pubkey))), size(ix.data.length, kept ? 4 : 2), ix.data]),
    size(0, few) // No tables of addresses.
  );
}
/** The same for a change of the council: the new member comes in, and the old one goes. */
const swap = (old: string, next: string, votes: boolean) => concatBytes(size(2, 4), Uint8Array.of(0), key(next).toBytes(), Uint8Array.of(votes ? EVERYTHING : NO_VOTE, 1), key(old).toBytes());

/** Whether it changes the council itself. Squads carries that out only if nothing else has changed there since. */
export const ofItself = (data: Uint8Array) => mark("account", "ConfigTransaction").every((byte, i) => data[i] === byte);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
/** Which change this is. Null if it is anything that Talon wouldn't have written itself. */
export function readChange(council: string, index: number, data: Uint8Array): Change | null {
  try {
    const own = ofItself(data), r = reader(data, own ? "ConfigTransaction" : "VaultTransaction");
    const [of, , number] = [r.key(), r.key(), r.u64(), r.u8()]; // Whose, who proposed it, and which.
    if (of !== council || number !== index) return null;
    if (own) {
      const actions = r.rest(), at = (place: number) => new PublicKey(actions.slice(place, place + 32)).toBase58(), next = at(5), old = at(39), votes = actions[37] === EVERYTHING;
      return same(actions, swap(old, next, votes)) ? { kind: "replace", old, next, votes } : null;
    }
    // From the one seat that Talon knows, and with nobody else who signs.
    const [seat, , others] = [r.u8(), r.u8(), r.list(r.u8)], message = r.rest(), change = guess(r);
    return seat === 0 && !others.length && change && same(message, pack(instructionsOf(key(council), change), true)) ? change : null;
  } catch {
    return null;
  }
}
/** Which change it could be, from its instructions. Nothing here is checked. */
function guess(r: ReturnType<typeof reader>): Seated | null {
  r.u8(); r.u8(); r.u8(); // How many sign, and how many change.
  const keys = r.list(r.key), calls = r.list(() => ({ program: keys[r.u8()], on: r.list(r.u8).map((i) => keys[i]), data: Uint8Array.from(r.list(r.u8)) })), last = calls.at(-1);
  const by = (find: (name: ProgramName) => PublicKey, address: string) => PROGRAM_NAMES.find((name) => find(name).toBase58() === address)!;
  if (last?.program !== LOADER.toBase58()) return null;
  switch (last.data[0]) {
    case 3: {
      // Ahead of it, how long the upload is, and the hash of its code (holdsCode).
      const [length, hash] = calls.map((c) => c.data);
      return { kind: "update", program: by((name) => PROGRAMS[name].address, last.on[1]), upload: last.on[2], size: Number(new DataView(length.buffer).getBigUint64(3, true)) - UPLOAD_HEADER, hash: toBase64(hash.slice(3, 35)) };
    }
    case 5: return { kind: "discard", upload: last.on[0] };
    case 7: return { kind: "take", programs: calls.map((c) => by(programData, c.on[0])), from: last.on[1] };
    default: return null;
  }
}
/** That a proposal does what was read, and nothing else. It can't change any more, but a node could have said otherwise. */
export const doesAsRead = (council: string, index: number, data: Uint8Array): Condition[] => [{ account: changeAt(key(council), index).toBase58(), at: 0, length: data.length, hash: toBase64(keccak_256(data)) }];

// ── What can be done ─────────────────────────────────────────────────

type Meta = [PublicKey, boolean, boolean];
const squads = (name: string, keys: Meta[], ...data: Uint8Array[]) =>
  new TransactionInstruction({ programId: SQUADS, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: concatBytes(mark("global", name), ...data) });
const NOTHING = Uint8Array.of(0), SYSTEM: Meta = [SystemProgram.programId, false, false];

/** A new council. `createKey` gives it its address, and signs, as does `payer`. Nobody is above it. */
export function makeCouncil(payer: PublicKey, createKey: PublicKey, treasury: PublicKey, needs: number, waits: number, members: Member[]) {
  return squads(
    "multisig_create_v2",
    [[SETTINGS, false, false], [treasury, false, true], [councilFrom(createKey), false, true], [createKey, true, false], [payer, true, true], SYSTEM],
    NOTHING, size(needs, 2), size(members.length, 4), ...members.map(({ address, may }) => concatBytes(key(address).toBytes(), Uint8Array.of(may))), size(waits, 4), NOTHING, NOTHING
  );
}
/** Who gets what Squads charges. */
export const treasuryIn = (settings: Uint8Array) => { const r = reader(settings, "ProgramConfig"); r.key(); r.u64(); return new PublicKey(r.key()); };

/** Proposes a change, as the next one after `proposals`. `by` may propose, and pays the deposits. */
export function propose(council: PublicKey, proposals: number, by: PublicKey, change: Change): TransactionInstruction[] {
  const index = proposals + 1, keys: Meta[] = [[council, false, true], [changeAt(council, index), false, true], [by, true, false], [by, true, true], SYSTEM];
  const asked = (message: Uint8Array) => squads("vault_transaction_create", keys, Uint8Array.of(0, 0), size(message.length, 4), message, NOTHING);
  return [
    change.kind === "replace" ? squads("config_transaction_create", keys, swap(change.old, change.next, change.votes), NOTHING) : asked(pack(instructionsOf(council, change), false)),
    squads("proposal_create", [[council, false, false], [votesAt(council, index), false, true], [by, true, false], [by, true, true], SYSTEM], u64(index), Uint8Array.of(0)),
  ];
}
export type Vote = "approve" | "decline" | "stop";
/** `stop` is for what was approved already. */
export const vote = (council: PublicKey, index: number, by: PublicKey, how: Vote) =>
  squads({ approve: "proposal_approve", decline: "proposal_reject", stop: "proposal_cancel" }[how], [[council, false, false], [by, true, true], [votesAt(council, index), false, true]], NOTHING);
/** Does what was approved, once it has waited. `by` is a member who may. */
export function carryOut(council: PublicKey, index: number, by: PublicKey, change: Change): TransactionInstruction {
  const [votes, what] = [votesAt(council, index), changeAt(council, index)], seat = seatOf(council).toBase58();
  // There, the program in the place of an account means none: nobody has to pay for more room, since one comes for each that goes.
  if (change.kind === "replace") return squads("config_transaction_execute", [[council, false, true], [by, true, false], [votes, false, true], [what, false, false], [SQUADS, false, false], [SQUADS, false, false]]);
  return squads(
    "vault_transaction_execute",
    [[council, false, false], [votes, false, true], [what, false, false], [by, true, false], ...accountsOf(instructionsOf(council, change)).map(({ address, signs, writes }): Meta => [key(address), signs && address !== seat, writes])]
  );
}
