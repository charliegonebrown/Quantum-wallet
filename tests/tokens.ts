/**
 * Tokens in a vault, on a real validator, with Falcon keys. The flows go
 * through the same code as the app (lib/vault-ops), the attacks through
 * instructions written by hand. How to run it is in harness.ts. Takes over a
 * minute: it waits out a real waiting period.
 */
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { prepareTransfer } from "../lib/account";
import { GUARD, POCKET_SIZE, VAULT_SIZE, isVaultOf, readPocket, readVault } from "../lib/guard";
import { TOKEN_ACCOUNT_SIZE, TOKEN_PROGRAM, createTokenAccount, tokenAccount } from "../lib/token";
import type { VaultOp } from "../lib/vault-ops";
import { act, balance, bytesAt, check, local, nonceOf, payer, program, refusals, rentOf, run as runAs, send, sleep, talon, until, wallet, type Wallet } from "./harness";

if (!program.equals(GUARD)) throw new Error("lib/guard.ts names another program");
const DELAY = 60;
const [vaultRent, pocketRent, accountRent] = await Promise.all([rentOf(VAULT_SIZE), rentOf(POCKET_SIZE), rentOf(TOKEN_ACCOUNT_SIZE)]);
const fund = (to: PublicKey, lamports: number) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: to, lamports });

const run = (op: VaultOp, ...wallets: Wallet[]) => runAs(op, wallets);

// Tokens of our own. The test key can make more of them.
const u64 = (value: bigint) => { const bytes = new Uint8Array(8); new DataView(bytes.buffer).setBigUint64(0, value, true); return bytes; };
const token = (data: Uint8Array, ...keys: [PublicKey, boolean, boolean][]) =>
  new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from(data) });
async function newMint(decimals: number) {
  const mint = await Keypair.generate();
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, lamports: await rentOf(82), space: 82, programId: TOKEN_PROGRAM }),
    token(Uint8Array.of(20, decimals, ...payer.publicKey.toBytes(), 0), [mint.publicKey, false, true]),
  ], [mint]);
  return mint.publicKey;
}
const mintTo = (mint: PublicKey, owner: PublicKey, amount: bigint) => [
  createTokenAccount(payer.publicKey, owner, mint),
  token(Uint8Array.of(7, ...u64(amount)), [mint, false, true], [tokenAccount(owner, mint), false, true], [payer.publicKey, true, false]),
];
/** A token account of `owner` that isn't its usual one. */
async function spare(mint: PublicKey, owner: PublicKey) {
  const account = await Keypair.generate();
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: account.publicKey, lamports: accountRent, space: TOKEN_ACCOUNT_SIZE, programId: TOKEN_PROGRAM }),
    token(Uint8Array.of(18, ...owner.toBytes()), [account.publicKey, false, true], [mint, false, false]),
  ], [account]);
  return account.publicKey;
}
const amountIn = async (account: PublicKey) => { const bytes = await bytesAt(account); return bytes?.length === TOKEN_ACCOUNT_SIZE ? new DataView(bytes.buffer).getBigUint64(64, true) : 0n; };
const held = (owner: PublicKey, mint: PublicKey) => amountIn(tokenAccount(owner, mint));

const owner = await wallet(), recovery = await wallet(), thief = await wallet(), next = await wallet();
const [me, safe, bad] = [owner.account.address, recovery.account.address, thief.account.address];
const vault = talon.address(me), theirs = talon.address(bad);
const shop = (await Keypair.generate()).publicKey;
const [coin, gem, art] = [await newMint(6), await newMint(6), await newMint(0)];
const pocketOf = async (mint: PublicKey, of = vault) => { const bytes = await bytesAt(talon.pocket(of, mint)); return bytes && readPocket(bytes, readVault((await bytesAt(of))!).epoch); };
const everything = async () => [await balance(vault), ...(await Promise.all([coin, gem, art].map((m) => held(vault, m))))].join();
const refused = refusals(everything);
const open = { maker: me.toBase58(), rent: `${pocketRent}` };
const on = (mint: PublicKey, of = vault) => ({ vault: of.toBase58(), mint: mint.toBase58() });

