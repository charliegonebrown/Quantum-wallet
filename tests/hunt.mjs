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
const APP = "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
const begin = async (p) => { p.setDefaultTimeout(30_000); await p.goto(APP); await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByLabel("Password", { exact: true }).fill(PASSWORD); await p.getByLabel("Confirm password").fill(PASSWORD); await p.keyboard.press("Enter"); await p.getByText("Save your backup file").waitFor({ timeout: 60_000 }); await p.getByRole("link", { name: "Do this later" }).click(); await p.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 }); };
const end = async (p) => { p.setDefaultTimeout(12_000); await p.goto(`${APP}/settings`); await p.getByRole("heading", { name: "Settings" }).waitFor(); };
const toSend = (p) => p.getByRole("link", { name: "Send", exact: true }).click();
const open = async (p) => { await p.getByRole("button", { name: /Sending SOL/ }).click(); await p.getByRole("dialog").getByText("Solana").waitFor(); await p.waitForTimeout(300); };
const back = async (p) => { await p.goBack(); await p.getByRole("dialog").waitFor({ state: "detached" }); };
const close = async (p) => { await p.getByRole("button", { name: "Close" }).click(); await p.getByRole("dialog").waitFor({ state: "detached" }); };
for (const flags of ["", "nohist", "div", "show", "never", "empty", "bare", "bare,empty", "nohist,div", "close,nohist"]) await run(`the app [${flags || "as it is"}]`, async (p, c) => {
  await c.addInitScript((h) => { try { sessionStorage.setItem("hunt", h); } catch {} }, flags);
  await begin(p); await toSend(p); await open(p); await close(p); await p.waitForTimeout(300);
  try { await end(p); } catch (e) { if (!globalThis.told) { globalThis.told = 1; const { execSync } = await import("node:child_process"); console.log(execSync("ps -eo pid,stat,pcpu,etimes,args --sort=-pcpu | head -8 | cut -c1-160").toString().split("\n").map((l) => "ENGINE " + l).join("\n")); } throw e; }
});
process.exit(0);
