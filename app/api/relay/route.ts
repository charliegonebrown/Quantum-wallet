/**
 * Pays the network fee for a Falcon account. It can refuse to send, and no
 * more: the Falcon signature covers every instruction, so the receiver, the
 * amount and the expiry. Someone else may pay for the same transaction: it
 * does the same thing, once.
 *
 * It takes a few values, never instructions, and builds the transaction
 * itself, so nobody can have its key sign anything else.
 */
import { Connection, Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { ACCOUNT_SIZE, PROGRAM_ID, VALID_SLOTS, falconAccount, isAddress, prepareTransfer, repay, transferInstructions } from "@/lib/account";
import { fromBase58, fromBase64, toBase64 } from "@/lib/encoding";
import { Spent, free, mayGo } from "@/lib/budget";
import { LIGHTHOUSE, readConditions } from "@/lib/expect";
import { GUARD, GUARD_ERRORS, readVault } from "@/lib/guard";
import { RPC_URL } from "@/lib/rpc";
import { MEMOS, isSignIn, signInsIn } from "@/lib/sign-in";
import { TOKEN_ACCOUNT_SIZE, tokenAccount } from "@/lib/token";
import { Wont, changesOf, hasMoved, prepareApp, reached, readAppIxs, readLimits, type AppChanges } from "@/lib/app-tx";
import { isFree, prepareVault, program, readOp } from "@/lib/vault-ops";
import { createV1Transaction } from "@/lib/vector/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const connection = new Connection(RPC_URL, "confirmed");

class Refused extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * The fee keys: RELAYER_KEY, and RELAYER_KEY_BACKUP if it is set, a separate
 * wallet. The backup takes over when the first runs low, so one drained or
 * empty key doesn't stop sending.
 */
let payers: Promise<Keypair[]> | undefined;
function feeKeys() {
  payers ??= (async () => {
    const read = async (name: string) => {
      try {
        const text = process.env[name]!.trim();
        const secret = text.startsWith("[") ? Uint8Array.from(JSON.parse(text)) : fromBase58(text);
        if (secret.length !== 64) throw new Error();
        return await Keypair.fromSeed(secret.slice(0, 32));
      } catch {
        // No detail: the original error could quote the key.
        payers = undefined;
        throw new Refused(`The relayer isn't set up: ${name} is missing or isn't a private key.`, 503);
      }
    };
    return [await read("RELAYER_KEY"), ...(process.env.RELAYER_KEY_BACKUP?.trim() ? [await read("RELAYER_KEY_BACKUP")] : [])];
  })();
  return payers;
}
const LOW = 50_000_000; // 0.05 SOL: about 10,000 transactions' fees.
let chosen: { key: Keypair; at: number } | undefined;
/** The key to pay with now: the first with enough SOL, else the fullest. */
async function current() {
  const keys = await feeKeys();
  if (keys.length === 1) return keys[0];
  if (chosen && Date.now() - chosen.at < 30_000) return chosen.key;
  const balance = async (k: Keypair) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return Number(await connection.getBalance(k.publicKey)); } catch { await new Promise((r) => setTimeout(r, 500 * (attempt + 1))); }
    }
    return -1;
  };
  const balances = await Promise.all(keys.map(balance));
  // A key known to have enough; else one devnet didn't answer for, which may; else the fullest.
  // An unanswered balance isn't remembered: next time it is asked again.
  const good = balances.findIndex((b) => b >= LOW), unknown = balances.indexOf(-1);
  const key = keys[good >= 0 ? good : unknown >= 0 ? unknown : balances.indexOf(Math.max(...balances))];
  if (unknown < 0) chosen = { key, at: Date.now() };
  return key;
}
/** The key a request was signed for, which must be one of ours; or the current one. */
async function relayer(feePayer?: unknown) {
  if (feePayer === undefined) return current();
  const key = (await feeKeys()).find((k) => k.publicKey.toBase58() === feePayer);
  if (!key) throw new Refused("Talon's fee payer changed. Review it again.");
  return key;
}

/** Per server instance, so a brake and not a wall. The balance is what can be lost. */
const calls = new Map<string, number[]>();
function limit(request: Request, action: string, most: number) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "?";
  const now = Date.now();
  if (calls.size > 5000) calls.clear();
  const recent = (calls.get(`${action}/${ip}`) ?? []).filter((time) => now - time < 3_600_000);
  if (recent.length >= most) throw new Refused("Too many requests. Try again in an hour.", 429);
  calls.set(`${action}/${ip}`, [...recent, now]);
}

