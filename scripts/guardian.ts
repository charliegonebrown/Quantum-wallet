/**
 * Who may change Talon's programs. Never an ordinary Ed25519 key, which a
 * quantum computer could break: either the guardian, a Falcon-512 key of this
 * repository's, or a Talon wallet, whose owner approves each new version.
 *
 *   take                         the guardian takes what the payer controls: a program's first deploy
 *   approve <program> <upload>   puts an upload live (scripts/hand-in.sh made it)
 *   give <wallet> <program>...   hands programs to a Talon wallet, for good
 *   lock <program>...            removes the authority: nobody can ever change them again
 *   room <program> <bytes>       makes sure that a version of that size fits
 *   who                          prints the guardian's address
 *   test                         on a local validator: all of it, and that nobody else can
 *
 * Nothing here can change what a Talon wallet controls.
 *
 * `take` uses SetAuthorityChecked, which the new authority must sign too, so it
 * can't go to an account that doesn't work. `give` can't do that, because the
 * wallet's key never leaves its phone. Instead it asks for PROOF: a message
 * signed in that wallet (Settings, Signed messages), containing PLEDGE.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { FALCON512, falconAccount } from "../lib/account";
import { checkMessage, signMessage } from "../lib/message";
import { toBase64 } from "../lib/encoding";
import { LIVE_HEADER, LOADER, PROGRAMS, PROGRAM_NAMES, UPLOAD_HEADER, approveUpdate, controllerOf, moveControl, programData, type ProgramName } from "../lib/programs";
import { createV1Transaction, execute, fetchVectorAccount, validUntil } from "../lib/vector/index";

const PLEDGE = "I will approve updates to Talon";
/** As typed on a phone: capitals and spaces don't matter. */
const plain = (words: string) => words.toLowerCase().replace(/\s+/g, " ").trim();
const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
const connection = new Connection(RPC_URL, { commitment: "confirmed", ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}) });
const read = (file: string) => Uint8Array.from(JSON.parse(readFileSync(file, "utf8")));
const payer = await Keypair.fromSeed(local ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0)) : read(process.env.PAYER_FILE!).slice(0, 32));
const ordinary = payer.publicKey.toBase58();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function retry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 8) throw error;
      await sleep(local ? 300 : 2500);
    }
  }
}

async function send(instructions: TransactionInstruction[]) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer]);
  const signature = await connection.sendTransaction(tx);
  for (let attempt = 0; attempt < 45; attempt++) {
    const response = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[signature]] }),
    }).catch(() => null);
    const status = response?.ok ? (await response.json()).result?.value?.[0] : null;
    if (status?.err) throw new Error(`InstructionError ${JSON.stringify(status.err)}`);
    if (status && status.confirmationStatus !== "processed") {
      if (!local) console.log(`      https://explorer.solana.com/tx/${signature}?cluster=devnet`);
      return;
    }
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
}

const bytesOf = (name: ProgramName) => retry(async () => { const info = await connection.getAccountInfo(programData(name)); return info && Uint8Array.from(info.data); });
/** Who controls a program. Undefined if it isn't deployed. */
const controller = async (name: ProgramName) => { const bytes = await bytesOf(name); return bytes ? controllerOf(bytes) : undefined; };
async function settle(name: ProgramName, wanted: string | null) {
  for (let i = 0; i < 20; i++) {
    if ((await controller(name)) === wanted) return console.log(`ok    ${name} is controlled by ${wanted ?? "nobody, ever again"}`);
    await sleep(local ? 300 : 2000);
  }
  throw new Error(`FAILED: ${name} is controlled by ${await controller(name)}`);
}

// ── The guardian ─────────────────────────────────────────────────────

type Falcon = ReturnType<typeof falcon.keygen>;
const guardianKeys = (): Falcon => falcon.keygen(local ? new Uint8Array(48).fill(7) : read(process.env.GUARDIAN_FILE!));

async function asGuardian(keys: Falcon, instruction: TransactionInstruction, secretKey = keys.secretKey) {
  const account = falconAccount(keys.publicKey), { nonce } = await retry(() => fetchVectorAccount(connection, account.address));
  const { instructions } = await execute({
    signers: [{ ...account.at(nonce), sign: (message) => falcon.sign(message, secretKey) }],
    feePayer: payer.publicKey,
    instructions: [instruction],
    validUntil: await validUntil(connection),
  });
  await send(instructions);
}
/** Hands a program over with the present authority's signature alone. Without `to`, to nobody. */
const setAuthority = (name: ProgramName, from: PublicKey, to?: PublicKey) =>
  new TransactionInstruction({
    programId: LOADER,
    keys: [{ pubkey: programData(name), isSigner: false, isWritable: true }, { pubkey: from, isSigner: true, isWritable: false }, ...(to ? [{ pubkey: to, isSigner: false, isWritable: false }] : [])],
    data: Buffer.from([4, 0, 0, 0]),
  });

