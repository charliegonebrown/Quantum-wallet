/**
 * Looks at what decides about everybody's money on Solana, and fails if any of
 * it isn't as this source says: who may change Talon's programs, the code that
 * they have, what was proposed about them and what is approved, and the two
 * programs of others that Talon relies on. It only reads, and needs no key, so
 * anyone can run it, and should (docs/RUNBOOK.md, "Watching the programs"):
 *
 *   npm ci && bun scripts/watch.ts
 */
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { controllersOfPrograms, councilNow, programControl, rpc, uploadsFor, type Proposal } from "../lib/chain";
import { SQUADS, VOTE, voters } from "../lib/council";
import { LIGHTHOUSE } from "../lib/expect";
import { NETWORK } from "../lib/network";
import { derive } from "../lib/pda";
import { LIVE_HEADER, LOADER, PROGRAMS, PROGRAM_NAMES, programData, type ProgramName } from "../lib/programs";
import builds from "../lib/programs.json";
import { said, span, when } from "./council-words";

/** The least that a change has to wait, in seconds, for people to have a chance to see it. */
const LEAST_WAIT = 86_400;
/** The code of others' programs, as it was when we looked at them: on devnet, their makers can change it. */
const OTHERS: [string, PublicKey, string][] = [
  ["Lighthouse, which checks what a signature rests on", LIGHTHOUSE, "b70084e0d1de4a551c2bf9740a9b5012600edb98b56fd84065f0e8f47762529a"],
  ["Squads, which counts the votes", SQUADS, "57a8d2d7ef5409df250415135f29f83da876e5adf5a2e5b5752e323cfb4f2f74"],
];

const lines: [string, string, boolean][] = [];
const note = (what: string, is: string, ok = true) => void lines.push([what, is, ok]);
/** The code of a live program, without the empty bytes that can follow it, and its hash. */
async function codeAt(address: PublicKey) {
  const { value } = await rpc<{ value: { owner: string; data: [string, string] } | null }>("getAccountInfo", [address.toBase58(), { encoding: "base64", commitment: "confirmed" }]);
  if (value?.owner !== LOADER.toBase58()) return null;
  const code = Buffer.from(value.data[0], "base64").subarray(LIVE_HEADER);
  let end = code.length;
  while (end > 0 && code[end - 1] === 0) end--;
  const hash = (length: number) => createHash("sha256").update(code.subarray(0, length)).digest("hex");
  return { end, whole: hash(end), first: (size: number) => (end <= size && code.length >= size ? hash(size) : null) };
}

// Who may change them, and what they are.
const council = NETWORK.council && (await councilNow(NETWORK.council)), controllers = await controllersOfPrograms(), allowed = [NETWORK.keeper, council?.council.seat];
for (const name of PROGRAM_NAMES) {
  const who = controllers[name], expected: { size: number; sha256: string; before?: { size: number; sha256: string } } = builds[name], live = await codeAt(programData(name));
  note(`${PROGRAMS[name].title}: who may change it`, who === null ? "nobody, ever" : who === council?.council.seat ? "the council" : who, who === null || allowed.includes(who));
  const is = live && live.first(expected.size) === expected.sha256 ? "this version" : live && expected.before && live.first(expected.before.size) === expected.before.sha256 ? "the version before, until this one is approved" : "";
  note(`${PROGRAMS[name].title}: its code`, is || `something else: ${live?.whole ?? "none"}`, !!is);
}
const control = await programControl();
note("How they are controlled", { locked: "nobody can change them", shared: "by several Falcon wallets together, and then it waits", falcon: "by one Falcon wallet, at once", ordinary: "an ordinary key has a say" }[control], control !== "ordinary");

// What is on its way.
if (council) {
  const { needs, waits, members } = council.council, others = members.filter((m) => !(m.may & VOTE)), about = (p: Proposal) => `${said(p.change)}. ${p.approved.length} of ${needs} approved${p.state === "approved" ? `, and it can happen from ${when(p.from)} UTC` : ""}`;
  note("The council", `${needs} of ${voters(council.council).length} decide, and then it waits ${span(waits)}: ${voters(council.council).join(", ")}`, needs > 1 && waits >= LEAST_WAIT);
  note("Who else may propose, without a vote", others.map((m) => m.address).join(", ") || "nobody", others.every((m) => m.address === NETWORK.deployer));
  for (const p of council.proposals) note(`Proposal ${p.index}, ${p.state}`, about(p), !!p.change);
  if (!council.proposals.length) note("Proposals", "none");
  if (council.more) note("More proposals than were looked at", `${council.more}`, false);
}
// Anybody can name anybody for an upload, so one that Talon doesn't know is no reason for alarm here: it can only be declined.
if (Object.values(controllers).includes(NETWORK.keeper)) for (const u of await uploadsFor(NETWORK.keeper)) note("Uploaded for the wallet that decides", `${u.address}, ${u.program ? `a new ${PROGRAMS[u.program as ProgramName].title.toLowerCase()} program` : "which Talon doesn't know, and won't let it approve"}`);

// What others wrote.
for (const [name, program, known] of OTHERS) {
  if (program.equals(SQUADS) && !council) continue;
  const code = await codeAt(derive(LOADER, program.toBytes()));
  note(name, code?.whole === known ? "as we know it" : `it has changed: ${code?.whole ?? "it is gone"}`, code?.whole === known);
}

for (const [what, is, ok] of lines) console.log(`${ok ? "ok   " : "WRONG"} ${what}: ${is}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, ["| | What | On Solana |", "| --- | --- | --- |", ...lines.map(([what, is, ok]) => `| ${ok ? "as it should be" : "**WRONG**"} | ${what} | ${is} |`), ""].join("\n"));
const wrong = lines.filter(([, , ok]) => !ok);
if (wrong.length) {
  console.log(`\n${wrong.length} ${wrong.length > 1 ? "things aren't" : "thing isn't"} as it should be. What to do is in docs/RUNBOOK.md, "Watching the programs".`);
  process.exit(1);
}
console.log("\nAll as it should be.");
process.exit(0);
