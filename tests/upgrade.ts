/**
 * A new version of a program, from upload to live, with a Talon wallet in
 * control: what GitHub does (scripts/hand-in.sh), what the owner signs in
 * Talon, and what nobody else can do. The validator starts with the vault
 * program that is live on devnet today (programs.yml), so this rehearses the
 * next real update, with a vault in use.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { controllersOfPrograms, livePrograms, uploadsFor } from "../lib/chain";
import { POCKET_SIZE, VAULT_SIZE, readPocket, readVault } from "../lib/guard";
import { LIVE_HEADER, LOADER, PROGRAM_NAMES, approveUpdate, moveControl, programData, type ProgramName } from "../lib/programs";
import { createTokenAccount, tokenAccount } from "../lib/token";
import { prepareVault, readOp, type VaultOp } from "../lib/vault-ops";
import { act, balance, bytesAt, check, local, nonceOf, payer, refusals, rentOf, send, sleep, talon, until, wallet, type Wallet } from "./harness";

if (!local) throw new Error("This one is for a local validator.");
const shell = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
async function run(op: VaultOp, ...wallets: Wallet[]) {
  const signers = [];
  for (const w of wallets) signers.push({ publicKey: w.publicKey, nonce: await nonceOf(w) });
  const prepared = prepareVault(readOp(JSON.parse(JSON.stringify(op))), signers, await until(), payer.publicKey.toBase58());
  await send(prepared.finish(prepared.messages.map((message, i) => falcon.sign(message, wallets[i].secretKey))));
  await sleep(1500); // A new version works from the next block on.
}
const loader = (tag: number, keys: [PublicKey, boolean, boolean][], ...data: number[]) =>
  new TransactionInstruction({ programId: LOADER, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from([tag, 0, 0, 0, ...data]) });

const DEPLOYER = new PublicKey("7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i");
const file = (name: string) => `programs-out/${name}.so`;
/** Whether a program's live code is this file, and nothing after it. */
async function runs(name: ProgramName, so: string) {
  const code = (await bytesAt(programData(name)))!.subarray(LIVE_HEADER), wanted = readFileSync(so);
  return Buffer.compare(code.subarray(0, wanted.length), wanted) === 0 && code.subarray(wanted.length).every((b) => b === 0);
}
let uploads = 0;
/** What GitHub does: uploads a version and hands it to a wallet. */
function handIn(name: ProgramName, so: string, to: PublicKey) {
  const key = `upload-keypair-${uploads++}.json`;
  shell("solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--force", "-o", key);
  console.log(`      ${shell("scripts/hand-in.sh", name, so, to.toBase58(), key).split("\n").at(-1)}`);
  return new PublicKey(shell("solana-keygen", "pubkey", key));
}
const refused = refusals(async () => Buffer.from((await bytesAt(programData("guard")))!).toString("base64"));

const owner = await wallet(), next = await wallet(), thief = await wallet();
const [me, them, bad] = [owner.account.address, next.account.address, thief.account.address];
const shop = (await Keypair.generate()).publicKey, vault = talon.address(me);
await send([me, them].map((to) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports: 30_000_000 })));

// A vault, made and used with the version that is live on devnet.
await act([owner], [talon.create(payer.publicKey, me, them, 2_000_000n, 60)]);
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vault, lamports: 20_000_000 })]);
await act([owner], [talon.spend(me, vault, shop, 1_000_000n)]);
const before = readVault((await bytesAt(vault))!), size = (await bytesAt(vault))!.length;
check((await balance(shop)) === 1_000_000, `a vault works with the version live on devnet  (${readFileSync(file("live-guard")).length} bytes)`);

// Control goes to the owner's wallet.
await send(PROGRAM_NAMES.map((name) => loader(4, [[programData(name), false, true], [payer.publicKey, true, false], [me, false, false]])));
check(Object.values(await controllersOfPrograms()).every((c) => c === me.toBase58()), "a Talon wallet controls all three programs");
await refused("the ordinary key taking one back", () => send([loader(4, [[programData("guard"), false, true], [payer.publicKey, true, false], [payer.publicKey, false, false]])]));

// Uploaded and handed in: nothing is live, and nobody can change it or put it live but the owner.
const upload = handIn("guard", file("guard"), me);
const waiting = await uploadsFor(me.toBase58());
check(waiting.length === 1 && waiting[0].address === upload.toBase58() && waiting[0].program === "guard", "Talon finds the upload, and recognises its code");
check(await runs("guard", file("live-guard")), "it isn't live yet");
await refused("the key that uploaded it changing it", () => send([loader(1, [[upload, false, true], [payer.publicKey, true, false]], 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4)]));
await refused("the key that uploaded it putting it live", () => send([approveUpdate(payer.publicKey, "guard", upload)]));
await refused("another wallet putting it live", () => act([thief], [approveUpdate(bad, "guard", upload)]));
const unsigned = approveUpdate(me, "guard", upload);
unsigned.keys[6].isSigner = false;
await refused("putting it live without the owner's signature", () => send([unsigned]));

