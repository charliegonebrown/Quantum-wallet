/**
 * An NFT's picture, fetched for the page: the page itself may load nothing
 * from elsewhere (proxy.ts), so a hostile page can't send a key anywhere.
 *
 * `uri` is the metadata link on chain. Only its `image` is followed, only over
 * https, only to the public internet (lib/outside.ts), and only a picture in a
 * safe format comes back: SVG can carry script, and this answer comes from our
 * own origin.
 */
import { fetchOutside } from "@/lib/outside";

export const runtime = "nodejs";
const SAFE = /^image\/(png|jpeg|gif|webp|avif)$/;
const calls = new Map<string, number[]>();
const nothing = (status: number) => new Response(null, { status, headers: { "cache-control": "public, max-age=300" } });

export async function GET(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? "?", now = Date.now();
  if (calls.size > 5000) calls.clear();
  const recent = (calls.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length > 600) return nothing(429);
  calls.set(ip, [...recent, now]);
  try {
    const meta = await fetchOutside(new URL(request.url).searchParams.get("uri") ?? "", 64_000);
    let image = "";
    try { image = String(JSON.parse(new TextDecoder().decode(meta?.bytes)).image ?? ""); } catch {}
    const picture = image ? await fetchOutside(image, 3_000_000) : null;
    if (!picture || !SAFE.test(picture.type)) return nothing(404);
    return new Response(new Uint8Array(picture.bytes), {
      headers: { "content-type": picture.type, "cache-control": "public, max-age=86400", "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff" },
    });
  } catch {
    return nothing(502);
  }
}
