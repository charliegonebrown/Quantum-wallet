/**
 * The vault program, given accounts that it didn't ask for. Every instruction
 * is tried with every account in every place, then with several changed at
 * once, in transactions of up to four instructions, by someone who has no key
 * of the vault, its owner's key, or its recovery key. Solana simulates each on
 * a real validator, and what is left is compared with what must be left.
 *
 * The signers are ordinary keys here: to the program, a Falcon account that
 * signs through Vector is no different. How to run it is in harness.ts. Local only.
 */
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { POCKET_SIZE, VAULT_SIZE, readPocket, readVault } from "../lib/guard";
import { TOKEN_PROGRAM, createTokenAccount, tokenAccount } from "../lib/token";
import { bytesAt, check, connection, local, payer, program, rentOf, send, sleep, talon } from "./harness";

if (!local) throw new Error("This needs a validator of its own.");
const key = () => Keypair.generate();
const [owner, recovery, thief, thiefSafe, shop, blank, mints] = [await key(), await key(), await key(), await key(), await key(), await key(), [await key(), await key()]];
const [me, safe, bad, badSafe, to] = [owner, recovery, thief, thiefSafe, shop].map((k) => k.publicKey);
const [coin, gem] = mints.map((m) => m.publicKey), vault = talon.address(me), theirs = talon.address(bad);
const LIMIT = 1_000_000n, TOKENS = 100n, MUCH = 10n ** 15n;

// The victim's vault: SOL, two tokens, a daily limit for one, and something that waits in each place. The thief's has the same, and no limits worth the name.
const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
const token = (data: Uint8Array, ...keys: [PublicKey, boolean, boolean][]) => new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: keys.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable })), data: Buffer.from(data) });
const fund = (who: PublicKey, lamports: number) => SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: who, lamports });
await send([me, safe, bad, badSafe, to].map((a) => fund(a, 50_000_000)));
for (const m of mints) await send([SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: m.publicKey, lamports: await rentOf(82), space: 82, programId: TOKEN_PROGRAM }), token(Uint8Array.of(20, 6, ...payer.publicKey.toBytes(), 0), [m.publicKey, false, true])], [m]);
const give = (mint: PublicKey, who: PublicKey, amount: bigint) => [createTokenAccount(payer.publicKey, who, mint), token(Uint8Array.of(7, ...u64(amount)), [mint, false, true], [tokenAccount(who, mint), false, true], [payer.publicKey, true, false])];
await send([talon.create(payer.publicKey, me, safe, LIMIT, 60), talon.create(payer.publicKey, bad, badSafe, MUCH, 60)], [owner, thief]);
await send([fund(vault, 90_000_000), fund(theirs, 90_000_000), ...give(coin, vault, 1_000n), ...give(gem, vault, 500n)]);
await send([...give(coin, theirs, 1_000n), ...give(gem, theirs, 500n), ...give(coin, bad, 5n), ...give(gem, bad, 5n)]);
await send([...give(coin, to, 1n), ...give(gem, to, 1n), SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: blank.publicKey, lamports: await rentOf(VAULT_SIZE), space: VAULT_SIZE, programId: program })], [blank]);
await send([vault, theirs].flatMap((v, i) => [coin, gem].map((m) => talon.openPocket(payer.publicKey, v, m, [me, bad][i]))));
// From then on, things wait for an hour: longer than this takes, so nothing that waits is ever due.
await send([talon.limitToken(me, vault, coin, TOKENS), talon.limitToken(bad, theirs, coin, MUCH), talon.limitToken(bad, theirs, gem, MUCH), talon.requestSettings(me, vault, LIMIT, 3_600, safe), talon.requestSettings(bad, theirs, MUCH, 3_600, badSafe)], [owner, thief]);
await sleep(75_000);
const waits = async (v: PublicKey, m: PublicKey) => readPocket((await bytesAt(talon.pocket(v, m)))!, readVault((await bytesAt(v))!).epoch).waiting!.id;
await send([talon.executeToken(vault, coin, await waits(vault, coin)), talon.executeToken(theirs, coin, await waits(theirs, coin)), talon.executeToken(theirs, gem, await waits(theirs, gem))]);
await send([vault, theirs].map((v) => talon.execute(v, to, 1n)));
await send([talon.requestTransfer(me, vault, to, 9_000_000n), talon.requestToken(me, vault, gem, to, 400n), talon.requestTransfer(bad, theirs, bad, 9_000_000n), talon.requestToken(bad, theirs, gem, bad, 400n)], [owner, thief]);