const paid = await balance(upload), had = await balance(DEPLOYER);
await run({ type: "approveUpdate", program: "guard", upload: upload.toBase58() }, owner);
check(await runs("guard", file("guard")), "the owner approves, and the new version is live, byte for byte");
check((await bytesAt(upload)) === null && (await balance(DEPLOYER)) > had, `the upload is gone, and its deposit back with the deploy key  (${(await balance(DEPLOYER)) - had} of ${paid})`);
check((await controllersOfPrograms()).guard === me.toBase58() && (await uploadsFor(me.toBase58())).length === 0, "the owner still controls it, and nothing else waits");

// The vault from before.
const after = readVault((await bytesAt(vault))!);
check(size === (await bytesAt(vault))!.length && after.owner === before.owner && after.limit === before.limit && after.spent === before.spent && after.recovery === before.recovery, "the vault is as it was");
await refused("it forgetting what was spent today", () => act([owner], [talon.spend(me, vault, shop, 1_500_000n)]), 3);
await act([owner], [talon.spend(me, vault, shop, 500_000n)]);
check((await balance(shop)) === 1_500_000, "and goes on within its limit");
const mint = await Keypair.generate();
await send([
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, lamports: await rentOf(82), space: 82, programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") }),
  new TransactionInstruction({ programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), keys: [{ pubkey: mint.publicKey, isSigner: false, isWritable: true }], data: Buffer.from([20, 6, ...payer.publicKey.toBytes(), 0]) }),
  createTokenAccount(payer.publicKey, vault, mint.publicKey),
], [mint]);
await run({ type: "limitToken", vault: vault.toBase58(), mint: mint.publicKey.toBase58(), limit: "5", open: { maker: me.toBase58(), rent: `${await rentOf(POCKET_SIZE)}` } }, owner);
check(readPocket((await bytesAt(talon.pocket(vault, mint.publicKey)))!, after.epoch).waiting?.kind === "limit" && (await bytesAt(tokenAccount(vault, mint.publicKey))) !== null, "and now takes tokens, under rules of their own");
const fresh = talon.address(them);
await act([next], [talon.create(payer.publicKey, them, me, 1_000_000n, 60)]);
check((await bytesAt(fresh))!.length === VAULT_SIZE, "new vaults are made in the new form");

// A much longer version, which must be given room first. Then declined, and approved.
const longer = handIn("guard", file("falcon"), me);
await run({ type: "approveUpdate", program: "guard", upload: longer.toBase58() }, owner);
check(await runs("guard", file("falcon")), "a longer version fits, and goes live");
const declined = handIn("guard", file("guard"), me);
await run({ type: "declineUpdate", upload: declined.toBase58() }, owner);
check((await bytesAt(declined)) === null && (await runs("guard", file("falcon"))), "a declined one is deleted, and nothing changes");
await run({ type: "approveUpdate", program: "guard", upload: handIn("guard", file("guard"), me).toBase58() }, owner);
check(await runs("guard", file("guard")), "a shorter version takes its place whole");
await act([owner], [talon.cancelToken(me, vault, mint.publicKey, 1n)]);
check(readPocket((await bytesAt(talon.pocket(vault, mint.publicKey)))!, after.epoch).waiting === null, "and the vault still works");

// The two programs that check and run what a wallet signs can be replaced by what they check and run.
for (const name of ["vector", "falcon"] as const) {
  await run({ type: "approveUpdate", program: name, upload: handIn(name, file(name), me).toBase58() }, owner);
  check(await runs(name, file(name)), `the ${name} program is replaced on the same signature`);
}
check((await livePrograms()).length === 3, "Talon sees all three as it expects them");

// To another wallet, only if that one signs too.
const alone = moveControl(me, them, "guard");
alone.keys[2].isSigner = false;
await refused("handing control to a wallet that didn't sign", () => act([owner], [alone]));
await run({ type: "moveControl", programs: [...PROGRAM_NAMES] }, owner, next);
check(Object.values(await controllersOfPrograms()).every((c) => c === them.toBase58()), "control of all three moves to another wallet in one step");
await refused("the old wallet taking it back", () => act([owner], [loader(4, [[programData("guard"), false, true], [me, true, false], [me, false, false]])]));
await run({ type: "approveUpdate", program: "guard", upload: handIn("guard", file("guard"), them).toBase58() }, next);
check(await runs("guard", file("guard")), "and that wallet approves from then on");
console.log("\nA Talon wallet controls the programs, and nobody else does.");
process.exit(0);
