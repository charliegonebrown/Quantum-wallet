/**
 * Fetching from an address that a stranger wrote, such as a picture's. It may
 * lead back to us: a name that looks public can stand for a machine inside the
 * network this server is in, or change what it stands for between two looks.
 *
 * So a name is looked up once, by the connection itself, and the connection
 * goes to what that look found, or nowhere. The same holds after each redirect.
 */
import { lookup as resolve, type LookupAddress, type LookupOptions } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

/** Addresses that aren't on the public internet, or that only stand for others: IANA's lists of special ones. */
const SPECIAL = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
  // Azure's own machine for its tenants. The others' are in the ranges above: 169.254.169.254, 100.100.100.200, 192.0.0.192.
  ["168.63.129.16", 32],
] as const) SPECIAL.addSubnet(net, bits, "ipv4");
// Of IPv6, only 2000::/3 is public. In it, these aren't, or have an IPv4 address inside (6to4, Teredo).
const PUBLIC6 = new BlockList(), SPECIAL6 = new BlockList();
PUBLIC6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3fff::", 20]] as const) SPECIAL6.addSubnet(net, bits, "ipv6");

/** Whether this is an address on the public internet. Anything that isn't plainly one is not. */
export function isPublic(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !SPECIAL.check(address, "ipv4");
  return version === 6 && !address.includes("%") && PUBLIC6.check(address, "ipv6") && !SPECIAL6.check(address, "ipv6");
}

type Resolver = (name: string, options: LookupOptions & { all: true }, done: (error: NodeJS.ErrnoException | null, found: LookupAddress[]) => void) => void;
/** Looks a name up for a connection. If anything it stands for isn't public, the connection isn't made. */
export const publicOnly = (look: Resolver = resolve): LookupFunction => (name, options, done) =>
  look(name, { ...options, all: true }, (error, found) => {
    const why = error ?? (found.length && found.every(({ address }) => isPublic(address)) ? null : Object.assign(new Error("Not on the public internet"), { code: "ENOTPUBLIC" }));
    if (why) return done(why, "", 0);
    if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });

/** The address, if it may be fetched: https, on its usual port, and a name rather than a number. */
export function allowed(text: string): URL | null {
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || url.port || !host.includes(".") || host.includes(":") || !/[a-z]/.test(host.split(".").at(-1)!)) return null;
  if (/\.(local|internal|localhost|home|lan|arpa|onion)$/.test(host)) return null;
  return url;
}

const UNPACK: Record<string, () => NodeJS.ReadWriteStream & { destroy(): void }> = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate };
type Answer = { location: string } | { type: string; bytes: Uint8Array } | null;
/** One request. Null if the answer isn't a good one, or is over `most` bytes, packed or not. */
function one(url: URL, most: number, signal: AbortSignal, look?: Resolver): Promise<Answer> {
  return new Promise((done, fail) => {
    const ask = request(url, { lookup: publicOnly(look), signal, agent: false, headers: { accept: "image/*,application/json;q=0.9", "accept-encoding": "identity", "user-agent": "Talon" } }, (answer) => {
      const stop = (result: Answer) => { ask.destroy(); done(result); };
      // What it is connected to, whatever led there.
      if (!isPublic(answer.socket.remoteAddress ?? "")) return stop(null);
      const { statusCode = 0, headers } = answer, packed = String(headers["content-encoding"] ?? "identity").toLowerCase();
      if (statusCode >= 300 && statusCode < 400 && headers.location) return stop({ location: headers.location });
      if (statusCode !== 200 || (packed !== "identity" && !UNPACK[packed]) || Number(headers["content-length"] ?? 0) > most) return stop(null);
      const body = packed === "identity" ? answer : answer.pipe(UNPACK[packed]()), parts: Uint8Array[] = [];
      let size = 0;
      body.on("data", (part: Uint8Array) => { size += part.length; if (size > most) stop(null); else parts.push(part); });
      body.on("end", () => done({ type: String(headers["content-type"] ?? "").split(";")[0].trim().toLowerCase(), bytes: new Uint8Array(Buffer.concat(parts)) }));
      body.on("error", fail);
      answer.on("error", fail);
    });
    ask.on("error", fail);
    ask.end();
  });
}

/** What is at an address, through at most three redirects, in ten seconds. Null if nothing that may be had. */
export async function fetchOutside(text: string, most: number, look?: Resolver): Promise<{ type: string; bytes: Uint8Array } | null> {
  const signal = AbortSignal.timeout(10_000);
  let url = allowed(text);
  for (let hop = 0; url && hop < 4; hop++) {
    const answer = await one(url, most, signal, look);
    if (!answer || !("location" in answer)) return answer;
    try { url = allowed(new URL(answer.location, url).toString()); } catch { return null; }
  }
  return null;
}
