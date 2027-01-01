/**
 * One file says which Solana this is: lib/network.ts. No other names a network's
 * node, chain, programs or coin, so none can be left behind when that changes.
 * Three run in other places and can't read it. They have to say the same.
 *
 *   bun tests/network.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { NETWORK } from "../lib/network";

const ELSEWHERE: Record<string, string[]> = {
  "public/connect.js": [NETWORK.chain],
  "public/sign-in.mjs": [NETWORK.rpc, NETWORK.programs.vector],
  "android/src/main/java/io/github/charliegonebrown/talon/ConnectActivity.java": [NETWORK.chain],
  // .sol names are on mainnet, whichever network Talon is on.
  "app/api/name/route.ts": ["https://api.mainnet-beta.solana.com"],
};
const ours = [...Object.values(NETWORK.programs), NETWORK.deployer, NETWORK.usdc], NODE = /https:\/\/api\.[\w-]+\.solana\.com/g, CHAIN = /solana:(?:devnet|testnet|mainnet)/g;
const files = ["app", "components", "lib", "public", "extension", "android/src"].flatMap((folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(tsx?|m?js|json|java|xml)$/.test(f.name)).map((f) => `${f.parentPath}/${f.name}`));
let wrong = 0;
for (const file of files.filter((f) => f !== "lib/network.ts")) {
  const text = readFileSync(file, "utf8"), named = new Set([...ours.filter((a) => text.includes(a)), ...(text.match(NODE) ?? []), ...(text.match(CHAIN) ?? [])]), may = ELSEWHERE[file] ?? [];
  for (const name of named) if (!may.includes(name)) { console.error(`${file} names ${name}. That belongs in lib/network.ts.`); wrong++; }
  for (const name of may) if (!named.has(name)) { console.error(`${file} should name ${name}, as lib/network.ts does.`); wrong++; }
}
if (wrong) process.exit(1);
console.log(`ok    only lib/network.ts says which Solana this is  (${files.length} files)`);
