/**
 * Two things the source may not do, whoever changes it.
 *
 * Only lib/network.ts says which Solana this is. No other file names a
 * network's node, chain, programs or coin, so none can be left behind when that
 * changes. Three run in other places and can't read it: they have to say the same.
 *
 * And nothing turns text into markup or code. What others wrote, such as the
 * name of a token or of a site, can then only ever be shown.
 *
 *   bun tests/source.ts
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
const ours = [...Object.values(NETWORK.programs), NETWORK.deployer, NETWORK.keeper, NETWORK.usdc], NODE = /https:\/\/api\.[\w-]+\.solana\.com/g, CHAIN = /solana:(?:devnet|testnet|mainnet)/g;
const INTO_CODE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|srcdoc|createContextualFragment|setHTMLUnsafe|importScripts)\b|document\.write|\beval\s*\(|\bFunction\s*\(|javascript:|set(?:Timeout|Interval)\s*\(\s*["'`]/g;

const files = ["app", "components", "lib", "public", "extension", "android/src"].flatMap((folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(tsx?|m?js|json|java|xml|html)$/.test(f.name)).map((f) => `${f.parentPath}/${f.name}`));
let wrong = 0;
const say = (what: string) => { console.error(what); wrong++; };
for (const file of files) {
  const text = readFileSync(file, "utf8"), may = ELSEWHERE[file] ?? [];
  for (const [found] of text.matchAll(INTO_CODE)) say(`${file} has ${found}, which turns text into markup or code.`);
  if (file === "lib/network.ts") continue;
  const named = new Set([...ours.filter((a) => text.includes(a)), ...(text.match(NODE) ?? []), ...(text.match(CHAIN) ?? [])]);
  for (const name of named) if (!may.includes(name)) say(`${file} names ${name}. That belongs in lib/network.ts.`);
  for (const name of may) if (!named.has(name)) say(`${file} should name ${name}, as lib/network.ts does.`);
}
if (wrong) process.exit(1);
console.log(`ok    only lib/network.ts says which Solana this is, and nothing turns text into markup or code  (${files.length} files)`);
