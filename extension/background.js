/**
 * Opens Talon in a window of its own when a site asks for something, tells it
 * which site that is, and carries the answer back to that site alone. The wallet
 * and its key stay on Talon's site. Nothing here can see or use them.
 */
const api = globalThis.browser ?? chrome, TALON = "https://quantum-wallet-green.vercel.app";

/** Talon's open windows and what each was opened for, by tab. The browser keeps this: it stops the script when idle. */
const read = async () => (await api.storage.session.get("open")).open ?? {};
const write = (open) => api.storage.session.set({ open });
/** One thing at a time, so that nothing is written over. */
let turn = Promise.resolve();
const inTurn = (work) => (turn = turn.then(work).catch((e) => console.error(e)));

const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };
const tell = (site, origin, id, answer) => api.tabs.sendMessage(site, { talon: "answer", origin, id, ...answer }, { frameId: 0 }).catch(() => {});

/** A window the size of a phone, or a tab where there are no windows. */
async function show(url, near) {
  if (!api.windows?.create) return api.tabs.create({ url });
  const size = { url, type: "popup", width: 420, height: 780 };
  const beside = near === undefined ? null : await api.windows.get(near).catch(() => null);
  const at = beside?.width ? { left: Math.max(0, Math.round(beside.left + beside.width - 440)), top: Math.max(0, Math.round(beside.top + 60)) } : {};
  const opened = await api.windows.create({ ...size, ...at }).catch(() => api.windows.create(size));
  return opened.tabs[0];
}

async function ask({ id, request }, tab, origin) {
  if (typeof id !== "string" || typeof request !== "object" || request === null) return;
  const open = await read(), already = Object.keys(open).find((t) => open[t].site === tab.id);
  // One question at a time: a site can't bury its visitor in windows.
  if (already) {
    const talon = await api.tabs.get(Number(already)).catch(() => null);
    if (talon) {
      await api.windows?.update(talon.windowId, { focused: true });
      return tell(tab.id, origin, id, { error: "Talon is already open. Answer there first." });
    }
    delete open[already];
  }
  const talon = await show(`${TALON}/connect#extension`, tab.windowId);
  open[talon.id] = { id, origin, request, site: tab.id };
  await write(open);
}

async function answer(talon, { id, address, signature, error }) {
  const open = await read(), asked = open[talon];
  if (!asked || asked.id !== id) return;
  delete open[talon];
  await write(open);
  await tell(asked.site, asked.origin, id, { address, signature, error });
  // Where there are only tabs, back to the one that asked.
  if (!api.windows?.create) await api.tabs.update(asked.site, { active: true }).catch(() => {});
  setTimeout(() => api.tabs.remove(talon).catch(() => {}), 500);
}

api.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.tab || sender.frameId !== 0) return;
  // Where a message comes from is what the browser says, never what the message says.
  const origin = originOf(sender.url), talon = origin === TALON, { tab } = sender;
  if (message?.talon === "ask" && !talon) inTurn(() => ask(message, tab, origin));
  if (message?.talon === "answer" && talon) inTurn(() => answer(tab.id, message));
  if (message?.talon === "ready" && talon) {
    inTurn(async () => respond((await read())[tab.id] ?? null));
    return true;
  }
});

api.tabs.onRemoved.addListener((tab) => inTurn(async () => {
  const open = await read();
  // Talon's window was closed without an answer, or the site that asked is gone.
  if (open[tab]) {
    const { site, origin, id } = open[tab];
    delete open[tab];
    await write(open);
    return tell(site, origin, id, { error: "The Talon window was closed." });
  }
  const talon = Object.keys(open).find((t) => open[t].site === tab);
  if (!talon) return;
  delete open[talon];
  await write(open);
  await api.tabs.remove(Number(talon)).catch(() => {});
}));

api.action.onClicked.addListener((tab) => void show(TALON, tab?.windowId));