async function take(keys: Falcon) {
  const guardian = falconAccount(keys.publicKey);
  if (!(await connection.getAccountInfo(guardian.address))) await send(guardian.initialize(payer.publicKey));
  const account = await retry(() => fetchVectorAccount(connection, guardian.address));
  if (!account.verifier.equals(FALCON512)) throw new Error("The guardian isn't a Falcon account");
  for (const name of PROGRAM_NAMES) {
    const who = await controller(name);
    if (who === ordinary) await asGuardian(keys, moveControl(payer.publicKey, guardian.address, name));
    else if (who !== guardian.address.toBase58()) { console.log(`      ${name} stays with ${who}`); continue; }
    await settle(name, guardian.address.toBase58());
  }
}

async function approve(keys: Falcon, name: ProgramName, upload: PublicKey) {
  const code = Uint8Array.from((await retry(() => connection.getAccountInfo(upload)))!.data).slice(UPLOAD_HEADER);
  await asGuardian(keys, approveUpdate(falconAccount(keys.publicKey).address, name, upload));
  for (let i = 0; i < 20; i++) {
    const live = (await bytesOf(name))!.subarray(LIVE_HEADER);
    if (Buffer.compare(live.subarray(0, code.length), code) === 0 && live.subarray(code.length).every((b) => b === 0)) return console.log(`ok    ${name}: the upload is live`);
    await sleep(local ? 300 : 2000);
  }
  throw new Error(`FAILED: ${name} isn't what was uploaded`);
}

async function lock(keys: Falcon, names: ProgramName[]) {
  const guardian = falconAccount(keys.publicKey).address;
  for (const name of names) {
    const who = await controller(name);
    if (who !== null && who !== guardian.toBase58()) throw new Error(`${name} is controlled by ${who}. Only that wallet can lock it.`);
    if (who) await asGuardian(keys, setAuthority(name, guardian));
    await settle(name, null);
  }
}

// ── The owner's wallet ───────────────────────────────────────────────

async function give(keys: Falcon, wallet: string, names: ProgramName[], proof: string) {
  if (!names.length) throw new Error("Which programs?");
  // The key works, and is this wallet's: it signed these words. checkMessage throws if it didn't.
  const { address, message } = checkMessage(proof);
  if (address !== wallet) throw new Error(`The proof is from ${address}`);
  if (!plain(message).startsWith(plain(PLEDGE))) throw new Error(`The proof must say: ${PLEDGE}`);
  // It is turned on, and checked by the Falcon verifier.
  const account = await retry(() => fetchVectorAccount(connection, new PublicKey(wallet)));
  if (!account.verifier.equals(FALCON512)) throw new Error("That isn't a Falcon wallet");
  const guardian = falconAccount(keys.publicKey).address;
  for (const name of names) {
    if ((await controller(name)) !== wallet) await asGuardian(keys, setAuthority(name, guardian, new PublicKey(wallet)));
    await settle(name, wallet);
  }
}

/** Solana only takes a version that fits where the last one was. Anyone may pay for more room. */
async function room(name: ProgramName, size: number) {
  const bytes = await bytesOf(name);
  if (!bytes) throw new Error(`${name} isn't deployed`);
  const short = size + LIVE_HEADER - bytes.length;
  if (short <= 0) return console.log(`ok    ${name}: ${size} bytes fit`);
  const more = Math.max(short, 10_240), data = new Uint8Array(8); // Solana adds no less at a time.
  new DataView(data.buffer).setUint32(0, 6, true);
  new DataView(data.buffer).setUint32(4, more, true);
  await send([new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: programData(name), isSigner: false, isWritable: true }, { pubkey: PROGRAMS[name].address, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, { pubkey: payer.publicKey, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(data),
  })]);
  for (let i = 0; i < 20 && (await bytesOf(name))!.length < size + LIVE_HEADER; i++) await sleep(local ? 300 : 2000);
  if ((await bytesOf(name))!.length < size + LIVE_HEADER) throw new Error(`FAILED: ${name} has no room for ${size} bytes`);
  console.log(`ok    ${name}: made room for ${size} bytes`);
}

// ── What must not work ───────────────────────────────────────────────

