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

/** Keccak-256. Programs on Solana can compute it, for one another to compare (lib/expect.ts), and Node can't. */
export function keccak256(data) {
  const ALL = (1n << 64n) - 1n, turn = (x, n) => ((x << n) | (x >> (64n - n))) & ALL, s = new Array(25).fill(0n), RATE = 136;
  const text = Buffer.concat([data, Buffer.alloc(RATE - (data.length % RATE))]);
  text[data.length] ^= 1;
  text[text.length - 1] ^= 0x80;
  for (let at = 0; at < text.length; at += RATE) {
    for (let i = 0; i < RATE / 8; i++) s[i] ^= text.readBigUInt64LE(at + 8 * i);
    for (let round = 0, bits = 1; round < 24; round++) {
      const sum = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let i = 0; i < 25; i++) s[i] ^= sum[(i + 4) % 5] ^ turn(sum[(i + 1) % 5], 1n);
      for (let t = 1, x = 1, y = 0, now = s[1]; t <= 24; t++) { [x, y] = [y, (2 * x + 3 * y) % 5]; [now, s[x + 5 * y]] = [s[x + 5 * y], turn(now, BigInt(((t * (t + 1)) / 2) % 64))]; }
      for (let y = 0; y < 25; y += 5) { const row = s.slice(y, y + 5); for (let x = 0; x < 5; x++) s[y + x] = row[x] ^ (~row[(x + 1) % 5] & ALL & row[(x + 2) % 5]); }
      for (let j = 0; j < 7; j++) { if (bits & 1) s[0] ^= 1n << BigInt(2 ** j - 1); bits = bits & 0x80 ? ((bits << 1) ^ 0x171) & 0xff : bits << 1; }
    }
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], 8 * i);
  return out.toString("hex");
}

const file = new URL("../lib/programs.json", import.meta.url), expected = JSON.parse(readFileSync(file, "utf8"));
const built = Object.fromEntries(Object.keys(expected).map((name) => {
  const code = readFileSync(new URL(`../programs-out/${name}.so`, import.meta.url));
  return [name, { ...expected[name], size: code.length, sha256: createHash("sha256").update(code).digest("hex"), keccak: keccak256(code) }];
}));
const text = `${JSON.stringify(built, null, 2)}\n`;
if (process.argv.includes("--write")) writeFileSync(file, text);
else {
  const changed = Object.keys(built).filter((name) => ["size", "sha256", "keccak"].some((what) => built[name][what] !== expected[name][what]));
  if (changed.length) {
    console.log(`::error::lib/programs.json is out of date for: ${changed.join(", ")}. It should be:\n${text}`);
    process.exit(1);
  }
  console.log("The builds are the ones Talon expects.");
}
