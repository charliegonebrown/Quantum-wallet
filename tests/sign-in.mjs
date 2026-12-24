/**
 * The check that sites run on a sign-in note (public/sign-in.mjs), against a
 * pretend Solana node that answers with notes of every wrong kind. The browser
 * test (app.mjs) runs the same check on real ones.
 */
import { createServer } from "node:http";
import { checkSignIn, noteFor } from "../public/sign-in.mjs";

const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok    ${what}`); };
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const encode = (bytes) => { let n = 0n, s = ""; for (const b of bytes) n = n * 256n + BigInt(b); while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b) break; s = "1" + s; } return s; };
const TALON = "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn", FALCON = "Gix6vAHxfo3KAa1Pym61gEjLkT4PKnJQa1esyAA4G8FE", MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const ME = "G6kaRjsQiCXxa7LAK1eZAcGCi6SUCNSZ8VWcmQSVWvM", OTHER = "9m1YQb1oxDJSkWEN6kXXDUfgPmbN2W4eRPBR1oFbhrrB", FEES = "Evqa3uu6oVd7rRhyxzM1qBmuS1K8NLg92yhPBqwRJxGL", SITE = "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v";
const origin = "https://your.site", nonce = "3f1c9d0e-6b1a-4a53-9f0e-0c6d2f6f1b2a", signature = "5".repeat(88);

/** A transaction as a node describes it: Falcon's check first, then Talon's program and what it ran. */
const tx = ({ note, signer = ME, program = MEMO, runner = TALON, height = 2, err = null, age = 5, accounts = [1] }) => ({
  blockTime: Math.floor(Date.now() / 1000) - age, slot: 1,
  meta: { err, loadedAddresses: { writable: [], readonly: [] }, innerInstructions: [{ index: 1, instructions: [{ programIdIndex: 4, accounts, data: encode(new TextEncoder().encode(note)), stackHeight: height }] }] },
  transaction: { signatures: [signature], message: { accountKeys: [FEES, signer, FALCON, runner, program, OTHER], instructions: [{ programIdIndex: 2, accounts: [], data: "" }, { programIdIndex: 3, accounts: [], data: "" }] } },
});
let result = null, asked = 0;
const node = createServer((_, res) => { asked++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: typeof result === "function" ? result() : result })); }).listen(4599);
const rpc = "http://127.0.0.1:4599", run = (more = {}) => checkSignIn({ signature, nonce, origin, rpc, ...more });
const refused = async (what, given, more) => {
  result = given;
  const said = await run(more).then((address) => `let in as ${address}`, (e) => e.message);
  if (said.startsWith("let in")) throw new Error(`FAILED: ${what}: ${said}`);
  console.log(`ok    refused: ${what}  (${said})`);
};

const note = await noteFor(origin, ME, nonce);
result = tx({ note });
check((await run()) === ME, "a note that Talon wrote for this site and this visitor gives the wallet's address");
asked = 0; result = () => (asked < 3 ? null : tx({ note }));
check((await run()) === ME && asked === 3, "a note that is a moment late is waited for");
check(!note.includes("your.site") && !note.includes(nonce) && /^Talon sign-in [0-9a-f]{64}$/.test(note), "the note names neither the site nor its code");

await refused("a note for another site, which that site passes on", tx({ note: await noteFor("https://evil.site", ME, nonce) }));
await refused("the same site without encryption", tx({ note: await noteFor("http://your.site", ME, nonce) }));
await refused("a note that another visitor's code asked for", tx({ note: await noteFor(origin, ME, "a-code-of-somebody-else") }));
await refused("a note copied by another wallet", tx({ note, signer: OTHER }));
await refused("a note written by a program that a site's transaction called", tx({ note, height: 3 }));
await refused("a note that didn't come through Talon's program", tx({ note, runner: SITE }));
await refused("the right words from another program", tx({ note, program: SITE }));
await refused("a note with a second account", tx({ note, accounts: [1, 5] }));
await refused("a transaction that failed", tx({ note, err: { InstructionError: [1, "Custom"] } }));
await refused("a note from yesterday", tx({ note, age: 86_400 }));
await refused("a note with no time", { ...tx({ note }), blockTime: null });
await refused("no code in the cookie", tx({ note }), { nonce: "" });
await refused("a signature that is something else", tx({ note }), { signature: "https://evil.site" });
await refused("a transaction that never was", null);
node.close();
console.log("The check of a sign-in holds.");
