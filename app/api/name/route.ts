/**
 * Who owns a .sol name, read from Solana mainnet, where names live. The same
 * address works on devnet. Refuses names whose owner is a program or an NFT
 * holder, where SOL sent would be stuck.
 */
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "@/lib/account";
import { sha256 } from "@noble/hashes/sha256";
import { concatBytes } from "@noble/hashes/utils";

export const runtime = "nodejs";
const MAINNET = "https://api.mainnet-beta.solana.com";
const NAMES = new PublicKey("namesLPneVptA9Z5rqUDD9tMTWEJwofgaYwp8cawRkX");
const SOL = new PublicKey("58PwtjSDuFHuUkYjH9BYnnQKHfwo9reZhC2zMJv9JPkx");
const OK_OWNERS = new Set(["11111111111111111111111111111111", PROGRAM_ID.toBase58()]);
const calls = new Map<string, number[]>();

function nameAccount(name: string) {
  const hashed = sha256(new TextEncoder().encode(`SPL Name Service${name}`));
  for (let bump = 255; bump >= 0; bump--) {
    const hash = sha256(concatBytes(hashed, new Uint8Array(32), SOL.toBytes(), Uint8Array.of(bump), NAMES.toBytes(), new TextEncoder().encode("ProgramDerivedAddress")));
    if (!PublicKey.isOnCurve(hash)) return new PublicKey(hash).toBase58();
  }
  throw new Error("No address");
}
async function info(address: string) {
  const response = await fetch(MAINNET, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [address, { encoding: "base64", commitment: "confirmed" }] }),
  });
  const { result } = await response.json();
  return result?.value as { owner: string; data: [string, string] } | null;
}
const answer = (status: number, body: object) => Response.json(body, { status, headers: { "cache-control": status === 200 ? "public, max-age=60" : "no-store" } });

export async function GET(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? "?", now = Date.now();
  if (calls.size > 5000) calls.clear();
  const recent = (calls.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length > 300) return answer(429, { error: "Too many lookups. Try again later." });
  calls.set(ip, [...recent, now]);
  const name = (new URL(request.url).searchParams.get("n") ?? "").toLowerCase().replace(/\.sol$/, "");
  if (!/^[a-z0-9_-]{1,63}$/.test(name)) return answer(400, { error: "That isn't a .sol name." });
  try {
    const record = await info(nameAccount(name));
    if (!record || record.owner !== NAMES.toBase58()) return answer(404, { error: `Nobody owns ${name}.sol.` });
    const owner = new PublicKey(Buffer.from(record.data[0], "base64").subarray(32, 64)).toBase58();
    const holder = await info(owner);
    if (holder && !OK_OWNERS.has(holder.owner)) return answer(409, { error: `${name}.sol is held by a program or as an NFT. Ask them for their address instead.` });
    return answer(200, { name: `${name}.sol`, address: owner });
  } catch {
    return answer(502, { error: "Couldn't look the name up. Try again." });
  }
}