/** Before something is sent that repays its fee: too many of those that failed have cost the relayer theirs. */
async function afford(key: Keypair, site = false) {
  const may = await mayGo(key.publicKey);
  if (may === "nothing") throw new Refused("Talon can't send anything right now. Try again later. Nothing left your wallet.", 429);
  if (may === "payments" && site) throw new Refused("Talon can't send anything for sites right now. Try again in an hour. Your own payments still work.", 429);
}

/**
 * Most transactions repay their own fee. Two kinds can't, and the relayer pays:
 *
 * - Turning a wallet on, and finishing what has waited in a vault. These share
 *   one budget per hour, over all servers, that Solana keeps (lib/budget.ts).
 * - Steps in an emergency, signed with a vault's recovery key, which holds no
 *   SOL (isFree). They have no budget, because someone else could use it up.
 *   They need none: each undoes something that its vault's owner paid for, so
 *   nobody can make the relayer spend more here than they spend themselves.
 *   The same one sent many times at once doesn't count (once).
 */
async function sendFree(instructions: TransactionInstruction[]) {
  const key = await current();
  try {
    return await send(await free(key.publicKey, instructions), key);
  } catch (e) {
    if (e instanceof Spent) throw new Refused("Talon's free actions are busy right now. Try again in an hour.", 429);
    throw e;
  }
}

/** What has just gone out, by who signed it and the nonce that it used up. Only one of each can go through, and Solana tells the next one so after a moment. */
const going = new Map<string, { digest: string; signature: Promise<string> }>();
function once(id: string, digest: string, work: () => Promise<string>) {
  const other = going.get(id);
  if (other && other.digest !== digest) throw new Refused("Another step is on its way. Try again in a moment.", 429);
  if (other) return other.signature;
  const signature = work(), end = () => void going.delete(id);
  going.set(id, { digest, signature });
  signature.then(() => setTimeout(end, 5_000), end);
  return signature;
}

/** For a page from before an update, which asks for what there was then. */
const outdated = () => new Refused("Talon was updated meanwhile. Close this, reload the site, and try again.");

/** A request, before anything in it is trusted: every field is read through `text` or checked by type. */
type Body = { readonly [field: string]: unknown };
const isBody = (value: unknown): value is Body => typeof value === "object" && value !== null && !Array.isArray(value);
const DIGITS = /^\d{1,19}$/;
function text(body: Body, field: string, pattern?: RegExp): string {
  const value = body[field];
  if (typeof value !== "string" || value.length > 2_000 || (pattern && !pattern.test(value))) throw new Refused(`Bad ${field}.`);
  return value;
}
function address(body: Body, field: string): string {
  const value = text(body, field);
  if (!isAddress(value)) throw new Refused(`Bad ${field}.`);
  return value;
}

async function send(instructions: TransactionInstruction[], key: Keypair) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: key.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([key]);
  return connection.sendTransaction(tx);
}

