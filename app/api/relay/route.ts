/**
 * Pays the network fee for a Falcon account. It can refuse to send, and no
 * more: the Falcon signature covers every instruction, so the receiver, the
 * amount and the expiry. Someone else may pay for the same transaction: it
 * does the same thing, once.
 *
 * It takes a few values, never instructions, and builds the transaction
 * itself, so nobody can have its key sign anything else.
 */
import { Connection, Keypair, type TransactionInstruction } from "@solana/web3.js";
import { falcon512 as falcon } from "@noble/post-quantum/falcon.js";
import { ACCOUNT_SIZE, PROGRAM_ID, VALID_SLOTS, falconAccount, isAddress, prepareTransfer } from "@/lib/account";
import { fromBase64 } from "@/lib/encoding";
import { createV1Transaction } from "@/lib/vector/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const connection = new Connection("https://api.devnet.solana.com", "confirmed");

class Refused extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) throw new Error("not base58");
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    for (; carry > 0; carry >>= 8) bytes.push(carry & 0xff);
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

let payer: Promise<Keypair> | undefined;
function relayer() {
  payer ??= (async () => {
    try {
      const text = process.env.RELAYER_KEY!.trim();
      const secret = text.startsWith("[") ? Uint8Array.from(JSON.parse(text)) : base58(text);
      if (secret.length !== 64) throw new Error();
      return await Keypair.fromSeed(secret.slice(0, 32));
    } catch {
      // No detail: the original error could quote the key.
      payer = undefined;
      throw new Refused("The relayer isn't set up: RELAYER_KEY is missing or isn't a private key.", 503);
    }
  })();
  return payer;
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

async function send(instructions: TransactionInstruction[]) {
  const key = await relayer();
  const { blockhash } = await connection.getLatestBlockhash();
  const tx = createV1Transaction({ feePayer: key.publicKey, instructions, recentBlockhash: blockhash });
  await tx.sign([key]);
  return connection.sendTransaction(tx);
}

async function activate(body: any, request: Request) {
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
  return { signature: await send(account.initialize((await relayer()).publicKey)) };
}

async function transfer(body: any, request: Request) {
  if (typeof body.to !== "string" || !isAddress(body.to)) throw new Refused("Bad receiver.");
  if (!/^\d{1,19}$/.test(body.lamports) || !/^\d{1,19}$/.test(body.validUntil)) throw new Refused("Bad amount.");
  let token;
  if (body.token !== undefined) {
    const { mint, decimals, rent } = body.token ?? {};
    if (typeof mint !== "string" || !isAddress(mint)) throw new Refused("Bad token.");
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Refused("Bad token.");
    if (!/^\d{1,12}$/.test(rent)) throw new Refused("Bad token.");
    token = { mint, decimals, rent: BigInt(rent) };
  }
  const publicKey = fromBase64(body.publicKey, 897);
  const [key, slot] = await Promise.all([relayer(), connection.getSlot()]);
  const validUntil = BigInt(body.validUntil);
  if (validUntil < BigInt(slot)) throw new Refused("This request expired. Review it again.");
  // Nodes differ by a few slots.
  if (validUntil > BigInt(slot) + BigInt(VALID_SLOTS + 150)) throw new Refused("The expiry is too far away.");

  const prepared = prepareTransfer({
    publicKey,
    nonce: fromBase64(body.nonce, 32),
    to: body.to,
    lamports: BigInt(body.lamports),
    validUntil,
    feePayer: key.publicKey.toBase58(),
    token,
  });
  if (typeof body.falconSignature !== "string" || body.falconSignature.length > 888) throw new Refused("Bad signature.");
  const signature = Uint8Array.from(atob(body.falconSignature), (c) => c.charCodeAt(0));
  let valid = false;
  try {
    valid = falcon.verify(signature, prepared.messages[0], publicKey);
  } catch {}
  // The chain checks this too. Checking first saves the fee.
  if (!valid) throw new Refused("The Falcon signature doesn't match this transfer.");
  limit(request, "send", 60);
  return { signature: await send(prepared.finish([signature])) };
}

const respond = async (work: () => Promise<object>) => {
  try {
    return Response.json(await work(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
    const message = String((error as Error)?.message ?? error);
    console.error("relay:", message.slice(0, 500));
    if (/simulation|instruction|custom program/i.test(message)) {
      return Response.json({ error: "Solana refused this transaction. Review it again." }, { status: 400 });
    }
    return Response.json({ error: "Couldn't reach devnet. Try again shortly." }, { status: 502 });
  }
};

export const GET = () => respond(async () => ({ payer: (await relayer()).publicKey.toBase58() }));

export const POST = (request: Request) =>
  respond(async () => {
    // Other websites can't make their visitors spend this relayer.
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new Refused("Send JSON.", 415);
    limit(request, "any", 300);
    const text = await request.text();
    if (text.length > 8_000) throw new Refused("Too large.", 413);
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Refused("Not JSON.");
    }
    try {
      if (body?.action === "activate") return await activate(body, request);
      if (body?.action === "send") return await transfer(body, request);
    } catch (error) {
      if (/^Bad (encoding|length)$|Not a Falcon-512/.test((error as Error).message)) throw new Refused("Bad request.");
      throw error;
    }
    throw new Refused("Unknown action.");
  });