await send([fund(me, vaultRent + 3 * pocketRent + 4 * accountRent + 500_000), fund(bad, vaultRent + pocketRent + 500_000), fund(next.account.address, accountRent + 500_000)]);
await run({ type: "create", recovery: safe.toBase58(), limit: "1000000", delay: DELAY, rent: `${vaultRent}`, deposit: "0" }, owner);
await run({ type: "create", recovery: safe.toBase58(), limit: "1000000", delay: DELAY, rent: `${vaultRent}`, deposit: "0" }, thief);

// In: a deposit from the owner's wallet, as the app sends any token, and tokens that others send to the vault's address.
await send(mintTo(coin, me, 600n));
const deposit = prepareTransfer({ publicKey: owner.publicKey, nonce: await nonceOf(owner), to: vault.toBase58(), lamports: 600n, validUntil: await until(), feePayer: payer.publicKey.toBase58(), token: { mint: coin.toBase58(), decimals: 6, rent: BigInt(accountRent) }, given: isVaultOf(vault.toBase58(), me.toBase58()) });
await send(deposit.finish([falcon.sign(deposit.messages[0], owner.secretKey)]));
check((await held(vault, coin)) === 600n && (await held(me, coin)) === 0n, "a deposit moves tokens from the wallet to the vault");
await send([...mintTo(coin, vault, 400n), ...mintTo(gem, vault, 500n)]);
await send([...mintTo(art, vault, 1n), ...mintTo(gem, bad, 50n)]);
check((await held(vault, coin)) === 1000n, "and tokens that others send to its address are in it too");

const swap = (ix: TransactionInstruction, at: number, pubkey: PublicKey) => { ix.keys[at].pubkey = pubkey; return ix; };
// Without a pocket nothing leaves, and a pocket can only be opened as what it is.
await refused("sending a token that has no pocket", () => act([owner], [talon.spendToken(me, vault, coin, shop, 1n)]));
await refused("asking for one that has no pocket", () => act([owner], [talon.requestToken(me, vault, coin, shop, 1n)]));
const opening = (change: (ix: TransactionInstruction) => void, mint = coin, maker = me) => { const ix = talon.openPocket(payer.publicKey, vault, mint, maker); change(ix); return () => send([ix]); };
await refused("opening a pocket under another first owner", opening(() => {}, coin, bad));
await refused("opening one for something that isn't a token", opening(() => {}, shop), 10);
await refused("opening one for a token account", opening(() => {}, tokenAccount(vault, coin)), 10);
await refused("opening one at another token's address", opening((ix) => { ix.keys[3].pubkey = talon.pocket(vault, gem); }));
await refused("opening one with a fake system program", opening((ix) => { ix.keys[4].pubkey = shop; }));
await refused("opening one for something that isn't a vault", opening((ix) => { ix.keys[1].pubkey = me; }));