// What is the victim's, and how it stood.
const watched = [vault, tokenAccount(vault, coin), tokenAccount(vault, gem), talon.pocket(vault, coin), talon.pocket(vault, gem)];
type State = { lamports: bigint; data: Uint8Array; owner: string } | null;
const before: State[] = (await connection.getMultipleAccountsInfo(watched)).map((a) => a && { lamports: BigInt(a.lamports), data: Uint8Array.from(a.data), owner: a.owner.toBase58() });
const holds = (s: State) => (s?.owner === TOKEN_PROGRAM.toBase58() && s.data.length === 165 && new PublicKey(s.data.slice(32, 64)).equals(vault) ? new DataView(s.data.buffer, s.data.byteOffset).getBigUint64(64, true) : 0n);
const was = { vault: readVault(before[0]!.data), coin: readPocket(before[3]!.data, 0), gem: readPocket(before[4]!.data, 0), sol: before[0]!.lamports, coins: holds(before[1]), gems: holds(before[2]) };
check(was.coins === 1_000n && was.gems === 500n && was.vault.delay === 3_600 && was.coin.limit === TOKENS && was.gem.limit === 0n && was.vault.waiting?.kind === "transfer" && was.gem.waiting?.kind === "transfer", "a vault with something to lose");

/** Solana's answer to these instructions, as if `signers` had signed: what is left of the victim's. Null if it refuses them. */
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
async function attempt(ixs: TransactionInstruction[], signers: Set<string>): Promise<State[] | null> {
  const sane = ixs.map((ix) => new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: ix.keys.map((k) => ({ ...k, isSigner: k.isSigner && signers.has(k.pubkey.toBase58()) })) }));
  // The last one does nothing. It is there so that Solana answers for all of the victim's accounts.
  const all = [...sane, token(Uint8Array.of(21), [coin, false, false], ...watched.map((a): [PublicKey, boolean, boolean] => [a, false, false]))];
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: all }).compileToV0Message());
  for (let tries = 0; ; tries++) {
    try {
      const { value } = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: watched.map(String) } });
      return value.err ? null : value.accounts!.map((a) => a && { lamports: BigInt(a.lamports), owner: a.owner, data: Uint8Array.from(Buffer.from(a.data[0], "base64")) });
    } catch (e) { if (tries === 4) throw e; await sleep(200 * (tries + 1)); }
  }
}
const { blockhash } = await connection.getLatestBlockhash();
const same = (a: State, b: State) => !!a && !!b && a.owner === b.owner && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

/** What must hold, whoever signs. Null if it does, or what is wrong. */
function wrong(after: State[], who: "nobody" | "owner" | "recovery"): string | null {
  const [v, , , pc, pg] = after, sol = v?.lamports ?? 0n, coins = holds(after[1]), gems = holds(after[2]);
  if (v?.owner !== program.toBase58()) return "the vault is gone";
  if (who === "nobody") {
    if (sol < was.sol || coins < was.coins || gems < was.gems) return "something left the vault";
    return same(v, before[0]) && same(pc, before[3]) && same(pg, before[4]) ? null : "the vault's rules or requests changed";
  }
  if (!pc || !pg) return "a pocket is gone, with its token still there";
  const now = readVault(v.data), c = readPocket(pc.data, now.epoch), g = readPocket(pg.data, now.epoch);
  if (was.sol - sol > LIMIT || was.coins - coins > TOKENS || was.gems > gems) return "more left it than a day's limit";
  if (now.delay !== was.vault.delay || now.recovery !== was.vault.recovery || now.limit > LIMIT || c.limit > TOKENS || g.limit > 0n || now.maker !== was.vault.maker) return "a rule got looser without waiting";
  if (who === "owner") return now.owner === was.vault.owner && !now.frozen && now.epoch === was.vault.epoch ? null : "the owner's key did what only the recovery key may";
  return sol >= was.sol && coins >= was.coins && gems >= was.gems ? null : "the recovery key spent";
}

