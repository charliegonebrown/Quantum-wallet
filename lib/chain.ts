/** What the browser reads from devnet. It only reads: the relayer sends. */
import { ACCOUNT_SIZE, FALCON512, PROGRAM_ID, VALID_SLOTS } from "./account";
import { deserializeVectorAccount } from "./vector/index";
import type { Tx } from "./wallet";

const RPC = "https://api.devnet.solana.com";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }).catch(() => null);
    if (response?.ok) {
      const { result, error } = await response.json();
      if (error) throw new Error(error.message);
      return result;
    }
    // The public node limits how often it answers.
    if (attempt === 5) throw new Error("Devnet isn't answering right now. Try again in a minute.");
    await sleep(700 * 2 ** attempt);
  }
}

const confirmed = { commitment: "confirmed" };
type Info = { lamports: number; owner: string; data: [string, string] } | null;
const accountInfo = async (address: string) =>
  (await rpc<{ value: Info }>("getAccountInfo", [address, { ...confirmed, encoding: "base64" }])).value;
const bytesOf = (info: NonNullable<Info>) => Uint8Array.from(atob(info.data[0]), (c) => c.charCodeAt(0));

const rents = new Map<number, Promise<number>>();
export function rentFor(size: number) {
  if (!rents.has(size)) {
    const rent = rpc<number>("getMinimumBalanceForRentExemption", [size]);
    rent.catch(() => rents.delete(size));
    rents.set(size, rent);
  }
  return rents.get(size)!;
}

export type WalletState = {
  /** The account exists on chain, so it can send. */
  active: boolean;
  nonce: Uint8Array | null;
  /** Lamports that can be sent: what is above the account's rent. */
  spendable: number;
  /** Lamports Solana keeps as the account's deposit, from the owner's first SOL. */
  deposit: number;
  /** Not active yet, but holds its deposit, so it can be activated. */
  funded: boolean;
};

export async function walletState(address: string): Promise<WalletState> {
  const [info, rent] = await Promise.all([accountInfo(address), rentFor(ACCOUNT_SIZE)]);
  const active = info?.owner === PROGRAM_ID.toBase58();
  return {
    active,
    nonce: active ? deserializeVectorAccount(bytesOf(info!)).nonce : null,
    spendable: Math.max(0, (info?.lamports ?? 0) - rent),
    deposit: rent,
    funded: !active && (info?.lamports ?? 0) >= rent,
  };
}

export const expirySlot = async () => BigInt(await rpc<number>("getSlot", [confirmed])) + BigInt(VALID_SLOTS);

/**
 * The least a transfer to `address` must be: a new account has to cover its
 * rent. Throws for an account that isn't a wallet, where SOL would be stuck.
 */
export async function minimumTo(address: string) {
  const info = await accountInfo(address);
  if (!info) return rentFor(0);
  if (info.owner !== "11111111111111111111111111111111" && info.owner !== PROGRAM_ID.toBase58()) {
    throw new Error("That address isn't a wallet. It's a token, program or other account, and SOL sent there could be stuck.");
  }
  return 1;
}

export async function waitFor(signature: string): Promise<"confirmed" | "failed" | "unknown"> {
  for (let i = 0; i < 40; i++) {
    const { value } = await rpc<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>(
      "getSignatureStatuses",
      [[signature]]
    );
    if (value[0]?.err) return "failed";
    if (value[0] && value[0].confirmationStatus !== "processed") return "confirmed";
    await sleep(1500);
  }
  return "unknown";
}

const seen = new Map<string, Tx | null>();

export async function history(address: string, limit = 10): Promise<Tx[]> {
  const list = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>("getSignaturesForAddress", [
    address,
    { ...confirmed, limit },
  ]);
  const txs: Tx[] = [];
  for (const { signature, blockTime, err } of list) {
    if (err) continue;
    const key = `${address}/${signature}`;
    if (!seen.has(key)) {
      const tx = await rpc<any>("getTransaction", [
        signature,
        { ...confirmed, encoding: "json", maxSupportedTransactionVersion: 1 },
      ]);
      if (tx) seen.set(key, readTransfer(address, signature, blockTime, tx));
    }
    const read = seen.get(key);
    if (read) txs.push(read);
  }
  return txs;
}

/** A transfer, read from how balances changed. Null for a transaction that moved nothing of ours. */
function readTransfer(address: string, id: string, time: number | null, tx: any): Tx | null {
  const keys: string[] = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const change = keys.map((_, i) => tx.meta.postBalances[i] - tx.meta.preBalances[i]);
  const mine = change[keys.indexOf(address)];
  // The relayer creates the account and pays its rent: that isn't money received.
  const creation =
    tx.meta.preBalances[keys.indexOf(address)] === 0 &&
    tx.transaction.message.instructions.some((ix: any) => keys[ix.programIdIndex] === PROGRAM_ID.toBase58());
  if (!mine || creation) return null;
  let peer = -1;
  change.forEach((delta, i) => {
    if (keys[i] !== address && Math.sign(delta) === -Math.sign(mine) && (peer < 0 || Math.abs(delta) > Math.abs(change[peer]))) peer = i;
  });
  return {
    id,
    kind: mine > 0 ? "received" : "sent",
    peer: keys[peer] ?? address,
    amount: Math.abs(mine) / 1e9,
    token: "SOL",
    time,
    status: "confirmed",
  };
}

/**
 * Who can replace our programs: nobody ("locked"), only the holder of a Falcon
 * key ("falcon"), or an ordinary Ed25519 key ("ordinary"). Read from the chain,
 * not from what this app claims.
 */
export type Control = "locked" | "falcon" | "ordinary";
export async function programControl(): Promise<Control> {
  const { encodeAddress } = await import("./program-data");
  const controls = await Promise.all(
    [PROGRAM_ID, FALCON512].map(async (program): Promise<Control> => {
      const info = await accountInfo(program.toBase58());
      const data = info && (await accountInfo(encodeAddress(bytesOf(info).slice(4, 36))));
      if (!data) throw new Error("Program not found");
      // ProgramData: kind (u32), deployed slot (u64), then 1 and the authority, or 0.
      const bytes = bytesOf(data);
      if (bytes[12] === 0) return "locked";
      const authority = await accountInfo(encodeAddress(bytes.slice(13, 45)));
      if (authority?.owner !== PROGRAM_ID.toBase58()) return "ordinary";
      return deserializeVectorAccount(bytesOf(authority)).verifier.equals(FALCON512) ? "falcon" : "ordinary";
    })
  );
  return (["ordinary", "falcon", "locked"] as const).find((control) => controls.includes(control))!;
}
