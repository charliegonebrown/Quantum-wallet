// A site on the phone, made as most are: with Solana's kit for wallets on phones, and with the library
// under it for what the kit has no button for. connect.mjs says what to ask, and taps the button.
import { transact } from "@solana-mobile/mobile-wallet-adapter-protocol";
import { createDefaultAuthorizationCache, createDefaultChainSelector, registerMwa } from "@solana-mobile/wallet-standard-mobile";

// A site can say about itself whatever it likes.
const identity = { name: "Jupiter", uri: "https://jup.ag", icon: "favicon.ico" };
const found = [], api = { register: (...wallets) => { found.push(...wallets); return () => {}; } };
addEventListener("wallet-standard:register-wallet", (e) => e.detail(api));
registerMwa({ appIdentity: identity, authorizationCache: createDefaultAuthorizationCache(), chains: ["solana:devnet"], chainSelector: createDefaultChainSelector(), onWalletNotFound: async () => {} });

const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** Every session starts with who asks, and with the permission from before if there is one. */
const session = ({ token, chain = "solana:devnet", sign_in_payload }, then) => transact(async (wallet) => {
  const given = await wallet.authorize({ chain, identity, ...(token && { auth_token: token }), ...(sign_in_payload && { sign_in_payload }) });
  return { token: given.auth_token, key: given.accounts[0].address, ...(await then?.(wallet, given.accounts[0])) };
});
const uses = {
  // With the kit.
  connect: async () => { const { accounts } = await found[0].features["standard:connect"].connect(); return { address: accounts[0].address, can: Object.keys(found[0].features) }; },
  pay: async ({ payloads }) => { const [{ signature }] = await found[0].features["solana:signAndSendTransaction"].signAndSendTransaction({ account: found[0].accounts[0], chain: "solana:devnet", transaction: bytes(payloads[0]) }); return { signature: signature.length }; },
  disconnect: async () => { await found[0].features["standard:disconnect"].disconnect(); return {}; },
  // Without it.
  ask: (asked) => session(asked),
  send: (asked) => session(asked, async (wallet) => ({ signatures: (await wallet.signAndSendTransactions({ payloads: asked.payloads })).signatures })),
  message: (asked) => session(asked, async (wallet, account) => ({ signed: await wallet.signMessages({ addresses: [account.address], payloads: [btoa("Sign in to the test site")] }) })),
};
window.wallets = () => found.map((w) => w.name);
window.ask = (what, asked = {}) => {
  window.answer = undefined; window.left = undefined;
  const tapped = performance.now();
  addEventListener("blur", () => { window.left = Math.round(performance.now() - tapped); }, { once: true });
  uses[what](asked).then((a) => { window.answer = a; }, (e) => { window.answer = { error: e.message, code: e.code, signatures: e.data?.signatures }; });
};

// Chrome holds back a site's first word to an app until its visitor allows it. So does this, from hold() to release().
const Line = WebSocket; let held;
class Held extends EventTarget {
  constructor(...to) {
    super();
    held.then(() => {
      this.line = new Line(...to); this.line.binaryType = this.binaryType;
      for (const type of ["open", "message", "close", "error"]) this.line.addEventListener(type, (e) => this.dispatchEvent(new e.constructor(type, e)));
    });
  }
  get protocol() { return this.line?.protocol ?? ""; }
  get readyState() { return this.line?.readyState ?? 0; }
  send(data) { this.line.send(data); }
  close(...why) { this.line?.close(...why); }
}
window.hold = () => { window.WebSocket = Held; held = new Promise((r) => { window.release = () => { window.WebSocket = Line; r(); }; }); };