// Asked now, done after the wait: a transfer, a collectible and a daily limit, and what a thief prepares in a vault of his own.
await run({ type: "requestToken", ...on(coin), to: shop.toBase58(), amount: "400", rent: `${accountRent}`, open }, owner);
await run({ type: "requestToken", ...on(art), to: shop.toBase58(), amount: "1", rent: `${accountRent}`, open }, owner);
await run({ type: "limitToken", ...on(gem), limit: "100", open }, owner);
await run({ type: "limitToken", ...on(gem, theirs), limit: "1000000000000", open: { ...open, maker: bad.toBase58() } }, thief);
let first: { owner: Wallet; vault: PublicKey } | undefined;
if (local) {
  // A vault made by the program as it was before tokens (tests/first-vault.ts).
  const old = await wallet(new Uint8Array(48).fill(9));
  first = { owner: old, vault: talon.address(old.account.address) };
  const { maker, epoch, limit, delay } = readVault((await bytesAt(first.vault))!);
  check(maker === null && epoch === 0 && limit === 2_000_000n && delay === DELAY, "a vault from before tokens reads the same");
  await send([fund(old.account.address, pocketRent + 500_000), ...mintTo(coin, first.vault, 7n)]);
  await run({ type: "spend", vault: first.vault.toBase58(), to: shop.toBase58(), amount: "1500000" }, old);
  check((await balance(shop)) === 1_500_000, "and still sends SOL within its limit");
  await run({ type: "requestToken", ...on(coin, first.vault), to: shop.toBase58(), amount: "5", rent: "0", open: { maker: old.account.address.toBase58(), rent: `${pocketRent}` } }, old);
}
const asked = Date.now();
const [a, g] = [(await pocketOf(coin))!, (await pocketOf(gem))!];
check(a.waiting?.kind === "transfer" && a.waiting.amount === 400n && a.waiting.to === shop.toBase58() && a.limit === 0n, "a token's transfer waits, for the wallet and amount its owner signed");
check(g.waiting?.kind === "limit" && g.waiting.limit === 100n && g.limit === 0n, "a daily limit for another token waits beside it");
await send([talon.openPocket(payer.publicKey, vault, coin, me)]);
check((await pocketOf(coin))?.waiting?.id === a.waiting!.id, "opening a pocket again changes nothing");

await refused("sending at once from a pocket without a limit", () => act([owner], [talon.spendToken(me, vault, coin, shop, 1n)]), 3);
await refused("doing it before its time", () => send([talon.executeToken(vault, coin, a.waiting!.id, shop)]), 6);
await refused("the new limit before its time", () => send([talon.executeToken(vault, gem, g.waiting!.id)]), 6);
await refused("a second request for the same token", () => act([owner], [talon.requestToken(me, vault, coin, bad, 1n)]), 4);
await refused("a limit for it while that waits", () => act([owner], [talon.limitToken(me, vault, coin, 5n)]), 4);
await refused("asking under another token's name", () => act([owner], [swap(talon.requestToken(me, vault, gem, bad, 1n), 3, coin)]), 10);
for (const [who, w] of [["another wallet", thief], ["the recovery key", recovery]] as const) {
  const key = w.account.address;
  await refused(`${who} asking to send`, () => act([w], [talon.requestToken(key, vault, art, bad, 1n)]), 1);
  await refused(`${who} changing the limit`, () => act([w], [talon.limitToken(key, vault, gem, 0n)]), 1);
}
await refused("another wallet cancelling", () => act([thief], [talon.cancelToken(bad, vault, coin, a.waiting!.id)]), 1);
const unsigned = talon.requestToken(me, vault, gem, bad, 1n);
unsigned.keys[0].isSigner = false;
await refused("asking without the owner's signature", () => send([unsigned]));

await sleep(Math.max(0, asked + (DELAY + 25) * 1000 - Date.now()));
await send([createTokenAccount(payer.publicKey, bad, coin)]);
const aside = await spare(coin, shop);
await refused("sending it to someone else", () => send([talon.executeToken(vault, coin, a.waiting!.id, bad)]), 7);
await refused("sending it to an account its receiver doesn't look at", () => send([swap(talon.executeToken(vault, coin, a.waiting!.id, shop), 4, aside)]), 7);
await refused("sending another token in its place", () => send([swap(swap(talon.executeToken(vault, coin, a.waiting!.id, shop), 2, gem), 3, tokenAccount(vault, gem))]), 10);
await refused("naming another request", () => send([talon.executeToken(vault, coin, a.waiting!.id + 1n, shop)]), 5);
await send([talon.executeToken(vault, coin, a.waiting!.id, shop), talon.tidyToken(vault, coin, me)]);
check((await held(shop, coin)) === 400n && (await held(vault, coin)) === 600n, "after its wait it goes to the receiver's usual account, in full");
check((await pocketOf(coin)) !== null, "and what is left of the token stays as it was");
await refused("doing it twice", () => send([talon.executeToken(vault, coin, a.waiting!.id, shop)]), 5);

