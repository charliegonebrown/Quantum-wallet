/**
 * Is the live site exactly this source? Whoever serves a web wallet could
 * change it, and nobody would see. This compares what a visitor gets with what
 * this commit builds here: every page with the code in it, every script and
 * style that it leads to, every other file, and the rules that keep foreign
 * code out.
 *
 *   AS_LIVE=1 npm run build && npx next start -p 3000 &
 *   node scripts/check-site.mjs https://quantum-wallet-green.vercel.app http://localhost:3000
 *
 * Vercel salts the names of built files, so they differ from the ones here. A
 * name counts for what is in the file, and what that one leads to in turn.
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
const hash = (b) => createHash("sha256").update(b).digest("hex").slice(0, 16);
async function get(base, path) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(base + path, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36" }, signal: AbortSignal.timeout(30_000) }).catch((e) => e);
    if (!(r instanceof Error) && r.status < 500 && r.status !== 429) return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
    if (attempt === 4) throw new Error(`${base}${path}: ${r instanceof Error ? r.message : r.status}`);
    await new Promise((d) => setTimeout(d, 2000 * (attempt + 1)));
  }
}

/**
 * Vercel adds one thing of its own to the code: a loader for its toolbar, which
 * runs for a visitor with a cookie that says so. The site's rules let no script
 * of another site run, so it can't do anything here. It can be turned off under
 * Settings, General, Vercel Toolbar. Exactly this is left out, and nothing else.
 */
const TOOLBAR = /(\d+),\((\w),\w,\w\)=>\{let \w=!0;try\{\w=\/\(\?:\^\|;\\s\)__vercel_toolbar=1\(\?:;\|\$\)\/\.test\(document\.cookie\)\}catch\(\w\)\{\w=!1\}if\(\w\)\{var (\w)=document\.createElement\("script"\);\3\.src="https:\/\/vercel\.live\/_next-live\/feedback\/feedback\.js",(?:\3\.setAttribute\("data-[\w-]+","[\w-]+"\),)+\(document\.head\|\|document\.documentElement\)\.appendChild\(\3\)\}\},(\d+),\((\w),(\w),\w\)=>\{\6\.exports=\[\5\.r\(\1\),\{\}\]\},/;
let toolbar = false;
function withoutToolbar(text) {
  const found = TOOLBAR.exec(text);
  if (!found) return text;
  toolbar = true;
  return text.replace(found[0], "").replace(`{let c=a.r(${found[4]});b.exports=Array.isArray(c)?c:[c]}`, "{let a={};b.exports=Array.isArray(a)?a:[a]}");
}

const pages = [...walk("app").filter((f) => f.endsWith("/page.tsx")).map((f) => `/${relative("app", f).replace(/\/?page\.tsx$/, "")}`), "/a-page-that-is-not-there"];
/** The name of a built file, wherever one is written: in a page, a script or a style. */
const NAME = /(?:\/_next\/)?(?:static\/(?:immutable\/)?)?(chunks|media)\/([\w.~-]+\.(?:js|css|woff2?|svg|png|ico))/g;
const TEXT = /\.(js|css)$/;
/** Each answer has a nonce of its own, and each build a name. Vercel leaves out that a missing page isn't for search engines. */
const plain = (html) => html.replace(/nonce="[^"]*"/g, "").replace(/\\"nonce\\":\\"[^"\\]*\\"/g, "").replace(/'nonce-[^']*'/g, "'nonce'").replace(/\?dpl=[\w-]+/g, "").replace(/\\"b\\":\\"[\w-]+\\"/g, '\\"b\\"').replace(/<!--[\w-]{21}-->/g, "").replace('<meta name="robots" content="noindex"/>', "").replace('[\\"$\\",\\"meta\\",null,{\\"name\\":\\"robots\\",\\"content\\":\\"noindex\\"}]', "null").replace(/((icon|apple-icon|opengraph-image)\.(?:svg|png))\?\2\.[\w~-]+\.(?:svg|png)/g, "$1");