async function refused(what: string, work: () => Promise<unknown>) {
  let reason = "";
  try {
    await work();
  } catch (error) {
    reason = String((error as Error).message);
  }
  if (!reason) throw new Error(`FAILED: ${what} was accepted`);
  if (!/simulation|instruction|program error|proof|signature|only that wallet/i.test(reason)) throw new Error(`${what}: ${reason}`);
  console.log(`ok    refused: ${what}`);
}
const random = () => falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));

async function attack(keys: Falcon) {
  const guardian = falconAccount(keys.publicKey).address, held = [];
  for (const name of PROGRAM_NAMES) if ((await controller(name)) === guardian.toBase58()) held.push(name);
  for (const name of held.slice(0, 1)) {
    await refused(`the ordinary key taking ${name} back`, () => send([setAuthority(name, payer.publicKey, payer.publicKey)]));
    await refused(`another Falcon key taking ${name}`, () => asGuardian(keys, setAuthority(name, guardian, payer.publicKey), random().secretKey));
  }
}

async function test() {
  const keys = guardianKeys(), guardian = falconAccount(keys.publicKey).address;
  await take(keys);
  await attack(keys);
  // A new version, as a deploy does it. The guardian never lends its power to an ordinary key.
  const shell = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  const uploadTo = (to: PublicKey) => { shell("solana-keygen", "new", "--no-bip39-passphrase", "--silent", "--force", "-o", "guardian-keypair.json"); shell("scripts/hand-in.sh", "guard", "programs-out/guard.so", to.toBase58(), "guardian-keypair.json"); return new PublicKey(shell("solana-keygen", "pubkey", "guardian-keypair.json")); };
  const upload = uploadTo(guardian);
  await refused("the ordinary key putting an upload live", () => send([approveUpdate(payer.publicKey, "guard", upload)]));
  await approve(keys, "guard", upload);
  // To a wallet, by its own word only.
  const next = random(), wallet = falconAccount(next.publicKey), address = wallet.address.toBase58();
  const says = (words: string, by = next, as = address) => signMessage({ address: as, publicKey: toBase64(by.publicKey) } as Parameters<typeof signMessage>[0], words, async () => by.secretKey.slice());
  await send(wallet.initialize(payer.publicKey));
  const other = random();
  await refused("handing over on another wallet's word", async () => give(keys, address, ["guard"], await says(PLEDGE, other, falconAccount(other.publicKey).address.toBase58())));
  await refused("on words that say something else", async () => give(keys, address, ["guard"], await says("Hello")));
  await refused("on words changed after signing", async () => give(keys, address, ["guard"], (await says("I will approve nothing")).replace("I will approve nothing", PLEDGE)));
  await give(keys, address, ["guard"], await says(`${PLEDGE} with this wallet.`));
  await refused("the guardian taking it back", () => asGuardian(keys, setAuthority("guard", guardian, guardian)));
  await refused("the ordinary key taking it", () => send([setAuthority("guard", payer.publicKey, payer.publicKey)]));
  const theirs = uploadTo(wallet.address);
  await refused("the guardian putting the wallet's upload live", () => approve(keys, "guard", theirs));
  await take(keys);
  if ((await controller("guard")) !== address) throw new Error("FAILED: a deploy took the wallet's program");
  console.log("ok    a deploy leaves the wallet's program alone");
  await refused("the guardian locking it", () => lock(keys, ["guard"]));
  // For good.
  await lock(keys, ["falcon"]);
  await refused("the guardian changing a locked program", () => asGuardian(keys, setAuthority("falcon", guardian, guardian)));
}

const [action, ...rest] = process.argv.slice(2), names = (list: string[]) => list.map((n) => { if (!PROGRAM_NAMES.includes(n as ProgramName)) throw new Error(`No program ${n}`); return n as ProgramName; });
if (action === "room") await room(names(rest.slice(0, 1))[0], Number(rest[1]));
else if (action === "who") console.log(falconAccount(guardianKeys().publicKey).address.toBase58());
else if (action === "test" && local) await test();
else {
  const keys = guardianKeys();
  console.log(`Guardian: ${falconAccount(keys.publicKey).address.toBase58()}`);
  if (action === "take") { await take(keys); await attack(keys); }
  else if (action === "approve") await approve(keys, names(rest.slice(0, 1))[0], new PublicKey(rest[1]));
  else if (action === "lock") await lock(keys, names(rest));
  else if (action === "give") await give(keys, rest[0], names(rest.slice(1)), process.env.PROOF ?? "");
  else throw new Error("take, approve, give, lock, room, who or test");
}
process.exit(0);
