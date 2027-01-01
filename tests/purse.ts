/**
 * What the relayer may lose in an hour (lib/budget.ts), against a pretend node
 * of Solana's with a history made up for each case: no validator could fail as
 * many transactions as somebody with bad intentions. That servers agree, and
 * that Solana has the last word, is in tests/budget.ts.
 *
 *   NEXT_PUBLIC_RPC_URL=http://localhost:8990 bun tests/purse.ts
 */
import { createServer } from "node:http";
import { PublicKey } from "@solana/web3.js";
import { NETWORK_FEE } from "../lib/account";
import { FREE_PER_HOUR, LOST_IN_ALL, RESERVE, Spent, free, mayGo } from "../lib/budget";

let checks = 0, asked = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };
/** Newest first: how long ago, whether it failed, and what the key held after it. */
type Past = { ago: number; failed: boolean; held: bigint }[];
const keys = new Map<string, { now: bigint; past: Past }>();
createServer(async (request, response) => {
  let body = ""; for await (const part of request) body += part;
  const { method, params } = JSON.parse(body), { now, past } = keys.get(method === "getTransaction" ? params[0].split("/")[0] : params[0])!;
  asked++;
  const from = params[1]?.before ? +params[1].before.split("/")[1] + 1 : 0;
  const result = method === "getBalance" ? { value: Number(now) }
    : method === "getSignaturesForAddress" ? past.slice(from, from + params[1].limit).map((p, i) => ({ signature: `${params[0]}/${from + i}`, blockTime: Math.floor(Date.now() / 1000 - p.ago), err: p.failed ? { InstructionError: [0, "Custom"] } : null }))
    : { transaction: { message: { accountKeys: [params[0].split("/")[0]] } }, meta: { postBalances: [Number(past[+params[0].split("/")[1]].held)] } };
  response.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
}).listen(new URL(process.env.NEXT_PUBLIC_RPC_URL!).port);

const SOL = 1_000_000_000n;
let n = 0;
/** A key with a history: groups of transactions, newest first, each so many over so many seconds, that failed or took something else from it. */
function key(start: bigint, ...groups: { many: number; seconds: number; failed?: boolean; takes?: bigint }[]) {
  const address = new PublicKey(new Uint8Array(32).fill(++n).fill(1, 0, 1)), past: Past = [];
  let ago = 1, held = start - groups.reduce((sum, g) => sum + BigInt(g.many) * (g.takes ?? (g.failed ? NETWORK_FEE : 0n)), 0n);
  const now = held;
  for (const { many, seconds, failed = false, takes = failed ? NETWORK_FEE : 0n } of groups) for (let i = 0; i < many; i++) { past.push({ ago, failed, held }); held += takes; ago += seconds / many; }
  past.push({ ago: Math.max(ago, 4000), failed: false, held: start });
  keys.set(address.toBase58(), { now, past });
  return address;
}
const gives = (k: PublicKey) => free(k, []).then((ixs) => ixs.length === 1, (e) => { if (e instanceof Spent) return false; throw e; });
const fails = (many: number, seconds = 3000) => ({ many, seconds, failed: true }), fee = NETWORK_FEE;

check((await mayGo(key(5n * SOL))) === "everything" && (await gives(key(5n * SOL))), "a quiet day");
check(asked <= 6, `one short question is enough for that  (${asked})`);
const busy = key(5n * SOL, { many: 3000, seconds: 3000 });
check((await mayGo(busy)) === "everything" && (await gives(busy)), "a busy one, on which everyone repays");
check((await mayGo(key(5n * SOL, fails(1999)))) === "everything" && (await mayGo(key(5n * SOL, fails(2001)))) === "payments", "two thousand failures stop what sites write, and nothing else");
const all = key(5n * SOL, fails(8001));
check((await mayGo(all)) === "nothing" && (await mayGo(key(5n * SOL, fails(28_800, 3500)))) === "nothing", "eight thousand stop the rest, and so do ever so many");
check((await mayGo(key(5n * SOL, { many: 2000, seconds: 300 }, fails(2001)))) === "payments", "also behind two thousand that were fine");
check((await mayGo(key(5n * SOL, { ...fails(9000), takes: 0n }))) === "everything", "failures of others, who paid for them, don't count");
check((await mayGo(key(5n * SOL, { many: 10, seconds: 3650 }, fails(9000, 300)))) === "everything", "nor do those of an hour ago");
check((await mayGo(key(5n * SOL, { many: 1, seconds: 10, takes: 4n * SOL }))) === "everything", "nor does SOL that the key's owner takes out");

// SOL that the owner sends to the key in the middle of it hides nothing.
const topUp = { many: 1, seconds: 60, takes: -5n * SOL };
check((await mayGo(key(SOL, fails(9000, 2700), topUp))) === "nothing" && (await mayGo(key(SOL, fails(2500, 2700), topUp))) === "payments", "failures count after it");
check(!(await gives(key(SOL, { many: 400, seconds: 2700, takes: fee }, topUp))) && (await gives(key(SOL, { many: 200, seconds: 2700, takes: fee }, topUp))), "and so do free steps");

// Free steps have a share of their own, and failures don't use it up.
check(await gives(all), "after eight thousand failures a wallet can still be turned on");
check((await gives(key(5n * SOL, { many: 299, seconds: 3000, takes: fee }))) && !(await gives(key(5n * SOL, { many: 300, seconds: 3000, takes: fee }))), "three hundred free steps, and not one more");
check(!(await gives(key(5n * SOL, { many: 300, seconds: 3000, takes: fee }, fails(500, 500)))), "whatever else failed");
check(!(await gives(key(5n * SOL, { many: 8300, seconds: 1500, takes: fee }, { ...fails(9000, 1500), takes: 0n }))), "others can make it look as if more had failed, but not without end");
const floor = async (k: PublicKey) => new DataView(Uint8Array.from((await free(k, []))[0].data).buffer).getBigUint64(4, true);
check((await floor(key(5n * SOL))) === 5n * SOL - FREE_PER_HOUR && (await floor(key(RESERVE + 10n * fee))) === RESERVE, "and Solana is told what must be left");

// What is left for emergencies goes to nothing else.
check((await gives(key(RESERVE + fee))) && !(await gives(key(RESERVE + fee - 1n))), "no free step takes from it");
check((await mayGo(key(RESERVE + 1n))) === "everything" && (await mayGo(key(RESERVE))) === "nothing", "and no payment either, which might fail");

// Many at once ask once.
const crowd = key(5n * SOL, { many: 50, seconds: 3000 }), before = asked;
await Promise.all(Array.from({ length: 200 }, () => mayGo(crowd)));
check(asked - before <= 16, `two hundred payments at once, and one look  (${asked - before} questions)`);
const again = asked;
await free(crowd, []);
check(asked - again <= 3, `and what was asked once isn't asked again  (${asked - again})`);
check(LOST_IN_ALL + FREE_PER_HOUR < SOL / 20n, "all of it in an hour is less than a twentieth of a SOL");
console.log(`ok    what the relayer can lose has an end, and free steps a share of their own  (${checks} checks)`);
process.exit(0);
