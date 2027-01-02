/**
 * A second opinion on Falcon-512. Talon makes keys and signs with
 * @noble/post-quantum. Here the designers' own code, as PQClean keeps it in C,
 * takes the same keys and signatures, and the other way round. A mistake in one
 * of them would have to be made in both to go unnoticed.
 *
 *   PQCLEAN=<its source> bun tests/second-opinion.ts [how many]
 *
 * That Solana's verifier takes them too is in tests/falcon-vault.ts.
 */
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { falcon512 } from "../lib/vector/falcon512";

const folder = process.env.PQCLEAN!, source = `${folder}/crypto_sign/falcon-512/clean`, count = +(process.argv[2] ?? 300);
execFileSync("sh", ["-c", `cc -O2 -o /tmp/second-falcon -I"${source}" -I"${folder}/common" tests/second/falcon.c "${source}"/*.c "${folder}"/common/fips202.c "${folder}"/common/randombytes.c`], { stdio: "inherit" });
const other = spawn("/tmp/second-falcon"), waiting: ((line: string) => void)[] = [];
createInterface({ input: other.stdout }).on("line", (line) => waiting.shift()!(line));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex"), bytes = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));
const ask = (...words: (string | Uint8Array)[]) => new Promise<string>((done) => { waiting.push(done); other.stdin.write(`${words.map((w) => (typeof w === "string" ? w : hex(w))).join(" ")}\n`); });
let checks = 0;
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`FAILED: ${what}`); checks++; };
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n)), verifies = (sig: Uint8Array, msg: Uint8Array, pk: Uint8Array) => { try { return falcon.verify(sig, msg, pk); } catch { return false; } };

for (let i = 0; i < count; i++) {
  // What Talon signs is always 32 bytes. Other lengths mustn't matter.
  const msg = random(i % 3 ? 32 : 1 + (i % 400));
  const ours = falcon.keygen(random(48)), [pk, sk] = (await ask("k")).split(" ").map(bytes);
  check(ours.publicKey.length === pk.length && ours.secretKey.length === sk.length && ours.publicKey[0] === pk[0] && ours.secretKey[0] === sk[0], "both write keys the same way");

  const a = falcon.sign(msg, ours.secretKey), b = bytes(await ask("s", sk, msg));
  check((await ask("v", ours.publicKey, msg, a)) === "1", "theirs takes what Talon signs with a key of Talon's");
  check(verifies(b, msg, pk), "Talon's takes what theirs signs with a key of theirs");
  // Each other's secret keys as well: a backup file would work in either.
  check(verifies(bytes(await ask("s", ours.secretKey, msg)), msg, ours.publicKey), "theirs signs with a key of Talon's");
  check((await ask("v", pk, msg, falcon.sign(msg, sk))) === "1", "and Talon's with a key of theirs");
  // In the form that goes to Solana, too: filled up with zeros to one length.
  check(falcon512(ours.publicKey).encode(new Uint8Array(), a).subarray(0, a.length).every((x, j) => x === a[j]), "what goes to Solana is that signature");

  // And both say no to the same things.
  const at = (i * 7919) % a.length, bent = Uint8Array.from(a), elsewhere = Uint8Array.from(msg);
  bent[at] ^= 1 << (i % 8); elsewhere[i % msg.length] ^= 1;
  for (const [what, s, m, k] of [["a changed signature", bent, msg, ours.publicKey], ["a changed message", a, elsewhere, ours.publicKey], ["another key", a, msg, pk], ["a signature cut short", a.subarray(0, a.length - 1 - (i % 20)), msg, ours.publicKey]] as const) {
    const [mine, theirs] = [verifies(s, m, k), (await ask("v", k, m, s)) === "1"];
    check(mine === theirs && !mine, `${what}: Talon's says ${mine}, theirs ${theirs}`);
  }
}
other.kill();
console.log(`ok    two implementations of Falcon-512 agree on ${count * 4} signatures and ${count * 4} forgeries  (${checks} checks)`);
process.exit(0);
