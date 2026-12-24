/**
 * Runs beside every page, out of the page's reach, and carries messages between
 * it and background.js: a site's questions, and in Talon's own window, the
 * question that window was opened for and its owner's answer.
 */
(() => {
  const api = globalThis.browser ?? chrome, TALON = "https://quantum-wallet-green.vercel.app";
  const toPage = (message) => window.postMessage(message, location.origin);
  const toTalon = location.origin === TALON;

  window.addEventListener("message", async (e) => {
    // Only this page itself, not a frame in it or a window that opened it.
    if (e.source !== window || !e.data || typeof e.data !== "object" || typeof e.data.talon !== "string") return;
    const { talon, id, request, address, signature, error } = e.data;
    try {
      if (!toTalon && talon === "ask") {
        void api.runtime.sendMessage({ talon, id, request }).catch(() => {});
        toPage({ talon: "heard", id });
      }
      if (toTalon && talon === "hello") toPage({ talon: "here" });
      if (toTalon && talon === "ready") {
        const asked = await api.runtime.sendMessage({ talon });
        if (asked) toPage({ ...asked.request, talon: "request", id: asked.id, origin: asked.origin });
      }
      if (toTalon && talon === "answer") void api.runtime.sendMessage({ talon, id, address, signature, error }).catch(() => {});
    } catch {
      // The extension was updated or removed since this page opened. The page notices that nobody heard it.
    }
  });

  api.runtime.onMessage.addListener((message) => {
    // The tab may have moved on to another site since it asked.
    if (toTalon || message?.talon !== "answer" || message.origin !== location.origin) return;
    const { talon, id, address, signature, error } = message;
    toPage({ talon, id, address, signature, error });
  });
})();