/** Everything that a site's pages lead to, with each file known by what is in it. */
async function read(base) {
  const html = new Map(), files = new Map(), queue = [];
  const find = (text) => { for (const [, folder, name] of text.matchAll(NAME)) if (!files.has(name)) { files.set(name, null); queue.push([folder, name]); } };
  for (const path of pages) { const p = await get(base, path); html.set(path, { status: p.status, headers: p.headers, text: plain(p.bytes.toString("utf8")) }); find(html.get(path).text); }
  // Where built files are: in one folder or the other, all of them.
  const root = /\/_next\/static\/immutable\//.test(html.get("/").text) ? "/_next/static/immutable" : "/_next/static";
  while (queue.length) await Promise.all(queue.splice(0, 12).map(async ([folder, name]) => {
    const { status, bytes } = await get(base, `${root}/${folder}/${name}`);
    if (status !== 200) return files.delete(name); // Named in some text, and no file.
    const text = TEXT.test(name) ? withoutToolbar(bytes.toString("utf8")) : null;
    files.set(name, { text, bytes: bytes.length, id: hash(text === null ? bytes : text.replace(NAME, "$1/*")) });
    if (text !== null) find(text);
  }));
  // A file is what is in it, with every name in it standing for what that file is. Seven times over, so that it holds for files that are seven steps away.
  const named = (text) => text.replace(NAME, (all, folder, name) => (files.get(name) ? `${folder}/${files.get(name).id}` : all));
  for (let round = 0; round < 7; round++) for (const [f, id] of [...files].filter(([, f]) => f.text !== null).map(([, f]) => [f, hash(named(f.text))])) f.id = id;
  for (const page of html.values()) page.text = named(page.text);
  return { html, files };
}

const wrong = [];
const differs = (what, a, b) => { wrong.push(what); console.log(`NOT THE SAME  ${what}\n    live ${a}\n    here ${b}`); };
const [theirs, ours] = [await read(live), await read(here)];
if (ours.files.size < 20) throw new Error("The build made here has too few files. Is it running?");

const list = ({ files }) => new Map([...files].map(([name, f]) => [f.id, `${name}, ${f.bytes} bytes`])), [a, b] = [list(theirs), list(ours)];
for (const [id, what] of a) if (!b.has(id)) differs(`a file that this source doesn't make: ${what}`, id, "none");
for (const [id, what] of b) if (!a.has(id)) differs(`a file that should be there: ${what}`, "none", id);
console.log(`${[...a.keys()].filter((id) => b.has(id)).length} of ${b.size} built files are the same${toolbar ? ", but for the loader of Vercel's toolbar, which the site's rules don't let run" : ""}`);

const RULES = ["content-security-policy", "cross-origin-opener-policy", "cross-origin-resource-policy", "origin-agent-cluster", "referrer-policy", "x-content-type-options", "x-frame-options", "permissions-policy", "strict-transport-security"];
for (const path of pages) {
  const [x, y] = [theirs.html.get(path), ours.html.get(path)];
  if (x.status !== y.status || x.text !== y.text) {
    let at = 0; while (at < x.text.length && x.text[at] === y.text[at]) at++;
    differs(`the page ${path}`, `${x.status}, ${x.text.length} characters: …${JSON.stringify(x.text.slice(Math.max(0, at - 80), at + 160))}`, `${y.status}, ${y.text.length} characters: …${JSON.stringify(y.text.slice(Math.max(0, at - 80), at + 160))}`);
  }
  for (const rule of RULES) { const [p, q] = [x, y].map((page) => plain(page.headers.get(rule) ?? "none")); if (p !== q) differs(`${rule} of ${path}`, p, q); }
}
const fixed = [...walk("public").map((f) => `/${relative("public", f)}`), "/icon.svg", "/apple-icon.png", "/opengraph-image.png", "/manifest.webmanifest"];
for (const path of fixed) {
  const [p, q] = await Promise.all([get(live, path), get(here, path)]);
  if (p.status !== q.status || !p.bytes.equals(q.bytes)) differs(path, `${p.status} ${p.bytes.length} bytes ${hash(p.bytes)}`, `${q.status} ${q.bytes.length} bytes ${hash(q.bytes)}`);
}
console.log(`${pages.length} pages and ${fixed.length} other files compared`);
if (wrong.length) { console.log(`\n${live} isn't what this source builds: ${wrong.length} differences.`); process.exit(1); }
console.log(`\n${live} is exactly this source.`);
