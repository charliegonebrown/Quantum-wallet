import { webkit, devices } from "playwright";
const APP = "http://localhost:3000";
const wallet = process.env.W;
/** One way of getting to a full page load. Says whether the page survived it. */
const run = async (name, options, act) => {
  const browser = await webkit.launch(), context = await browser.newContext({ ...devices["iPhone 14"], ...options }), page = await context.newPage();
  let out = "fine";
  page.on("crash", () => { out = "CRASHED"; });
  try {
    await page.goto(APP); await page.getByRole("link", { name: "Create wallet" }).waitFor();
    await page.waitForTimeout(1500); await act(page);
  } catch (e) { out += ` (${e.message.split("\n")[0].slice(0, 110)})`; }
  console.log(`${out.padEnd(10)} ${name}`);
  await browser.close();
};
for (const sw of ["allow", "block"]) {
  const o = { serviceWorkers: sw };
  await run(`[worker ${sw}] load, load again`, o, async (p) => { await p.goto(`${APP}/settings/network`); await p.getByText("Status").waitFor(); });
  await run(`[worker ${sw}] link, load`, o, async (p) => { await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByText("Choose a password").waitFor(); await p.goto(`${APP}/settings/network`); await p.getByText("Status").waitFor(); });
  await run(`[worker ${sw}] link, back, load`, o, async (p) => { await p.getByRole("link", { name: "Create wallet" }).click(); await p.getByText("Choose a password").waitFor(); await p.goBack(); await p.getByRole("link", { name: "Create wallet" }).waitFor(); await p.goto(`${APP}/settings/network`); await p.getByText("Status").waitFor(); });
  await run(`[worker ${sw}] a step, back, load`, o, async (p) => { await p.evaluate(() => { history.pushState({ ...history.state, talon: "x" }, ""); }); await p.goBack(); await p.waitForTimeout(300); await p.goto(`${APP}/settings/network`); await p.getByText("Status").waitFor(); });
  await run(`[worker ${sw}] a step, back, reload`, o, async (p) => { await p.evaluate(() => { history.pushState({ ...history.state, talon: "x" }, ""); }); await p.goBack(); await p.waitForTimeout(300); await p.reload(); await p.getByRole("link", { name: "Create wallet" }).waitFor(); });
}
// The same on a page with nothing of ours in it.
for (const back of [false, true]) await run(`[blank page] push${back ? ", back" : ""}, load`, { serviceWorkers: "block" }, async (p) => { await p.goto(`${APP}/nft-test.json`); await p.evaluate(() => history.pushState({ a: 1 }, "")); if (back) await p.goBack(); await p.goto(`${APP}/icon-192.png`); });
process.exit(0);
