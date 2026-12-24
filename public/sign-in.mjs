/**
 * Signs people in to your site with Talon. Put this file on your server. It
 * needs nothing else: Node 20 or later, Bun, Deno or an edge function.
 *
 * Other wallets sign a message, which your site checks with ordinary keys.
 * Talon's key is Falcon-512, so Solana does the checking: Talon writes a short
 * note there, signed by the wallet, that moves nothing and costs the network
 * fee. The note doesn't name your site. Only your server, which knows the code
 * it asked with, can tell that the note was meant for it.
 *
 * 1. On your server, make a code for this visitor, and keep it in a cookie that
 *    scripts can't read:
 *
 *      const nonce = crypto.randomUUID();
 *      Set-Cookie: sign-in=<nonce>; HttpOnly; Secure; SameSite=Strict; Max-Age=600
 *
 * 2. In the page, find Talon in the wallet list (Wallet Standard), and ask:
 *
 *      const { signature } = await wallet.features["talon:signIn"].signIn({ nonce });
 *
 * 3. On your server again, check it with the code from the cookie. This gives
 *    the wallet's address, or throws:
 *
 *      const address = await checkSignIn({ signature, nonce, origin: "https://your.site" });
 *
 *    Then start a session of your own, and throw the code away. Always take the
 *    code from the cookie, never from the page's request, and write your origin
 *    here yourself: that is what keeps another site, or another visitor, from
 *    using someone's note.
 */
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", TALON = "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/**
 * What Talon writes when `address` signs in to `origin` with the code `nonce`.
 * @param {string} origin @param {string} address @param {string} nonce
 */
export async function noteFor(origin, address, nonce) {
  const bytes = new TextEncoder().encode(["talon-sign-in/v1", origin, address, nonce].join("\n"));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `Talon sign-in ${Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The address that signed in, or an error that says why not.
 * @param {{ signature: string, nonce: string, origin: string, rpc?: string, maxAge?: number }} asked
 *   `rpc` is a Solana node you trust. `maxAge` is how old the note may be, in seconds.
 * @returns {Promise<string>}
 */
export async function checkSignIn({ signature, nonce, origin, rpc = "https://api.devnet.solana.com", maxAge = 600 }) {
  if (typeof signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) throw new Error("That isn't a transaction.");
  if (typeof nonce !== "string" || nonce.length < 16) throw new Error("This sign-in has no code. Start again.");
  let tx = null;
  // A new transaction takes a moment to reach every node.
  for (let i = 0; i < 12 && !tx; i++) {
    if (i) await new Promise((done) => setTimeout(done, 1000));
    const response = await fetch(rpc, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }),
    }).catch(() => null);
    tx = response?.ok ? (await response.json().catch(() => null))?.result : null;
  }
  if (!tx) throw new Error("Solana doesn't know this transaction.");
  if (!tx.meta || tx.meta.err) throw new Error("This transaction failed.");
  if (!(tx.blockTime >= Date.now() / 1000 - maxAge)) throw new Error("This note is too old. Sign in again.");
  const { accountKeys, instructions } = tx.transaction.message;
  const keys = [...accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  for (const { index, instructions: inner } of tx.meta.innerInstructions ?? []) {
    if (keys[instructions[index].programIdIndex] !== TALON) continue;
    for (const ix of inner) {
      // Talon's program ran this one itself, for the wallet that signed. What a
      // program further down wrote doesn't count: those could be anyone's words.
      // The memo program refuses a note whose account didn't sign it.
      if (ix.stackHeight !== 2 || keys[ix.programIdIndex] !== MEMO || ix.accounts.length !== 1) continue;
      const address = keys[ix.accounts[0]];
      if (text(ix.data) === (await noteFor(origin, address, nonce))) return address;
    }
  }
  throw new Error("This note isn't for this sign-in.");
}

/** Base58, as Solana's nodes give an instruction's data, to words. */
function text(data) {
  const bytes = [];
  for (const letter of data) {
    let carry = ALPHABET.indexOf(letter);
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 255; carry >>= 8; }
    for (; carry > 0; carry >>= 8) bytes.push(carry & 255);
  }
  return new TextDecoder().decode(Uint8Array.from(bytes.reverse()));
}