const before = await balance(me);
await send([talon.executeToken(vault, art, 1n, shop), talon.tidyToken(vault, art, me)]);
check((await held(shop, art)) === 1n && (await bytesAt(tokenAccount(vault, art))) === null && (await bytesAt(talon.pocket(vault, art))) === null, "a collectible goes out whole, and leaves nothing behind");
check((await balance(me)) === before + accountRent + pocketRent, "what Solana kept for it is back in the owner's wallet");

// A daily limit for one token.
await send([talon.executeToken(vault, gem, g.waiting!.id)]);
check((await pocketOf(gem))!.limit === 100n, "the limit is on once it has waited");
await run({ type: "spendToken", ...on(gem), to: shop.toBase58(), amount: "60", rent: `${accountRent}` }, owner);
check((await held(shop, gem)) === 60n && (await held(vault, gem)) === 440n, "within it, the owner sends at once");
await refused("sending past it", () => act([owner], [talon.spendToken(me, vault, gem, shop, 41n)]), 3);
await refused("two in one transaction that pass it together", () => act([owner], [talon.spendToken(me, vault, gem, shop, 30n), talon.spendToken(me, vault, gem, shop, 30n)]), 3);
await refused("another token under this one's limit", () => act([owner], [swap(talon.spendToken(me, vault, coin, shop, 1n), 2, talon.pocket(vault, gem))]), 10);
await refused("that, with the mint of this one", () => act([owner], [swap(swap(talon.spendToken(me, vault, coin, shop, 1n), 2, talon.pocket(vault, gem)), 3, gem)]));

// A thief with a vault, a pocket and a huge limit of his own.
await send([talon.executeToken(theirs, gem, 1n)]);
check((await pocketOf(gem, theirs))!.limit === 10n ** 12n, "a thief sets a huge limit in a vault of his own");
const reach = (change: (ix: TransactionInstruction) => void) => { const ix = talon.spendToken(bad, theirs, gem, bad, 40n); change(ix); return () => act([thief], [ix]); };
await refused("his vault sending from this one's account", reach((ix) => { ix.keys[4].pubkey = tokenAccount(vault, gem); }));
await refused("his pocket used on this vault", reach((ix) => { ix.keys[1].pubkey = vault; ix.keys[4].pubkey = tokenAccount(vault, gem); }), 10);
await refused("him signing for this vault", () => act([thief], [talon.spendToken(bad, vault, gem, bad, 1n)]), 1);
await refused("the recovery key sending", () => act([recovery], [talon.spendToken(safe, vault, gem, safe, 1n)]), 1);

// Accounts that are not what they claim to be.
const posing = await Keypair.generate();
await send([SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: posing.publicKey, lamports: pocketRent, space: POCKET_SIZE, programId: program })], [posing]);
const attempt = (change: (ix: TransactionInstruction) => void) => { const ix = talon.spendToken(me, vault, gem, shop, 1n); change(ix); return () => act([owner], [ix]); };
await refused("a blank account the program owns, posing as a pocket", attempt((ix) => { ix.keys[2].pubkey = posing.publicKey; }), 10);
await refused("the vault posing as its pocket", attempt((ix) => { ix.keys[2].pubkey = vault; }), 10);
await refused("a pocket posing as the vault", attempt((ix) => { ix.keys[1].pubkey = talon.pocket(vault, gem); }), 0);
await refused("a pocket passed as read-only", attempt((ix) => { ix.keys[2].isWritable = false; }));
await refused("a wallet in place of the vault's token account", attempt((ix) => { ix.keys[4].pubkey = shop; }));
await refused("a fake Token program", attempt((ix) => { ix.keys[6].pubkey = shop; }));

