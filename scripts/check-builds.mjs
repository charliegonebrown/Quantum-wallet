/**
 * Checks that the programs in programs-out are the ones lib/programs.json
 * names, byte for byte. Talon offers to approve only those, so a change to a
 * program changes that file too.
 *
 *   node scripts/check-builds.mjs            fails if a build differs
 *   node scripts/check-builds.mjs --write    updates the file from the builds
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../lib/programs.json", import.meta.url), expected = JSON.parse(readFileSync(file, "utf8"));
const built = Object.fromEntries(Object.keys(expected).map((name) => {
  const code = readFileSync(new URL(`../programs-out/${name}.so`, import.meta.url));
  return [name, { size: code.length, sha256: createHash("sha256").update(code).digest("hex") }];
}));
const text = `{\n${Object.entries(built).map(([name, { size, sha256 }]) => `  "${name}": { "size": ${size}, "sha256": "${sha256}" }`).join(",\n")}\n}\n`;
if (process.argv.includes("--write")) writeFileSync(file, text);
else {
  const changed = Object.keys(built).filter((name) => built[name].sha256 !== expected[name].sha256 || built[name].size !== expected[name].size);
  if (changed.length) {
    console.log(`::error::lib/programs.json is out of date for: ${changed.join(", ")}. It should be:\n${text}`);
    process.exit(1);
  }
  console.log("The builds are the ones Talon expects.");
}
