import { webkit, devices } from "playwright";
import { createServer } from "node:http";
const CSS = {
  has: "html:has(dialog[open]){overflow:hidden}",
  back: "dialog::backdrop{background:rgb(0 0 0/.65)}",
  anim: "dialog{animation:rise .2s ease-out}@keyframes rise{from{transform:translateY(48px);opacity:0}}",
  fixed: "dialog{position:fixed;inset:auto 0 0;margin:0 auto;width:100%;max-height:90dvh;overflow-y:auto}",
};
const html = (css, close) => `<!doctype html><meta name=viewport content="width=device-width"><style>${css.map((k) => CSS[k]).join("")}</style><h1>One</h1><div id=r></div><button id=o>Open</button><script>
o.onclick=()=>{const d=document.createElement("dialog");d.innerHTML="<p>Hello</p><button>Close</button>";r.append(d);d.showModal();d.querySelector("button").onclick=()=>{${close ? "d.close();" : ""}d.remove()}}</script>`;
createServer((q, a) => { const u = new URL(q.url, "http://x"); a.setHeader("content-type", "text/html"); a.end(u.pathname === "/two" ? "<!doctype html><h1>Two</h1>" : html((u.searchParams.get("css") ?? "").split(",").filter(Boolean), u.searchParams.has("close"))); }).listen(4001);
const SMALL = [["", 0], ["has", 0], ["back", 0], ["anim", 0], ["fixed", 0], ["has,back,anim,fixed", 0], ["has,back,anim,fixed", 1], ["has,back,fixed", 0], ["back,anim,fixed", 0], ["has,anim,fixed", 0], ["has,back,anim", 0]];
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
for (const [css, close] of SMALL) await run(`small page [${css || "no css"}] ${close ? "closed, then removed" : "removed while open"}`, async (p) => {
  await p.goto(`http://localhost:4001/?css=${css}${close ? "&close" : ""}`); await p.click("#o"); await p.waitForTimeout(400); await p.getByRole("button", { name: "Close" }).click(); await p.waitForTimeout(300); await p.goto("http://localhost:4001/two"); await p.getByRole("heading", { name: "Two" }).waitFor();
});
const APP = "http://localhost:3000", PASSWORD = "correct-horse-devnet-9";
for (const how of ["as it is", "close"]) await run(`the app, ${how === "close" ? "sheet closed before it goes" : how}`, async (p, c) => {
  await c.addInitScript((h) => { try { sessionStorage.setItem("hunt", h); } catch {} }, how); p.setDefaultTimeout(30_000);
  await p.goto(APP); await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByLabel("Password", { exact: true }).fill(PASSWORD); await p.getByLabel("Confirm password").fill(PASSWORD); await p.keyboard.press("Enter"); await p.getByText("Save your backup file").waitFor({ timeout: 60_000 });
  await p.getByRole("link", { name: "Do this later" }).click(); await p.getByRole("heading", { name: "Finish setting up" }).waitFor({ timeout: 90_000 });
  await p.getByRole("link", { name: "Send", exact: true }).click(); await p.getByLabel("Amount in SOL").fill("0.1");
  await p.getByRole("button", { name: /Sending SOL/ }).click(); await p.getByRole("dialog").getByText("Solana").waitFor(); await p.waitForTimeout(300); await p.goBack(); await p.getByRole("dialog").waitFor({ state: "detached" });
  p.setDefaultTimeout(15_000); await p.goto(`${APP}/settings`); await p.getByRole("heading", { name: "Settings" }).waitFor();
});
process.exit(0);
