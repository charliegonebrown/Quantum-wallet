/**
 * Is the live site exactly this source? Whoever serves a web wallet could
 * change it, and nobody would see. This compares what a visitor gets, byte for
 * byte, with what this commit builds here: every script, style and file, the
 * code inside every page, and the headers that keep other code out.
 *
 *   npm run build && npx next start -p 3000 &
 *   node scripts/check-site.mjs https://quantum-wallet-green.vercel.app http://localhost:3000
 *
 * It sees what it is given itself. A server that lies to one visitor alone
 * would have to be caught by that visitor, who can run this too.
 */
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const [live, here] = process.argv.slice(2).map((u) => u?.replace(/\/$/, ""));
if (!live || !here) { console.error("Usage: node scripts/check-site.mjs <live address> <address of a build made here>"); process.exit(2); }
const walk = (folder) => readdirSync(folder).flatMap((f) => { const p = join(folder, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const get = async (base, path) => {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(base + path, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36", accept: "*/*" }, signal: AbortSignal.timeout(30_000) }).catch((e) => e);
    if (!(r instanceof Error) && r.status < 500) return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
    if (attempt === 3) throw new Error(`${base}${path}: ${r instanceof Error ? r.message : r.status}`);
    await new Promise((d) => setTimeout(d, 2000 * (attempt + 1)));
  }
};
const hash = (b) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const wrong = [];
const differs = (what, a, b) => { wrong.push(what); console.log(`NOT THE SAME  ${what}\n    live ${a}\n    here ${b}`); };

// Every file that the build made, and every one that is served as it is.
const files = [...walk(".next/static").map((f) => `/_next/static/${relative(".next/static", f)}`), ...walk("public").map((f) => `/${relative("public", f)}`)];
let same = 0;
for (let i = 0; i < files.length; i += 12) await Promise.all(files.slice(i, i + 12).map(async (path) => {
  const url = path.split("/").map(encodeURIComponent).join("/"), [a, b] = await Promise.all([get(live, url), get(here, url)]);
  if (a.status !== b.status || !a.bytes.equals(b.bytes)) differs(path, `${a.status} ${a.bytes.length} bytes ${hash(a.bytes)}`, `${b.status} ${b.bytes.length} bytes ${hash(b.bytes)}`); else same++;
}));
console.log(`${same} of ${files.length} files are the same`);

// Every page: the code in it, what it loads, and its rules. Each answer has its own nonce, so that is left out.
const pages = walk("app").filter((f) => f.endsWith("/page.tsx")).map((f) => `/${relative("app", f).replace(/\/?page\.tsx$/, "")}`), known = new Set(files);
const plain = (html) => html.replace(/nonce="[^"]*"/g, 'nonce=""').replace(/\\"nonce\\":\\"[^"\\]*\\"/g, '\\"nonce\\":\\"\\"').replace(/'nonce-[^']*'/g, "'nonce'").replace(/\?dpl=[\w-]+/g, "");
const RULES = ["content-security-policy", "cross-origin-opener-policy", "cross-origin-resource-policy", "referrer-policy", "x-content-type-options", "x-frame-options", "permissions-policy"];
for (const path of [...pages, "/a-page-that-is-not-there"]) {
  const [a, b] = await Promise.all([get(live, path), get(here, path)]), [x, y] = [a, b].map(({ bytes }) => plain(bytes.toString("utf8")));
  for (const [, src] of x.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)) if (!known.has(decodeURIComponent(src))) differs(`${path} loads ${src}`, "a file", "no such file in this build");
  for (const [, src] of x.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) if (!src.startsWith("/_next/static/")) differs(`${path} loads ${src}`, "a script", "nothing of the kind");
  if (a.status !== b.status || x !== y) {
    let at = 0; while (at < x.length && x[at] === y[at]) at++;
    differs(`the page ${path}`, `${a.status} ${x.length}: …${JSON.stringify(x.slice(Math.max(0, at - 60), at + 120))}`, `${b.status} ${y.length}: …${JSON.stringify(y.slice(Math.max(0, at - 60), at + 120))}`);
  }
  const wants = (h) => RULES.map((name) => `${name}: ${plain(h.get(name) ?? "none")}`).join("\n");
  if (wants(a.headers) !== wants(b.headers)) differs(`the rules of ${path}`, wants(a.headers), wants(b.headers));
}
console.log(`${pages.length + 1} pages compared`);
if (wrong.length) { console.log(`\n${live} isn't what this source builds: ${wrong.length} differences.`); process.exit(1); }
console.log(`\n${live} is exactly this source.`);
