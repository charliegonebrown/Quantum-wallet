/**
 * The vault program on a real validator, with Falcon keys as owner and recovery
 * key. How to run it is in harness.ts. Takes over a minute: it waits out a real
 * waiting period. Tokens are in tokens.ts.
 */
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createWithdrawInstruction } from "../lib/vector/index";
import { VAULT_SIZE, readVault } from "../lib/guard";
import { act, balance, bytesAt, check, local, payer, program, refusals, rentOf, send, sleep, talon, wallet } from "./harness";

const refused = refusals(() => balance(vault));
const owner = await wallet(), recovery = await wallet(), thief = await wallet(), next = await wallet();
const [me, safe, bad] = [owner.account.address, recovery.account.address, thief.account.address];
const vault = talon.address(me);
const shop = (await Keypair.generate()).publicKey;
const DELAY = 60, LIMIT = 2_000_000n;
const state = async () => readVault((await bytesAt(vault))!);

// Create it: its rent goes through the owner's system address, so the owner pays.
const rent = await rentOf(VAULT_SIZE);
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: me, lamports: 30_000_000 })]);
const create = (recoveryKey: PublicKey) => [
  createWithdrawInstruction(me, owner.account.systemAddress, BigInt(rent)),
  talon.create(owner.account.systemAddress, me, recoveryKey, LIMIT, DELAY),
];
await refused("a vault whose recovery key is the owner's own", () => act([owner], create(me)), 8);
await act([owner], create(safe));
const made = await state();
check(made.owner === me.toBase58() && made.recovery === safe.toBase58() && made.limit === LIMIT && made.delay === DELAY, "the vault holds the rules its owner signed");
check(made.maker === me.toBase58(), "and who its first owner is");
await send([SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: vault, lamports: 20_000_000 })]);
await refused("creating it again to reset its rules", () => act([owner], create(bad)));

// Accounts that are not what they claim to be.
const blank = await Keypair.generate();
await send([SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: blank.publicKey, lamports: rent + 5_000_000, space: VAULT_SIZE, programId: program })], [blank]);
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
check(after.owner === next.account.address.toBase58() && after.maker === me.toBase58() && !after.frozen, "the recovery key moves the vault to a new wallet");
await refused("the stolen key after that", () => act([owner], [talon.spend(me, vault, bad, 1n)]), 1);
await refused("the new owner going round the day's limit", () => act([next], [talon.spend(next.account.address, vault, shop, 600_000n)]), 3);
await act([next], [talon.spend(next.account.address, vault, shop, 500_000n)]);
check((await balance(shop)) === 11_000_000, "and the new wallet spends what is left of it");
check((await balance(vault)) === rent + 20_000_000 - 11_000_000, "every lamport is accounted for");
console.log(`\nThe vault keeps its rules on ${local ? "a local validator" : "Solana devnet"}.`);
process.exit(0);
