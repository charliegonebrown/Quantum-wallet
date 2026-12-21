// A burst of traffic at a copy of Talon: thousands of requests, many of them
// junk. Passes if the server stays up, answers everything, and never fails
// with a server error. It sends nothing to Solana, so it costs no SOL.
//
//   APP=http://localhost:3000 node tests/load.mjs
const APP = process.env.APP ?? "http://localhost:3000";
const results = [];

async function burst(name, count, parallel, request, ok) {
  const times = [], codes = new Map();
  let next = 0;
  const worker = async () => {
    while (next < count) {
      const i = next++, start = performance.now();
      let code;
      try { code = (await request(i)).status; } catch { code = "no answer"; }
      times.push(performance.now() - start);
      codes.set(code, (codes.get(code) ?? 0) + 1);
    }
  };
  const begun = performance.now();
  await Promise.all(Array.from({ length: parallel }, worker));
  times.sort((a, b) => a - b);
  const bad = [...codes].filter(([code]) => !ok(code));
  results.push({
    name, count, seconds: ((performance.now() - begun) / 1000).toFixed(1),
    p50: Math.round(times[Math.floor(times.length * 0.5)]), p95: Math.round(times[Math.floor(times.length * 0.95)]),
    codes: [...codes].map(([c, n]) => `${c}×${n}`).join(" "), passed: bad.length === 0,
  });
}

const post = (body) => fetch(`${APP}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body });
const junk = [
  () => "not json",
  () => JSON.stringify({ action: "send", publicKey: "x".repeat(1200), to: "1", lamports: "-1" }),
  () => JSON.stringify({ action: "app", instructions: Array(50).fill({ programId: "11111111111111111111111111111111", keys: [], data: "" }) }),
  () => JSON.stringify({ action: "vault", op: { type: "spend" }, signers: [{}, {}, {}] }),
  () => JSON.stringify({ action: "nothing" }),
  () => "{" + '"a":'.repeat(5000),
  () => JSON.stringify({ action: "send", padding: "z".repeat(200_000) }),
];
const random = () => Array.from({ length: 44 }, () => "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[Math.floor(Math.random() * 58)]).join("");

await burst("fee payer lookup", 600, 40, () => fetch(`${APP}/api/relay`), (c) => c === 200);
await burst("junk sent to the relayer", 700, 40, (i) => post(junk[i % junk.length]()), (c) => c === 400 || c === 413 || c === 429);
await burst("health, same wallet", 200, 20, () => fetch(`${APP}/api/health?address=7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i`), (c) => c === 200 || c === 429);
await burst("health, bad addresses", 200, 20, () => fetch(`${APP}/api/health?address=nope`), (c) => c === 400 || c === 429);
await burst(".sol names, random", 150, 10, () => fetch(`${APP}/api/name?n=${random().toLowerCase().slice(0, 12)}.sol`), (c) => [200, 404, 409, 429, 502].includes(c));
await burst("pages", 300, 30, (i) => fetch(`${APP}${["/", "/about", "/settings", "/send", "/explore"][i % 5]}`), (c) => c === 200);
await burst("still answering afterwards", 20, 5, () => fetch(`${APP}/api/relay`), (c) => c === 200);

console.table(results);
const failed = results.filter((r) => !r.passed);
if (failed.length) {
  console.log(`FAILED: ${failed.map((r) => r.name).join(", ")}`);
  process.exit(1);
}
console.log(`The server took ${results.reduce((n, r) => n + r.count, 0)} requests without a server error.`);