/** In plain text. Solana's answers have numbers that JSON doesn't know. */
const plain = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}` : v));
const failed = ({ err, logs }: { err: unknown; logs: string[] | null }) => Object.assign(new Error(`simulation failed: ${plain(err)}`), { logs: logs ?? [] });

/**
 * What a transfer would change, from Solana itself. Nobody has signed it: Solana
 * simulates it as if they had. So nobody can send it either, not even the node
 * that is asked, while its owner hasn't made up their mind.
 */
async function simulate(key: Keypair, instructions: TransactionInstruction[], watch: { who: "you" | "them"; wallet: PublicKey; token?: PublicKey }[]) {
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: key.publicKey, instructions, recentBlockhash: blockhash });
  const addresses = watch.flatMap((w) => (w.token ? [w.wallet, w.token] : [w.wallet]));
  const [before, { value }] = await Promise.all([
    connection.getMultipleAccountsInfo(addresses, "confirmed"),
    connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed", accounts: { encoding: "base64", addresses: addresses.map(String) } }),
  ]);
  if (value.err) throw failed(value);
  const units = (data?: Uint8Array | null) => (data && data.length >= 72 ? Buffer.from(data).readBigUInt64LE(64) : 0n);
  let i = 0;
  return watch.map(({ who, token }) => {
    const at = i++, wallet = { before: BigInt(before[at]?.lamports ?? 0), after: BigInt(value.accounts?.[at]?.lamports ?? 0) };
    const change: { who: string; lamports: string; units?: string } = { who, lamports: String(wallet.after - wallet.before) };
    if (token) {
      const t = i++, after = value.accounts?.[t];
      change.units = String(units(after ? Buffer.from(after.data[0], "base64") : null) - units(before[t]?.data));
    }
    return change;
  });
}

/**
 * What an app's transaction would do to this wallet: SOL, tokens, and anything
 * that hands control away. Solana simulates it as if the wallet had signed it.
 * It hasn't, so this can't be sent.
 */
async function appChanges(key: Keypair, instructions: TransactionInstruction[], account: ReturnType<typeof falconAccount>): Promise<AppChanges> {
  const feePayer = key.publicKey.toBase58(), built = [repay(account, feePayer), ...instructions], watch = reached(built, account, feePayer);
  const [{ blockhash }, wallet, token, { value: before, context }] = await Promise.all([
    connection.getLatestBlockhash(),
    connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE),
    connection.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE),
    connection.getMultipleAccountsInfoAndContext(watch.map((a) => new PublicKey(a)), "confirmed"),
  ]);
  const tx = createV1Transaction({ feePayer: key.publicKey, instructions: built, recentBlockhash: blockhash });
  // From the same block as what was read, or a later one.
  const { value } = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed", minContextSlot: context.slot, accounts: { encoding: "base64", addresses: watch } });
  if (value.err) throw failed(value);
  if (before.length !== watch.length || value.accounts?.length !== watch.length) throw new Refused("Solana didn't say what this does to every account. Try again.", 502);
  // A program that a site brought along could write a note with the wallet's signature. The browser checks only the ones it can see.
  const seen = instructions.filter((ix) => MEMOS.has(ix.programId.toBase58()) && isSignIn(new TextDecoder().decode(ix.data))).length;
  if (signInsIn(value.logs ?? []) > seen) throw new Refused("Talon won't sign this. A program in it writes a sign-in note.");
  const watched = watch.map((address, i) => {
    const b = before[i], a = value.accounts![i];
    return {
      address,
      before: b && { lamports: BigInt(b.lamports), owner: b.owner.toBase58(), data: b.data },
      after: a && { lamports: BigInt(a.lamports), owner: a.owner, data: Buffer.from(a.data[0], "base64") },
    };
  });
  try {
    return await changesOf(watched, instructions, account, { wallet: BigInt(wallet), token: BigInt(token) }, (mints) => connection.getMultipleAccountsInfo(mints.map((m) => new PublicKey(m)), "confirmed"));
  } catch (e) {
    throw e instanceof Wont ? new Refused(e.message) : e;
  }
}

/** The instructions that another app wrote. Checked here as in the browser. */
function appIxs(body: Body, publicKey: Uint8Array, key: Keypair) {
  try {
    return readAppIxs(body.instructions, publicKey, key.publicKey.toBase58());
  } catch (e) {
    throw new Refused((e as Error).message);
  }
}
async function look(body: Body, request: Request) {
  const publicKey = fromBase64(body.publicKey, 897), key = await relayer(body.feePayer);
  const instructions = appIxs(body, publicKey, key);
  limit(request, "preview", 120);
  try {
    return { changes: await appChanges(key, instructions, falconAccount(publicKey)) };
  } catch (e) {
    if (e instanceof Refused || !/simulation|instruction|custom program/i.test(String((e as Error)?.message))) throw e;
    throw new Refused("Solana says that this transaction would fail, so there is nothing to approve. Ask for it again on the site.");
  }
}
/** A transaction another app wrote, signed for by Falcon, with what it may do to the wallet. */
async function appTx(body: Body, request: Request) {
  const publicKey = fromBase64(body.publicKey, 897);
  const [key, validUntil] = await Promise.all([relayer(body.feePayer), expiry(body.validUntil)]);
  const instructions = appIxs(body, publicKey, key);
  let limits;
  const stock = body.stock;
  try { limits = readLimits(body.limits); } catch {}
  if (!limits || (stock !== null && !isBody(stock))) throw outdated();
  const feePayer = key.publicKey.toBase58(), account = falconAccount(publicKey), prepared = prepareApp({ publicKey, nonce: fromBase64(body.nonce, 32), validUntil, feePayer, instructions, limits });
  const built = prepared.finish([verified(body.falconSignature, prepared.messages[0], publicKey)]);
  limit(request, "app", 60);
  await afford(key, true);
  // Talon's own notes are sent without having been looked at. They touch nothing.
  const reach = stock ? reached(instructions, account, feePayer) : [], now = stock ? await connection.getMultipleAccountsInfo(reach.map((a) => new PublicKey(a)), "confirmed") : [];
  if (stock && hasMoved(reach.map((address, i) => ({ address, state: now[i] && { lamports: BigInt(now[i].lamports), owner: now[i].owner.toBase58(), data: now[i].data } })), account, stock)) throw new Refused("Something in your wallet has just changed, so nothing was sent. Try again.");
  try {
    return { signature: await send(built, key) };
  } catch (e) {
    if (!/simulation|instruction|custom program/i.test(String((e as Error)?.message))) throw e;
    console.error("relay:", String((e as Error).message).slice(0, 500));
    throw new Refused("Solana refused this, so nothing was sent. It may no longer do what you saw. Ask for it again on the site.");
  }
}

async function activate(body: Body, request: Request) {
  const account = falconAccount(fromBase64(body.publicKey, 897));
  const info = await connection.getAccountInfo(account.address);
  if (info?.owner.equals(PROGRAM_ID)) return { signature: null };
  // The program takes the deposit from what the address holds, and only a
  // shortfall from the payer. With no shortfall there is nothing to farm by
  // opening accounts here and closing them.
  const deposit = Number(await connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE));
  if (Number(info?.lamports ?? 0) < deposit) {
    throw new Refused(`Receive at least ${deposit / 1e9} SOL first. Solana keeps it as this wallet's deposit.`);
  }
  limit(request, "activate", 10);
  return { signature: await sendFree(account.initialize((await current()).publicKey)) };
}

