/**
 * The vault program on a real validator, with Falcon keys as owner and recovery
 * key. GUARD_ID names the program; RPC_URL and PAYER_FILE as in attacks.ts.
 * Takes over a minute: it waits out a real waiting period.
 */
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { createV1Transaction, createWithdrawInstruction, execute, fetchVectorAccount, validUntil } from "../lib/vector/index";
import { falconAccount } from "../lib/account";
import { VAULT_SIZE, guard, readVault } from "../lib/guard";

const RPC_URL = process.env.RPC_URL ?? "http://localhost:8899";
const local = RPC_URL.includes("localhost");
if (!local && !RPC_URL.includes("devnet")) throw new Error("Devnet or a local validator only.");
const connection = new Connection(RPC_URL, { commitment: "confirmed", ...(local ? { wsEndpoint: "ws://localhost:8900" } : {}) });
const payer = await Keypair.fromSeed(
  local
    ? Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0))
    : Uint8Array.from(JSON.parse(readFileSync(process.env.PAYER_FILE!, "utf8"))).slice(0, 32)
);
const program = new PublicKey(process.env.GUARD_ID!);
const talon = guard(program);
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
const balance = (address: PublicKey) => retry(async () => Number(await connection.getBalance(address)));

async function send(instructions: TransactionInstruction[]) {
  const { blockhash } = await retry(() => connection.getLatestBlockhash());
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
      if (!local) await sleep(3000);
      return;
    }
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
}

