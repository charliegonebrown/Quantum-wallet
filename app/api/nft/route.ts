/**
 * An NFT's picture, fetched for the page: the page itself may load nothing
 * from elsewhere (proxy.ts), so a hostile page can't send a key anywhere.
 *
 * `uri` is the metadata link on chain. Only its `image` is followed, only over
 * https, only to names (not addresses), and only a picture in a safe format
 * comes back: SVG can carry script, and this answer comes from our own origin.
 */
export const runtime = "nodejs";
const SAFE = /^image\/(png|jpeg|gif|webp|avif)$/;
const calls = new Map<string, number[]>();

function allowed(text: string) {
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.port || !/[a-z]/.test(host.split(".").at(-1) ?? "")) return null;
  if (host === "localhost" || /\.(local|internal|localhost|home|lan)$/.test(host) || host.includes(":")) return null;
  return url;
}
async function get(text: string, most: number) {
  let url = allowed(text);
  for (let hop = 0; url && hop < 4; hop++) {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { accept: "image/*,application/json;q=0.9" } });
    if (response.status >= 300 && response.status < 400) { url = allowed(new URL(response.headers.get("location") ?? "", url).toString()); continue; }
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader(), parts: Uint8Array[] = []; let size = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > most) { await reader.cancel(); return null; } parts.push(value); }
    const bytes = new Uint8Array(size); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
    return { bytes, type: (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() };
  }
  return null;
}
const nothing = (status: number) => new Response(null, { status, headers: { "cache-control": "public, max-age=300" } });

export async function GET(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? "?", now = Date.now();
  if (calls.size > 5000) calls.clear();
  const recent = (calls.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length > 600) return nothing(429);
  calls.set(ip, [...recent, now]);
  try {
    const meta = await get(new URL(request.url).searchParams.get("uri") ?? "", 64_000);
    let image = "";
    try { image = String(JSON.parse(new TextDecoder().decode(meta?.bytes)).image ?? ""); } catch {}
    const picture = image ? await get(image, 3_000_000) : null;
    if (!picture || !SAFE.test(picture.type)) return nothing(404);
    return new Response(picture.bytes, {
      headers: { "content-type": picture.type, "cache-control": "public, max-age=86400", "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff" },
    });
  } catch {
    return nothing(502);
  }
}
