import { webkit, devices } from "playwright";
import { createServer } from "node:http";
const part = (u, k) => u.searchParams.has(k);
const html = (u) => `<!doctype html><meta name=viewport content="width=device-width"><h1>One</h1><input id=a><div id=r></div><button id=o>Open</button><script>
const shut=()=>{${part(u, "dialog") ? 'document.querySelector("dialog")?.remove();' : ""}window.done=1};
addEventListener("popstate",shut);
o.onclick=()=>{${part(u, "push") ? `history.pushState({n:1},""${part(u, "url") ? ',"/three"' : ""});` : ""}${part(u, "top") ? "scrollTo(0,0);" : ""}${part(u, "dialog") ? 'const d=document.createElement("dialog");d.innerHTML="<p>Hello</p>";r.append(d);d.showModal();' : ""}window.opened=1}</script>${part(u, "tall") ? "<div style=height:3000px></div>" : ""}`;
createServer((q, a) => { const u = new URL(q.url, "http://x"); a.setHeader("content-type", "text/html"); a.end(u.pathname === "/two" ? "<!doctype html><h1>Two</h1>" : html(u)); }).listen(4001);
const run = async (name, f) => {
  const results = [];
  for (let n = 0; n < 2; n++) {
    const browser = await webkit.launch(), context = await browser.newContext({ ...devices["iPhone 14"], acceptDownloads: true }), page = await context.newPage(); page.setDefaultTimeout(12_000);
    let out = "fine"; page.on("crash", () => { out = "CRASHED"; });
    try { await f(page, context); } catch (e) { out = /crash/i.test(e.message) ? "CRASHED" : `${out === "fine" ? "stuck" : out}: ${e.message.split("\n")[0].slice(0, 70)}`; }
    results.push(out); await browser.close();
  }
  console.log(`RESULT ${name}: ${results.join(" | ")}`);
};
{ const b = await webkit.launch(); console.log("RESULT engine", b.version()); await b.close(); }
for (const q of ["push", "push&url", "push&dialog", "push&top", "push&dialog&fill", "push&dialog&fill&top", "push&fill", "push&dialog&tall&top"]) await run(`small page [${q}]`, async (p) => {
  await p.goto(`http://localhost:4001/one?${q}`); if (q.includes("fill")) await p.fill("#a", "0.1"); await p.click("#o"); await p.waitForFunction(() => window.opened); await p.waitForTimeout(300); await p.goBack(); await p.waitForFunction(() => window.done); await p.waitForTimeout(200); await p.goto("http://localhost:4001/two"); await p.getByRole("heading", { name: "Two" }).waitFor();
});
const APP = "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
const begin = async (p) => { p.setDefaultTimeout(30_000); await p.goto(APP); await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByLabel("Password", { exact: true }).fill(PASSWORD); await p.getByLabel("Confirm password").fill(PASSWORD); await p.keyboard.press("Enter"); await p.getByText("Save your backup file").waitFor({ timeout: 60_000 }); await p.getByRole("link", { name: "Do this later" }).click(); await p.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 }); };
const end = async (p) => { p.setDefaultTimeout(12_000); await p.goto(`${APP}/settings`); await p.getByRole("heading", { name: "Settings" }).waitFor(); };
const toSend = (p) => p.getByRole("link", { name: "Send", exact: true }).click();
const open = async (p) => { await p.getByRole("button", { name: /Sending SOL/ }).click(); await p.getByRole("dialog").getByText("Solana").waitFor(); await p.waitForTimeout(300); };
const back = async (p) => { await p.goBack(); await p.getByRole("dialog").waitFor({ state: "detached" }); };
await run("the app: nothing typed, sheet, back, load", async (p) => { await begin(p); await toSend(p); await open(p); await back(p); await end(p); });
await run("the app: sheet, back, wait 5 s, load", async (p) => { await begin(p); await toSend(p); await open(p); await back(p); await p.waitForTimeout(5000); await end(p); });
await run("the app: sheet, back, back to home, load", async (p) => { await begin(p); await toSend(p); await open(p); await back(p); await p.goBack(); await p.getByRole("heading", { name: "Finish setting up" }).waitFor(); await end(p); });
await run("the app: sheet, back, Back button, Settings tab", async (p) => { await begin(p); await toSend(p); await open(p); await back(p); await p.getByRole("button", { name: "Back" }).click(); await p.getByRole("link", { name: "Settings" }).click(); await p.getByRole("heading", { name: "Settings" }).waitFor(); });
await run("the app: the same, then reload", async (p) => { await begin(p); await toSend(p); await open(p); await back(p); await p.getByRole("button", { name: "Back" }).click(); await p.getByRole("link", { name: "Settings" }).click(); await p.getByRole("heading", { name: "Settings" }).waitFor(); p.setDefaultTimeout(12_000); await p.reload(); await p.getByRole("heading", { name: "Settings" }).waitFor(); });
process.exit(0);
