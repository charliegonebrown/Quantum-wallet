/**
 * Is Solana working, and do independent data providers agree about a wallet?
 * The app reads from one provider; this asks several, so that one that is
 * down, behind or lying is noticed. Says nothing unless something is wrong.
 */
import { isAddress } from "@/lib/account";
import { RPC_URL } from "@/lib/rpc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

/**
 * Solana's own devnet node, and any others in CHECK_RPC_URLS (comma-separated,
 * such as a free Helius or Alchemy devnet URL). Free keyless providers refuse
 * this much traffic, so without that setting there is nothing to compare, and
 * only the stopped-chain check runs.
 */
const PROVIDERS = [RPC_URL, ...(process.env.CHECK_RPC_URLS ?? "").split(",").map((u) => u.trim()).filter((u) => u.startsWith("https://"))];
/** Without a new final block for this long, Solana has stopped. Normally about half a second. */
const STOPPED_AFTER = 150;

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  // Public providers turn busy callers away for a moment: try again, a little later each time.
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const { result, error } = await response.json().catch(() => ({ result: undefined, error: { message: `HTTP ${response.status}` } }));
    const busy = response.status === 429 || /rate limit/i.test(error?.message ?? "");
    if (busy && attempt < 3) { await new Promise((r) => setTimeout(r, 600 * (attempt + 1))); continue; }
    if (!response.ok || error) throw new Error(`${method}: ${error?.message ?? `HTTP ${response.status}`}`);
    return result;
  }
}

/** What a provider says about the wallet: its state, the block it read it at, and its last change. */
async function read(url: string, address?: string) {
  const slot = await rpc<number>(url, "getSlot", [{ commitment: "finalized" }]);
  if (!address) return { url, slot, state: "", at: slot, changed: 0 };
  // One call at a time: public providers allow only a few a second.
  const account = await rpc<{ context: { slot: number }; value: { lamports: number; data: [string, string] } | null }>(url, "getAccountInfo", [address, { commitment: "finalized", encoding: "base64" }]);
  const last = await rpc<{ slot: number }[]>(url, "getSignaturesForAddress", [address, { commitment: "finalized", limit: 1 }]);
  return { url, slot, state: `${account.value?.lamports ?? 0}/${account.value?.data[0] ?? ""}`, at: account.context.slot, changed: last[0]?.slot ?? 0 };
}

const cache = new Map<string, { at: number; body: object }>(), calls = new Map<string, number[]>(), looking = new Map<string, Promise<object>>();
export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address") ?? undefined;
  if (address && !isAddress(address)) return Response.json({ error: "Bad address." }, { status: 400 });
  const kept = cache.get(address ?? "");
  if (kept && Date.now() - kept.at < 15_000) return Response.json(kept.body);
  if (cache.size > 2000) cache.clear();
  const ip = request.headers.get("x-real-ip") ?? "?", now = Date.now(), recent = (calls.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 240) return Response.json({ error: "Too many requests." }, { status: 429 });
  if (calls.size > 5000) calls.clear();
  calls.set(ip, [...recent, now]);

  // Many asking at once about one wallet share one look, instead of each asking every provider.
  const key = address ?? "";
  let pending = looking.get(key);
  if (!pending) {
    pending = look(address).finally(() => looking.delete(key));
    looking.set(key, pending);
  }
  const body = await pending;
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}

async function look(address?: string) {
  const settled = await Promise.allSettled(PROVIDERS.map((url) => read(url, address)));
  const answers = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  let stopped = false, disagree = false;
  if (answers.length) {
    const newest = answers.reduce((a, b) => (b.slot > a.slot ? b : a));
    const time = await rpc<number | null>(newest.url, "getBlockTime", [newest.slot]).catch(() => null);
    stopped = time !== null && Date.now() / 1000 - time > STOPPED_AFTER;
    // Providers a few blocks apart can differ honestly. But every one that has read past the
    // wallet's last change, as any of them reports it, must say the same.
    if (address) {
      const changed = Math.max(...answers.map((a) => a.changed));
      disagree = new Set(answers.filter((a) => a.at >= changed).map((a) => a.state)).size > 1;
    }
  }
  const body = { stopped, disagree, providers: answers.length, silent: settled.flatMap((r, i) => (r.status === "rejected" ? [`${new URL(PROVIDERS[i]).host}: ${String(r.reason?.message ?? r.reason).slice(0, 80)}`] : [])) };
  cache.set(address ?? "", { at: Date.now(), body });
  return body;
}