// Every instruction, on the thief's vault and on the victim's, with accounts from both and from nowhere.
const pool = [...new Set([me, safe, bad, badSafe, to, payer.publicKey, vault, theirs, blank.publicKey, coin, gem, program, TOKEN_PROGRAM, SystemProgram.programId, CLOCK, ...[vault, theirs].flatMap((v) => [coin, gem].map((m) => talon.pocket(v, m))), ...[vault, theirs, bad, to].flatMap((w) => [coin, gem].map((m) => tokenAccount(w, m)))].map(String))].map((a) => new PublicKey(a));
const ids = { [vault.toBase58()]: [was.vault.waiting!.id, was.gem.waiting!.id], [theirs.toBase58()]: [2n, 2n] };
const templates = [[vault, me, safe], [theirs, bad, badSafe]].flatMap(([v, o, r]) => [coin, gem].flatMap((m) => [
  talon.create(bad, o, r, MUCH, 60), talon.spend(o, v, bad, LIMIT), talon.spend(o, v, bad, 1n), talon.requestTransfer(o, v, bad, 5n), talon.requestSettings(o, v, MUCH, 60, bad), talon.requestSettings(o, v, 1n, 60, r),
  talon.execute(v, bad, ids[v.toBase58()][0]), talon.execute(v, to, ids[v.toBase58()][0]), talon.cancel(o, v, ids[v.toBase58()][0]), talon.cancel(r, v, ids[v.toBase58()][0]), talon.freeze(r, v, true), talon.freeze(r, v, false), talon.recover(r, bad, v),
  talon.openPocket(bad, v, m, o), talon.spendToken(o, v, m, bad, TOKENS), talon.spendToken(o, v, m, bad, 1n), talon.requestToken(o, v, m, bad, 5n), talon.limitToken(o, v, m, MUCH), talon.limitToken(o, v, m, 0n),
  talon.executeToken(v, m, ids[v.toBase58()][1], bad), talon.executeToken(v, m, ids[v.toBase58()][1], to), talon.executeToken(v, m, ids[v.toBase58()][1]), talon.cancelToken(o, v, m, ids[v.toBase58()][1]), talon.cancelToken(r, v, m, ids[v.toBase58()][1]), talon.tidyToken(v, m, o), talon.tidyToken(v, m, bad),
]));
const swap = (ix: TransactionInstruction, changes: [number, PublicKey][]) => new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: ix.keys.map((k, i) => ({ ...k, pubkey: changes.find(([at]) => at === i)?.[1] ?? k.pubkey })) });
let seed = 0x1f2e3d4c;
const random = (below: number) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % below; };
const pick = <T,>(list: T[]) => list[random(list.length)];
const theThief = [bad, badSafe, payer.publicKey].map(String), ROLES = { nobody: new Set(theThief), owner: new Set([...theThief, String(me)]), recovery: new Set([...theThief, String(safe)]) };
const names = new Map(Object.entries({ me, safe, bad, badSafe, shop: to, vault, theirs, coin, gem, blank: blank.publicKey, program }).map(([n, a]) => [String(a), n]));
const told = (ixs: TransactionInstruction[]) => ixs.map((ix) => `${ix.data[0]}(${ix.keys.map((k) => names.get(String(k.pubkey)) ?? String(k.pubkey).slice(0, 5)).join(" ")}) ${Buffer.from(ix.data).toString("hex").slice(0, 40)}`).join(" + ");

async function all(jobs: (readonly [TransactionInstruction[], keyof typeof ROLES])[], what: string) {
  let accepted = 0, next = 0;
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (next < jobs.length) {
      const [ixs, who] = jobs[next++], after = await attempt(ixs, ROLES[who]);
      if (!after) continue;
      accepted++;
      const why = wrong(after, who);
      if (why) throw new Error(`FAILED: ${why}, by ${who === "nobody" ? "someone without a key of it" : `its ${who}'s key`}: ${told(ixs)}`);
    }
  }));
  check(accepted > 0, `${what}: ${jobs.length} tried, ${accepted} of them allowed, and nothing was wrong with any`);
}
const roles = Object.keys(ROLES) as (keyof typeof ROLES)[];
const one = templates.flatMap((t) => t.keys.flatMap((_, at) => pool.map((a) => swap(t, [[at, a]]))));
await all([...templates, ...one].flatMap((ix) => [[[ix], "nobody"], [[ix], "owner"], [[ix], "recovery"]] as const), "every account in every place");
const mutate = () => { const t = pick(templates), count = random(4); return swap(t, Array.from({ length: count }, () => [random(t.keys.length), pick(pool)])); };
await all(Array.from({ length: 9_000 }, (_, i) => [[mutate(), ...(random(2) ? [] : [mutate()])], roles[i % 3]] as const), "several changed at once");
// The thief's own accounts, used as they should be, in one transaction with the victim's.
await all(Array.from({ length: 6_000 }, (_, i) => [Array.from({ length: 2 + random(3) }, () => (random(4) ? pick(templates) : mutate())), roles[i % 3]] as const), "up to four instructions together");
const after = await connection.getMultipleAccountsInfo(watched);
check(after.every((a, i) => a && Buffer.compare(Buffer.from(a.data), Buffer.from(before[i]!.data)) === 0), "and none of it was real");
console.log("\nThe vault program takes no account for another.");
process.exit(0);
