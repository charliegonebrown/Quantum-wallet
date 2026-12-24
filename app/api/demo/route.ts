/**
 * The demo app's server. It signs its visitor in the way any site can: a code in
 * a cookie, a note on Solana, and the check in public/sign-in.mjs.
 */
import { checkSignIn } from "@/public/sign-in.mjs";
import { RPC_URL } from "@/lib/rpc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const COOKIE = "demo-sign-in";
const calls = new Map<string, number[]>();
const answer = (status: number, body: object, cookie?: string) => Response.json(body, { status, headers: { "cache-control": "no-store", ...(cookie !== undefined && { "set-cookie": cookie }) } });

export async function POST(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? "?", now = Date.now();
  if (calls.size > 5000) calls.clear();
  const recent = (calls.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 120) return answer(429, { error: "Too many sign-ins. Try again later." });
  calls.set(ip, [...recent, now]);
  // Vercel answers only for this site's own names, so its address is safe to go by. Elsewhere, write yours here.
  const { origin, protocol } = new URL(request.url);
  const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/api/demo; HttpOnly; SameSite=Strict; Max-Age=${seconds}${protocol === "https:" ? "; Secure" : ""}`;
  const { signature } = await request.json().catch(() => ({}));
  if (signature === undefined) {
    const nonce = crypto.randomUUID();
    return answer(200, { nonce }, cookie(nonce, 600));
  }
  const nonce = new RegExp(`(?:^|; )${COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1] ?? "";
  try {
    // A real site would start its own session here.
    return answer(200, { address: await checkSignIn({ signature, nonce, origin, rpc: RPC_URL }) }, cookie("", 0));
  } catch (e) {
    return answer(400, { error: (e as Error).message });
  }
}