async function expiry(text: unknown) {
  if (typeof text !== "string" || !/^\d{1,19}$/.test(text)) throw new Refused("Bad expiry.");
  const validUntil = BigInt(text), slot = BigInt(await connection.getSlot());
  if (validUntil < slot) throw new Refused("This request expired. Review it again.");
  // Nodes differ by a few slots.
  if (validUntil > slot + BigInt(VALID_SLOTS + 150)) throw new Refused("The expiry is too far away.");
  return validUntil;
}

/** The chain checks signatures too. Checking first saves the fee. */
function verified(text: unknown, message: Uint8Array, publicKey: Uint8Array) {
  if (typeof text !== "string" || text.length > 888) throw new Refused("Bad signature.");
  let signature = new Uint8Array(), valid = false;
  try {
    signature = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    valid = falcon.verify(signature, message, publicKey);
  } catch {}
  if (!valid) throw new Refused("The Falcon signature doesn't match this transfer.");
  return signature;
}

async function vaultOp(body: Body, request: Request) {
  const op = readOp(body.op);
  // What a step rests on is signed with it (lib/expect.ts).
  if (body.given === undefined) throw outdated();
  const conditions = readConditions(body.given);
  const given = body.signers;
  if (!Array.isArray(given) || given.length < 1 || given.length > 2 || !given.every(isBody)) throw new Refused("Bad request.");
  const signers = given.map((s) => ({ publicKey: fromBase64(s.publicKey, 897), nonce: fromBase64(s.nonce, 32) }));
  const [key, validUntil] = await Promise.all([relayer(body.feePayer), expiry(body.validUntil)]);
  const prepared = prepareVault(op, signers, validUntil, key.publicKey.toBase58(), conditions);
  const signatures = prepared.messages.map((message, i) => verified(given[i].falconSignature, message, signers[i].publicKey));
  limit(request, "vault", 60);
  // Freezing what is frozen would change nothing, for a fee that is ours.
  if (op.type === "freeze" && op.frozen) {
    const vault = await connection.getAccountInfo(new PublicKey(op.vault));
    if (vault?.owner.equals(GUARD) && readVault(vault.data).frozen) throw new Refused("The vault is frozen already.");
  }
  const go = () => send(prepared.finish(signatures), key);
  // An emergency waits for nothing.
  if (isFree(op)) return { signature: await once(signers.map((s) => `${falconAccount(s.publicKey).address}/${toBase64(s.nonce)}`).join(), toBase64(prepared.digest), go) };
  await afford(key);
  return { signature: await go() };
}

/** What has waited needs no signature: its owner signed when they asked. */
async function vaultExecute(body: Body, request: Request) {
  const vault = new PublicKey(address(body, "vault")), to = new PublicKey(address(body, "to")), id = BigInt(text(body, "id", DIGITS));
  let instructions = [program.execute(vault, to, id)];
  if (body.token !== undefined) {
    if (!isBody(body.token) || typeof body.token.moves !== "boolean") throw new Refused("Bad token.");
    const mint = new PublicKey(address(body.token, "mint")), owner = new PublicKey(address(body.token, "owner"));
    // The last of a token gives back the rent of what held it.
    instructions = body.token.moves ? [program.executeToken(vault, mint, id, to), program.tidyToken(vault, mint, owner)] : [program.executeToken(vault, mint, id)];
  }
  limit(request, "vault", 60);
  return { signature: await sendFree(instructions) };
}

