const screen = () => { try { adb("shell", "uiautomator dump /sdcard/u.xml"); return adb("shell", "cat /sdcard/u.xml"); } catch (e) { return ""; } };
const labels = (xml) => [...xml.matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).filter((t) => t.length < 160);
const tapOn = (xml, re) => { for (const m of xml.matchAll(/ text="([^"]*)"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) if (re.test(m[1])) { adb("shell", `input tap ${(+m[2] + +m[4]) >> 1} ${(+m[3] + +m[5]) >> 1}`); return m[1]; } };
try {
  visit(`${APP}/create`);
  const home = await pageAt(`${APP}/create`, 90);
  if (!(await home.run('!!localStorage.getItem("quantum-wallet/v1")'))) { await home.type(PASSWORD); await home.type(PASSWORD, 1); await home.press("Create wallet"); await home.says("Save your backup file"); }
  adb("shell", "am start -W -n io.github.charliegonebrown.talon/com.google.androidbrowserhelper.trusted.LauncherActivity"); await sleep(8000);
  const url = "https://anza-xyz.github.io/wallet-adapter/example/";
  visit(url); const page = await pageAt(url, 90); await page.says("Select Wallet", 60);
  await page.run(`addEventListener("blur", () => { window.left = Date.now(); }); 0`);
  await sleep(3000); if (tapOn(screen(), /^No thanks$/)) await sleep(1500);
  await page.press("Select Wallet"); await sleep(3000); await shot("r1-list");
  console.log("tapped", tapOn(screen(), /^Mobile Wallet Adapter/)); await sleep(1500); await shot("r2-picked");
  // What the phone shows from here on, and what its owner would do about it.
  for (let i = 0; i < 34; i++) {
    const talon = (await pages()).find((p) => p.url.startsWith(`${APP}/connect`)), said = talon ? await (await speakTo(talon)).words().catch(() => "?") : "";
    const xml = screen(), texts = labels(xml); console.log("screen", i, front().split(".").pop(), "talon:", said.slice(0, 60), "| shown:", JSON.stringify(texts.filter((t) => !/^(Select your wallet|Wallet Adapter Example)$/.test(t)).slice(0, 14)));
    if (i % 4 === 0) await shot(`r3-${i}`);
    if (/wants to connect/.test(said)) break;
    if (/Nothing has come through/.test(said)) { await (await pageAt(`${APP}/connect`)).press("Go back").catch(() => {}); console.log("went back"); await sleep(2500); continue; }
    const tapped = tapOn(xml, /^(Mobile Wallet Adapter.*|Allow|Got it|No thanks)$/i);
    if (tapped) console.log("tapped", tapped);
    else if (i > 5 && front().endsWith(".ChromeTabbedActivity")) {
      const pressed = await page.run(`(() => { const all = [...document.querySelectorAll("button")].filter((b) => b.offsetParent && !b.disabled); const b = all.find((b) => /^Mobile Wallet Adapter/.test(b.innerText.trim())) ?? all.find((b) => /^Connect$/i.test(b.innerText.trim())) ?? all.find((b) => /^(Select Wallet)$/i.test(b.innerText.trim())); b?.click(); return (b?.innerText ?? "nothing") + " of " + all.map((b) => b.innerText.trim()).join("/").slice(0, 200); })()`);
      console.log("pressed", pressed);
    }
    await sleep(2500);
  }
  const talon = await talonSays("This site wants to connect"); await shot("r4-talon"); console.log("Talon:", (await talon.words()).slice(0, 300));
  await talon.press("Connect");
  await until("the way back", async () => front().endsWith(".ChromeTabbedActivity"), 20); await sleep(3000); await shot("r5-back");
  console.log("site:", (await page.words()).slice(0, 700));
} catch (e) {
  console.log("FAILED", e.message.slice(0, 1500), "in front:", front()); await shot("r-failed").catch(() => {});
  console.log(JSON.stringify(labels(screen()).slice(0, 40)));
  for (const { url } of await pages().catch(() => [])) console.log("page", url);
  process.exitCode = 1;
}
process.exit();
