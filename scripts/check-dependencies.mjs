/**
 * Known holes in what Talon is made of. Asks OSV (osv.dev), which has what
 * GitHub, RustSec and others have reported, about every package and its exact
 * version: of the app, of the programs, and of the Android app.
 *
 *   node scripts/check-dependencies.mjs package-lock.json programs/guard/Cargo.lock ...
 *
 * It reads npm's and Cargo's lock files, and what `gradle dependencies` and
 * `cargo tree --prefix none` print.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** Reports that were looked at and don't matter here, each with the reason. */
const SEEN = {
  // In guava, which Google's browser helper brings along.
  "GHSA-xxph-c9ww-hj94": "the classes it is about aren't in the app: the build leaves out what nothing uses",
};

const files = process.argv.slice(2);
if (!files.length) { console.error("Usage: node scripts/check-dependencies.mjs <lock file>..."); process.exit(2); }
/** Every package in a file, as [where it is from, its name, its version, whether only the build uses it]. */
function packages(file) {
  const text = readFileSync(file, "utf8");
  if (basename(file) === "package-lock.json") {
    return Object.entries(JSON.parse(text).packages).filter(([path]) => path).map(([path, p]) => ["npm", path.slice(path.lastIndexOf("node_modules/") + 13), p.version, !!p.dev]);
  }
  if (file.endsWith("Cargo.lock")) {
    return text.split("[[package]]").slice(1).filter((p) => /^source = "registry/m.test(p)).map((p) => ["crates.io", /^name = "(.+)"$/m.exec(p)[1], /^version = "(.+)"$/m.exec(p)[1], false]);
  }
  const crates = [...text.matchAll(/^([\w-]+) v(\d[\w.+-]*)/gm)].map(([, name, version]) => ["crates.io", name, version, false]);
  if (crates.length) return crates;
  // +--- group:artifact:1.0 -> 1.2 (*)
  return [...text.matchAll(/^[|+\\\s-]*--- ([\w.-]+):([\w.-]+)(?::([\w.-]+))?(?: -> ([\w.-]+))?/gm)].map(([, group, artifact, asked, got]) => ["Maven", `${group}:${artifact}`, got ?? asked, false]);
}
const ask = async (url, body) => {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...(body && { method: "POST", body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) }).catch((e) => e);
    if (r.ok) return r.json();
    if (attempt === 4) throw new Error(`${url}: ${r.status ?? r.message}`);
    await new Promise((d) => setTimeout(d, 2000 * (attempt + 1)));
  }
};

let bad = 0;
for (const file of files) {
  const all = [...new Map(packages(file).filter(([, , version]) => version).map((p) => [p.join(), p])).values()];
  if (!all.length) throw new Error(`No packages in ${file}`);
  const found = new Map();
  for (let i = 0; i < all.length; i += 500) {
    const part = all.slice(i, i + 500), { results } = await ask("https://api.osv.dev/v1/querybatch", { queries: part.map(([ecosystem, name, version]) => ({ package: { ecosystem, name }, version })) });
    if (results.length !== part.length) throw new Error("OSV didn't answer for every package");
    results.forEach((r, j) => r.vulns?.forEach(({ id }) => found.set(id, [...(found.get(id) ?? []), part[j]])));
  }
  console.log(`${file}: ${all.length} packages, ${found.size} reports`);
  for (const [id, whose] of found) {
    const v = await ask(`https://api.osv.dev/v1/vulns/${id}`);
    // RustSec also lists crates that nobody looks after any more, or whose way of writing code is risky. Worth knowing, and no hole.
    const note = v.affected?.map((a) => a.database_specific?.informational).find(Boolean), only = whose.every(([, , , dev]) => dev), why = SEEN[id] ?? v.aliases?.map((a) => SEEN[a]).find(Boolean);
    const fails = !note && !only && !why && !v.withdrawn;
    if (fails) bad++;
    console.log(`  ${fails ? "HOLE" : "note"}  ${id}  ${[...new Set(whose.map(([, name, version]) => `${name} ${version}`))].join(", ")}: ${v.summary ?? v.details?.slice(0, 120)}${note ? ` (${note})` : ""}${only ? " (only used to build)" : ""}${why ? ` (${why})` : ""}`);
  }
}
if (bad) { console.log(`\n${bad} known ${bad > 1 ? "holes" : "hole"}.`); process.exit(1); }
console.log("\nNo known holes.");