/** What to send, and to whom. */
function transferIn(body: Body) {
  const to = address(body, "to"), lamports = BigInt(text(body, "lamports", DIGITS));
  if (body.token === undefined) return { to, lamports };
  if (!isBody(body.token)) throw new Refused("Bad token.");
  const { mint, decimals, rent } = body.token;
  if (typeof mint !== "string" || !isAddress(mint)) throw new Refused("Bad token.");
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Refused("Bad token.");
  if (typeof rent !== "string" || !/^\d{1,12}$/.test(rent)) throw new Refused("Bad token.");
  return { to, lamports, token: { mint, decimals, rent: BigInt(rent) } };
}
/** What a transfer would do, for its owner to read before they sign it. */
async function check(body: Body, request: Request) {
  const asked = transferIn(body), account = falconAccount(fromBase64(body.publicKey, 897)), key = await relayer(body.feePayer);
  limit(request, "preview", 120);
  const you = account.address, them = new PublicKey(asked.to), mint = asked.token && new PublicKey(asked.token.mint);
  return {
    changes: await simulate(key, [repay(account, key.publicKey.toBase58()), ...transferInstructions(account, asked)], [
      { who: "you", wallet: you, token: mint && tokenAccount(you, mint) },
      { who: "them", wallet: them, token: mint && tokenAccount(them, mint) },
    ]),
  };
}
async function transfer(body: Body, request: Request) {
  // Such a page only wants to know what this would do, and has it signed for that already.
  if (body.preview !== undefined) throw outdated();
  const asked = transferIn(body), publicKey = fromBase64(body.publicKey, 897);
  const [key, validUntil] = await Promise.all([relayer(body.feePayer), expiry(body.validUntil)]);
  const prepared = prepareTransfer({ ...asked, publicKey, nonce: fromBase64(body.nonce, 32), validUntil, feePayer: key.publicKey.toBase58(), given: readConditions(body.given ?? []) });
  const signature = verified(body.falconSignature, prepared.messages[0], publicKey);
  limit(request, "send", 60);
  await afford(key);
  return { signature: await send(prepared.finish([signature]), key) };
}

const respond = async (work: () => Promise<object>) => {
  try {
    return Response.json(await work(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
    const message = String((error as Error)?.message ?? error);
    console.error("relay:", message.slice(0, 500));
    // Our vault program says which rule it was. A program it called may have failed first, with numbers of its own.
    const logs = [message, ...((error as any)?.logs ?? (error as any)?.transactionLogs ?? []), plain((error as any)?.cause ?? (error as any)?.context ?? {})].join(" ");
    const rule = /Program (\w+) failed: custom program error: 0x([0-9a-f]+)/.exec(logs);
    if (rule?.[1] === LIGHTHOUSE.toBase58()) return Response.json({ error: "Solana says otherwise: something you were shown here isn't so, or has just changed. Nothing was done. Reload, and look again." }, { status: 400 });
    if (rule?.[1] === GUARD.toBase58() && GUARD_ERRORS[parseInt(rule[2], 16)]) return Response.json({ error: GUARD_ERRORS[parseInt(rule[2], 16)] }, { status: 400 });
    if (/simulation|instruction|custom program/i.test(message)) {
      return Response.json({ error: "Solana refused this transaction. Review it again." }, { status: 400 });
    }
    return Response.json({ error: "Couldn't reach Solana. Try again shortly." }, { status: 502 });
  }
};

export const GET = () => respond(async () => ({ payer: (await current()).publicKey.toBase58() }));

export const POST = (request: Request) =>
  respond(async () => {
    // Other websites can't make their visitors spend this relayer.
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new Refused("Send JSON.", 415);
    limit(request, "any", 300);
    const raw = await request.text();
    if (raw.length > 12_000) throw new Refused("Too large.", 413);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new Refused("Not JSON.");
    }
    if (!isBody(body)) throw new Refused("Bad request.");
    try {
      if (body.action === "activate") return await activate(body, request);
      if (body.action === "check") return await check(body, request);
      if (body.action === "send") return await transfer(body, request);
      if (body.action === "vault") return await vaultOp(body, request);
      if (body.action === "look") return await look(body, request);
      if (body.action === "app") return await appTx(body, request);
      if (body.action === "vault-execute") return await vaultExecute(body, request);
    } catch (error) {
      if (/^Bad (encoding|length|operation)$|Not a Falcon-512/.test((error as Error).message)) throw new Refused("Bad request.");
      throw error;
    }
    throw new Refused("Unknown action.");
  });
