/**
 * Checks that the programs in programs-out are the ones lib/programs.json
 * names, byte for byte. Talon offers to approve only those, so a change to a
 * program changes that file too.
 *
 *   node scripts/check-builds.mjs            fails if a build differs
 *   node scripts/check-builds.mjs --write    updates the file from the builds
 *
 * Two more things can be written there by hand, for a version that isn't live
 * yet: "news", which its owner reads before approving it, and "before", the
 * size and hash of the version it takes over from (verify.yml).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../lib/programs.json", import.meta.url), expected = JSON.parse(readFileSync(file, "utf8"));
const built = Object.fromEntries(Object.keys(expected).map((name) => {
  const code = readFileSync(new URL(`../programs-out/${name}.so`, import.meta.url));
  return [name, { ...expected[name], size: code.length, sha256: createHash("sha256").update(code).digest("hex") }];
}));
const text = `${JSON.stringify(built, null, 2)}\n`;
if (process.argv.includes("--write")) writeFileSync(file, text);
else {
  const changed = Object.keys(built).filter((name) => built[name].sha256 !== expected[name].sha256 || built[name].size !== expected[name].size);
  if (changed.length) {
    console.log(`::error::lib/programs.json is out of date for: ${changed.join(", ")}. It should be:\n${text}`);
    process.exit(1);
  }
  console.log("The builds are the ones Talon expects.");
}
