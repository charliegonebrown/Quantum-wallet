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
import { FREE_PER_HOUR, LOST_IN_ALL, LOST_TO_SITES, RESERVE, Spent, free, heed } from "../lib/budget";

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
const stops = (k: PublicKey, most: bigint) => heed(k, most).then(() => false, (e) => { if (e instanceof Spent) return true; throw e; });
const gives = (k: PublicKey) => free(k, []).then((ixs) => ixs.length === 1, (e) => { if (e instanceof Spent) return false; throw e; });

check(!(await stops(key(5n * SOL), LOST_TO_SITES)) && (await gives(key(5n * SOL))), "a quiet day");
check(asked <= 6, `one short question is enough for that  (${asked})`);
const busy = key(5n * SOL, { many: 3000, seconds: 3000 });
check(!(await stops(busy, LOST_TO_SITES)) && (await gives(busy)), "a busy one, on which everyone repays");
const few = key(5n * SOL, { many: 1999, seconds: 3000, failed: true }), sites = key(5n * SOL, { many: 2001, seconds: 3000, failed: true }), all = key(5n * SOL, { many: 8001, seconds: 3000, failed: true });
check(!(await stops(few, LOST_TO_SITES)) && (await stops(sites, LOST_TO_SITES)) && !(await stops(sites, LOST_IN_ALL)), "two thousand failures stop what sites write, and nothing else");
check((await stops(all, LOST_IN_ALL)) && (await stops(key(5n * SOL, { many: 28_800, seconds: 3500, failed: true }), LOST_IN_ALL)), "eight thousand stop the rest, and so do ever so many");
check(await stops(key(5n * SOL, { many: 2000, seconds: 300 }, { many: 2001, seconds: 3000, failed: true }), LOST_TO_SITES), "also behind two thousand that were fine");
check(!(await stops(key(5n * SOL, { many: 9000, seconds: 3000, failed: true, takes: 0n }), LOST_TO_SITES)), "failures of others, who paid for them, don't count");
check(!(await stops(key(5n * SOL, { many: 10, seconds: 3650 }, { many: 9000, seconds: 300, failed: true }), LOST_TO_SITES)), "nor do those of an hour ago");
check(!(await stops(key(5n * SOL, { many: 1, seconds: 10, takes: 4n * SOL }), LOST_TO_SITES)), "nor does SOL that the key's owner takes out");

// Free steps have a share of their own, and failures don't use it up.
check(await gives(all), "after eight thousand failures a wallet can still be turned on");
check((await gives(key(5n * SOL, { many: 299, seconds: 3000, takes: NETWORK_FEE }))) && !(await gives(key(5n * SOL, { many: 300, seconds: 3000, takes: NETWORK_FEE }))), "three hundred free steps, and not one more");
check(!(await gives(key(5n * SOL, { many: 300, seconds: 3000, takes: NETWORK_FEE }, { many: 500, seconds: 500, failed: true }))), "whatever else failed");
check((await gives(key(RESERVE + NETWORK_FEE))) && !(await gives(key(RESERVE + NETWORK_FEE - 1n))), "never from the reserve");
const floor = async (k: PublicKey) => new DataView(Uint8Array.from((await free(k, []))[0].data).buffer).getBigUint64(4, true);
check((await floor(key(5n * SOL))) === 5n * SOL - FREE_PER_HOUR && (await floor(key(RESERVE + 10n * NETWORK_FEE))) === RESERVE, "and Solana is told what must be left");

// Many at once ask once.
const crowd = key(5n * SOL, { many: 50, seconds: 3000 }), before = asked;
await Promise.all(Array.from({ length: 200 }, () => heed(crowd, LOST_TO_SITES)));
check(asked - before <= 3, `two hundred payments at once, and one look  (${asked - before} questions)`);
console.log(`ok    what the relayer can lose has an end, and free steps a share of their own  (${checks} checks)`);
process.exit(0);
