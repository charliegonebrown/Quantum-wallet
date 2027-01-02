/**
 * That a stranger's link can't lead this server into a private network
 * (lib/outside.ts). Needs no network: names are looked up in a table. Run with bun.
 */
import { createServer } from "node:net";
import { allowed, fetchOutside, isPublic, publicOnly } from "../lib/outside";

let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };

const PRIVATE = [
  // IPv4: this network, private ones, carriers', this machine, link-local, tests, multicast, broadcast.
  "0.0.0.0", "0.1.2.3", "10.0.0.1", "10.255.255.255", "100.64.0.1", "100.127.255.255", "127.0.0.1", "127.255.255.254", "169.254.0.1", "172.16.0.1", "172.31.255.255", "192.0.0.1", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "198.19.255.255", "198.51.100.7", "203.0.113.9", "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
  // Where clouds keep their machines' secrets.
  "169.254.169.254", "169.254.170.2", "100.100.100.200", "192.0.0.192", "168.63.129.16", "fd00:ec2::254", "fe80::a9fe:a9fe",
  // IPv6: none, this machine, private, link-local, old site-local, multicast, documentation, discard.
  "::", "::1", "fc00::1", "fdff::1", "fe80::1", "febf::1", "fec0::1", "ff02::1", "2001:db8::1", "3fff::1", "100::1", "5f00::1",
  // IPv6 with an IPv4 address inside: mapped, compatible, translated, NAT64, 6to4, Teredo.
  "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:169.254.169.254", "::ffff:8.8.8.8", "::127.0.0.1", "::ffff:0:127.0.0.1", "64:ff9b::7f00:1", "64:ff9b::169.254.169.254", "64:ff9b:1::a9fe:a9fe", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2",
  // Nothing that is an address as it stands.
  "", "localhost", "127.1", "0x7f.0.0.1", "0177.0.0.1", "2130706433", "1.2.3.4.5", "::1%lo", "2606:4700:4700::1111%eth0", "[::1]",
];
for (const address of PRIVATE) check(!isPublic(address), `${address || "nothing"} isn't public`);
for (const address of ["1.1.1.1", "8.8.8.8", "76.76.21.21", "100.63.255.255", "100.128.0.1", "172.15.255.255", "172.32.0.1", "169.253.1.1", "192.0.1.1", "198.17.1.1", "198.20.1.1", "223.255.255.255", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "2400:cb00::1", "2001:4860:4860::8888", "2003::1"]) check(isPublic(address), `${address} is public`);

// Links that are refused before anything is looked up. The browser's own rules for addresses turn odd spellings into plain ones first.
for (const link of ["http://example.com/a", "ftp://example.com/a", "https://user:pass@example.com/", "https://user@example.com/", "https://example.com:8443/", "https://127.0.0.1/", "https://127.1/", "https://2130706433/", "https://0x7f000001/", "https://0177.0.0.1/", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://localhost/", "https://LOCALHOST/", "https://localhost./", "https://printer/", "https://router.lan/", "https://metadata.google.internal/", "https://metadata.google.internal./", "https://a.localhost/", "https://1.0.0.127.in-addr.arpa/", "https://①②⑦.⓪.⓪.①/", "data:image/png;base64,AA", "file:///etc/passwd", "//example.com", ""]) check(allowed(link) === null, `${link || "no link"} isn't fetched`);
for (const link of ["https://example.com/a.png", "https://EXAMPLE.com", "https://ipfs.io/ipfs/x?y=1#z", "https://xn--bcher-kva.example/"]) check(allowed(link) !== null, `${link} may be`);

// What a name stands for, as the connection hears it.
const look = (found: string[], all = true) => new Promise<{ error?: string; found?: unknown }>((done) =>
  publicOnly((_, __, answer) => answer(null, found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))))("a.example", { all }, (error, address) => done(error ? { error: (error as NodeJS.ErrnoException).code } : { found: address })));
check((await look(["10.0.0.5"])).error === "ENOTPUBLIC" && (await look(["::1"], false)).error === "ENOTPUBLIC", "a name that stands for a private machine");
check((await look(["1.1.1.1", "169.254.169.254"])).error === "ENOTPUBLIC", "one that stands for a public one and a private one");
check((await look([])).error === "ENOTPUBLIC", "one that stands for nothing");
check((await look(["1.1.1.1"], false)).found === "1.1.1.1" && JSON.stringify((await look(["1.1.1.1"])).found) === '[{"address":"1.1.1.1","family":4}]', "and one that is public");

// A name that says one thing first and another later. This machine listens, and must never hear from it.
let heard = 0, looks = 0;
const inside = createServer((s) => { heard++; s.destroy(); }).listen(443, "127.0.0.1");
const ready = await new Promise<boolean>((done) => { inside.once("listening", () => done(true)); inside.once("error", () => done(false)); });
const changing = (first: string) => (_: string, __: unknown, answer: (e: null, found: { address: string; family: number }[]) => void) => { looks++; answer(null, [{ address: looks === 1 ? first : "127.0.0.1", family: 4 }]); };
await fetchOutside("https://a.example/x", 1000, changing("127.0.0.1")).then(() => check(false, "it was fetched"), (e) => check(e.code === "ENOTPUBLIC", `a name for this machine is refused: ${e.code}`));
// 192.0.2.1 is for tests and answers nobody; here it stands in for a public address, by way of one that is.
looks = 0;
await fetchOutside("https://a.example/x", 1000, changing("198.41.0.4")).catch(() => null);
check(looks <= 1, "a name is looked up once for a connection, so it can't change its mind");
await new Promise((r) => setTimeout(r, 200));
check(heard === 0, "and nothing on this machine was reached");
inside.close();
console.log(`ok    strangers' links stay on the public internet  (${checks} checks${ready ? ", with this machine listening" : ""})`);
process.exit(0);