type Wallet = { account: ReturnType<typeof falconAccount>; secretKey: Uint8Array };
async function wallet(): Promise<Wallet> {
  const { publicKey, secretKey } = falcon.keygen(crypto.getRandomValues(new Uint8Array(48)));
  const account = falconAccount(publicKey);
  await send(account.initialize(payer.publicKey));
  return { account, secretKey };
}
async function act(wallets: Wallet[], instructions: TransactionInstruction[]) {
  const signers = [];
  for (const { account, secretKey } of wallets) {
    const { nonce } = await retry(() => fetchVectorAccount(connection, account.address));
    signers.push({ ...account.at(nonce), sign: (message: Uint8Array) => falcon.sign(message, secretKey) });
  }
  const until = await retry(() => validUntil(connection));
  return send((await execute({ signers, feePayer: payer.publicKey, instructions, validUntil: until })).instructions);
}

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok    ${what}`);
}
async function refused(what: string, work: () => Promise<unknown>, code?: number) {
  const before = await balance(vault);
  let error: any;
  try {
    await work();
  } catch (caught) {
    error = caught;
  }
  if (!error) throw new Error(`FAILED: ${what} was accepted`);
  const reason = [error.message, ...(error.logs ?? error.transactionLogs ?? []), JSON.stringify(error.cause ?? error.context ?? {}, (_, v) => (typeof v === "bigint" ? `${v}` : v))].join(" ");
  if (!/simulation|instruction|program error/i.test(reason)) throw error;
  // Where the node says which rule refused it, it must be the right one.
  const given = /custom program error: 0x([0-9a-f]+)/i.exec(reason);
  if (code !== undefined && given && parseInt(given[1], 16) !== code) throw new Error(`FAILED: ${what}: expected error ${code}, got ${given[1]}`);
  if ((await balance(vault)) !== before) throw new Error(`FAILED: ${what} moved SOL`);
  console.log(`ok    refused: ${what}${given ? `  (error ${parseInt(given[1], 16)})` : ""}`);
}

const owner = await wallet(), recovery = await wallet(), thief = await wallet(), next = await wallet();
const [me, safe, bad] = [owner.account.address, recovery.account.address, thief.account.address];
const vault = talon.address(me);
const shop = (await Keypair.generate()).publicKey;
const DELAY = 60, LIMIT = 2_000_000n;
const state = () => retry(async () => readVault(Uint8Array.from((await connection.getAccountInfo(vault))!.data)));

// Create it: its rent goes through the owner's system address, so the owner pays.
const rent = Number(await connection.getMinimumBalanceForRentExemption(VAULT_SIZE));
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 30_000_000 })]);
const create = (recoveryKey: PublicKey) => [
  createWithdrawInstruction(me, owner.account.systemAddress, BigInt(rent)),
  talon.create(owner.account.systemAddress, me, recoveryKey, LIMIT, DELAY),
];
await refused("a vault whose recovery key is the owner's own", () => act([owner], create(me)), 8);
await act([owner], create(safe));
const made = await state();
check(made.owner === me.toBase58() && made.recovery === safe.toBase58() && made.limit === LIMIT && made.delay === DELAY, "the vault holds the rules its owner signed");
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vault, lamports: 20_000_000 })]);
await refused("creating it again to reset its rules", () => act([owner], create(bad)));

// Accounts that are not what they claim to be.
const sendWith = async (instructions: TransactionInstruction[], extra: Keypair[]) => {
  const { blockhash } = await retry(() => connection.getLatestBlockhash());
  const tx = createV1Transaction({ feePayer: payer.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([payer, ...extra]);
  const signature = await connection.sendTransaction(tx);
  for (let attempt = 0; attempt < 45; attempt++) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status?.err) throw new Error(`InstructionError ${JSON.stringify(status.err)}`);
    if (status && status.confirmationStatus !== "processed") return;
    await sleep(local ? 400 : 2000);
  }
  throw new Error("Not confirmed in time");
};
const blank = await Keypair.generate();
await sendWith([SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: blank.publicKey, lamports: rent + 5_000_000, space: VAULT_SIZE, programId: program })], [blank]);
const posing = talon.spend(me, vault, shop, 1n);
posing.keys[1].pubkey = blank.publicKey;
await refused("a blank account the program owns, posing as a vault", () => act([owner], [posing]), 0);
const foreign = talon.spend(me, vault, shop, 1n);
foreign.keys[1].pubkey = me;
await refused("another program's account posing as the vault", () => act([owner], [foreign]));
const readOnly = talon.spend(me, vault, shop, 1n);
readOnly.keys[1].isWritable = false;
await refused("the vault passed as read-only", () => act([owner], [readOnly]));
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: bad, lamports: 10_000_000 })]);
const theirs = () => [createWithdrawInstruction(bad, thief.account.systemAddress, BigInt(rent)), talon.create(thief.account.systemAddress, bad, safe, LIMIT, DELAY)];
const fakeSystem = theirs();
fakeSystem[1].keys[3].pubkey = shop;
await refused("creating a vault with a fake system program", () => act([thief], fakeSystem));
const elsewhere = theirs();
elsewhere[1].keys[2].pubkey = (await Keypair.generate()).publicKey;
await refused("creating a vault at an address not derived from its owner", () => act([thief], elsewhere));
const forOther = theirs();
forOther[1].keys[2].pubkey = vault;
await refused("creating a vault at another owner's vault address", () => act([thief], forOther));

// Spending
await act([owner], [talon.spend(me, vault, shop, 1_500_000n)]);
check((await balance(shop)) === 1_500_000, "the owner spends within the limit at once");
await refused("spending past the day's limit", () => act([owner], [talon.spend(me, vault, shop, 600_000n)]), 3);
await refused("two spends in one transaction that pass it together", () => act([owner], [talon.spend(me, vault, shop, 400_000n), talon.spend(me, vault, shop, 400_000n)]), 3);
await refused("another wallet spending", () => act([thief], [talon.spend(bad, vault, bad, 1n)]), 1);
await refused("the recovery key spending", () => act([recovery], [talon.spend(safe, vault, safe, 1n)]), 1);
const unsigned = talon.spend(me, vault, bad, 1n);
unsigned.keys[0].isSigner = false;
await refused("spending without the owner's signature", () => send([unsigned]));

// Waiting
await act([owner], [talon.requestTransfer(me, vault, shop, 9_000_000n)]);
const asked = Date.now();
let { waiting } = await state();
check(waiting?.kind === "transfer" && waiting.amount === 9_000_000n && waiting.to === shop.toBase58(), "a larger transfer waits");
await refused("doing it before its time", () => send([talon.execute(vault, shop, waiting!.id)]), 6);
await refused("a second request at the same time", () => act([owner], [talon.requestTransfer(me, vault, bad, 1n)]), 4);
await refused("another wallet cancelling it", () => act([thief], [talon.cancel(bad, vault, waiting!.id)]), 1);
await sleep(Math.max(0, asked + (DELAY + 25) * 1000 - Date.now()));
await refused("sending it to someone else", () => send([talon.execute(vault, bad, waiting!.id)]), 7);
await send([talon.execute(vault, shop, waiting.id)]);
check((await balance(shop)) === 10_500_000, "after its wait it goes through, in full");
await refused("doing it twice", () => send([talon.execute(vault, shop, waiting!.id)]), 5);

// A stolen phone: the thief has the owner's key.
await act([owner], [talon.requestSettings(me, vault, 10n ** 15n, DELAY, bad)]);
const during = await state();
check(during.limit === LIMIT && during.recovery === safe.toBase58(), "raising the limit or swapping the recovery key has to wait");
await refused("the owner's key freezing the vault", () => act([owner], [talon.freeze(me, vault, true)]), 1);
await refused("the owner's key naming a new owner", () => act([owner, thief], [talon.recover(me, bad, vault)]), 1);
await act([recovery], [talon.freeze(safe, vault, true)]);
const frozen = await state();
check(frozen.frozen && frozen.waiting === null, "the recovery key freezes the vault and drops what waited");
await refused("the stolen key spending from a frozen vault", () => act([owner], [talon.spend(me, vault, bad, 1n)]), 2);
await act([recovery, next], [talon.recover(safe, next.account.address, vault)]);
const after = await state();
check(after.owner === next.account.address.toBase58() && !after.frozen, "the recovery key moves the vault to a new wallet");
await refused("the stolen key after that", () => act([owner], [talon.spend(me, vault, bad, 1n)]), 1);
await refused("the new owner going round the day's limit", () => act([next], [talon.spend(next.account.address, vault, shop, 600_000n)]), 3);
await act([next], [talon.spend(next.account.address, vault, shop, 500_000n)]);
check((await balance(shop)) === 11_000_000, "and the new wallet spends what is left of it");
check((await balance(vault)) === rent + 20_000_000 - 11_000_000, "every lamport is accounted for");
console.log(`\nThe vault keeps its rules on ${local ? "a local validator" : "Solana devnet"}.`);
process.exit(0);