// Tidying gives rent back to the owner alone, and takes nothing that is there.
await refused("the rent going to someone else", () => send([talon.tidyToken(vault, gem, bad)]), 7);
await refused("tidying some other account", () => send([swap(talon.tidyToken(vault, gem, me), 2, aside)]), 10);
await send([talon.tidyToken(vault, gem, me)]);
check((await held(vault, gem)) === 440n && (await pocketOf(gem))!.limit === 100n, "tidying a token that is still there does nothing");
// SOL for the vault that somebody sends to its account for wrapped SOL, as plain SOL. The Token program doesn't count that by itself.
const SOL = new PublicKey("So11111111111111111111111111111111111111112");
await send([createTokenAccount(payer.publicKey, vault, SOL), talon.openPocket(payer.publicKey, vault, SOL, me), fund(tokenAccount(vault, SOL), 3_000_000)]);
const mine = await balance(me);
check((await held(vault, SOL)) === 0n, "SOL arrives in the vault's account for wrapped SOL, and isn't counted yet");
await send([talon.tidyToken(vault, SOL, me)]);
check((await balance(me)) === mine && (await held(vault, SOL)) === 3_000_000n, "tidying counts it, and gives it to nobody");
await refused("sending it at once", () => act([owner], [talon.spendToken(me, vault, SOL, shop, 1n)]), 3);
await run({ type: "limitToken", ...on(gem), limit: "0", open: null }, owner);
check((await pocketOf(gem))!.limit === 0n, "a lower limit is on at once");

// A stolen phone: the thief has the owner's key.
await act([owner], [talon.requestToken(me, vault, coin, bad, 600n)]);
await act([owner], [talon.limitToken(me, vault, gem, 10n ** 15n)]);
check((await pocketOf(coin))!.waiting !== null && (await pocketOf(gem))!.waiting !== null, "a thief can only ask, and both tokens wait");
await act([recovery], [talon.freeze(safe, vault, true)]);
check((await pocketOf(coin))!.waiting === null && (await pocketOf(gem))!.waiting === null, "freezing the vault stops what waits in every pocket");
const stale = (await bytesAt(talon.pocket(vault, coin)))!, id = new DataView(stale.buffer).getBigUint64(184, true);
await refused("a frozen vault sending a token", () => send([talon.executeToken(vault, coin, id, bad)]), 2);
await refused("asking a frozen vault", () => act([owner], [talon.requestToken(me, vault, coin, bad, 1n)]), 2);
await refused("tidying a frozen vault", () => send([talon.tidyToken(vault, gem, me)]), 2);
await act([recovery, next], [talon.recover(safe, next.account.address, vault)]);
await refused("what the thief asked for, after the vault moved", () => send([talon.executeToken(vault, coin, id, bad)]), 5);
await refused("the stolen key asking again", () => act([owner], [talon.requestToken(me, vault, coin, bad, 1n)]), 1);
await run({ type: "requestToken", vault: vault.toBase58(), mint: coin.toBase58(), to: next.account.address.toBase58(), amount: "600", rent: `${accountRent}`, open: null }, next);
check((await pocketOf(coin))!.waiting?.kind === "transfer", "the new owner asks for the tokens under the same rules");
await run({ type: "cancelToken", vault: vault.toBase58(), mint: coin.toBase58(), id: `${(await pocketOf(coin))!.waiting!.id}` }, recovery);
check((await pocketOf(coin))!.waiting === null, "and the recovery key can stop it");
if (first) {
  await send([talon.executeToken(first.vault, coin, 1n, shop)]);
  check((await held(shop, coin)) === 405n && (await held(first.vault, coin)) === 2n, "the vault from before tokens sends them by the same rules");
}
check((await held(vault, coin)) === 600n && (await held(vault, gem)) === 440n && (await held(bad, coin)) === 0n && (await held(bad, gem)) === 50n, "every token is accounted for, and the thief has none");
console.log(`\nTokens keep the vault's rules on ${local ? "a local validator" : "Solana devnet"}.`);
process.exit(0);
