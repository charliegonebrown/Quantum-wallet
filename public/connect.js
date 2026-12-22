/**
 * Talon Connect: put this on a site, and Talon shows up in its wallet list
 * (Wallet Standard, the way Phantom and Solflare do). Talon opens in a window
 * of its own, where the owner sees what the site asks and approves it there.
 * The site only ever learns the address and the transaction's signature.
 *
 *   <script src="https://quantum-wallet-green.vercel.app/connect.js"></script>
 *
 * Devnet only. Talon signs and sends; it doesn't sign messages the way
 * ordinary wallets do, because its key is Falcon, not Ed25519.
 */
(() => {
  const TALON = new URL(document.currentScript.src).origin;
  const CHAINS = ["solana:devnet"];
  const KEY = "talon-connect/address";
  const ICON = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjM2EzYTQxIi8+PHN0b3Agb2Zmc2V0PSIuNyIgc3RvcC1jb2xvcj0iIzFjMWMyMCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSI2NCIgaGVpZ2h0PSI2NCIgcng9IjE1IiBmaWxsPSJ1cmwoI2cpIi8+PGcgZmlsbD0iI2YyZjJmNSIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoNy40ODkgNy42ODUpIHNjYWxlKDAuNDkwMikiPjxwYXRoIGQ9Ik01MCAzMkM2MyAyOCA4MiAyMC41IDk3IDlDOTcuNSAyNy41IDg4IDM4LjggNzQgNDMuMkw2NS41IDQ2QzYyIDQ3LjIgNjAuNiA0OS40IDYwLjMgNTNDNjAuOCA2OSA1Ni41IDc5IDUwIDg5QzQzLjUgNzkgMzkuMiA2OSAzOS43IDUzQzM5LjQgNDkuNCAzOCA0Ny4yIDM0LjUgNDZMMjYgNDMuMkMxMiAzOC44IDIuNSAyNy41IDMgOUMxOCAyMC41IDM3IDI4IDUwIDMyWiIvPjxwYXRoIGQ9Ik02NS4wNSA1NS4wNkw4NC45MiA0OC4yMkExMi4yIDEyLjIgMCAxIDEgNjUuMDUgNTUuMDZaTTM0Ljk1IDU1LjA2TDE1LjA4IDQ4LjIyQTEyLjIgMTIuMiAwIDEgMCAzNC45NSA1NS4wNloiLz48L2c+PC9zdmc+";
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const decode = (text) => {
    const bytes = [];
    for (const ch of text) {
      let carry = A.indexOf(ch);
      if (carry < 0) throw new Error("Not base58");
      for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 255; carry >>= 8; }
      for (; carry; carry >>= 8) bytes.push(carry & 255);
    }
    for (const ch of text) { if (ch !== "1") break; bytes.push(0); }
    return Uint8Array.from(bytes.reverse());
  };
  const base64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

  /** Opens Talon, asks, and waits for its answer. */
  const ask = (request) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const win = window.open(TALON + "/connect", "talon-" + id, "popup,width=420,height=780");
    if (!win) return reject(new Error("Allow pop-ups for this site to use Talon."));
    let asked = false;
    const done = () => { clearInterval(timer); removeEventListener("message", heard); };
    const heard = (e) => {
      if (e.origin !== TALON || e.source !== win || !e.data || typeof e.data !== "object") return;
      if (e.data.talon === "ready" && !asked) { asked = true; win.postMessage({ talon: "request", id, ...request }, TALON); }
      if (e.data.talon === "answer" && e.data.id === id) {
        done();
        if (e.data.error === "not-connected") { setAccounts(null); reject(new Error("Talon isn't connected to this site any more. Connect again.")); }
        else if (e.data.error) reject(new Error(e.data.error));
        else resolve(e.data);
      }
    };
    const timer = setInterval(() => { if (win.closed) { done(); reject(new Error("The Talon window was closed.")); } }, 400);
    addEventListener("message", heard);
  });

  let accounts = [];
  const changed = new Set();
  const setAccounts = (address) => {
    accounts = address ? [{ address, publicKey: decode(address), chains: CHAINS, features: ["solana:signAndSendTransaction"] }] : [];
    try { address ? localStorage.setItem(KEY, address) : localStorage.removeItem(KEY); } catch {}
    changed.forEach((f) => f({ accounts: wallet.accounts }));
  };

  const wallet = {
    version: "1.0.0",
    name: "Talon",
    icon: ICON,
    chains: CHAINS,
    get accounts() { return accounts.slice(); },
    features: {
      "standard:connect": {
        version: "1.0.0",
        connect: async ({ silent } = {}) => {
          if (!accounts.length) {
            let saved = null;
            try { saved = localStorage.getItem(KEY); } catch {}
            if (saved) setAccounts(saved);
            else if (!silent) setAccounts((await ask({ type: "connect" })).address);
          }
          return { accounts: wallet.accounts };
        },
      },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => setAccounts(null) },
      "standard:events": {
        version: "1.0.0",
        on: (event, listener) => { if (event !== "change") return () => {}; changed.add(listener); return () => changed.delete(listener); },
      },
      "solana:signAndSendTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signAndSendTransaction: async (...inputs) => {
          const out = [];
          for (const input of inputs) {
            if (input.chain && input.chain !== "solana:devnet") throw new Error("Talon is on devnet only.");
            if (!accounts.length || input.account?.address !== accounts[0].address) throw new Error("Connect Talon first.");
            const answer = await ask({ type: "send", address: input.account.address, transaction: base64(input.transaction) });
            out.push({ signature: decode(answer.signature) });
          }
          return out;
        },
      },
    },
  };

  const register = ({ register }) => register(wallet);
  try { dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register })); } catch {}
  addEventListener("wallet-standard:app-ready", ({ detail }) => register(detail));
})();
