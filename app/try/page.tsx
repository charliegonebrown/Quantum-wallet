"use client";
/**
 * A pretend app, to try Talon Connect from a phone. It is what any site sees:
 * it loads /connect.js, finds Talon in the Wallet Standard list, and asks.
 */
import { Connection, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { useEffect, useRef, useState } from "react";
import { Btn, Fault, Field, Icon, Screen } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { NETWORK } from "@/lib/network";
import { RPC_URL } from "@/lib/rpc";
import { parseUnits } from "@/lib/units";
import { explorer, short } from "@/lib/wallet";

type Wallet = { name: string; accounts: { address: string }[]; features: Record<string, any> };
/** The demo's own server, which checks the note (app/api/demo). */
async function server<T>(body: object): Promise<T> {
  const response = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? "The demo's server isn't answering. Try again.");
  return answer;
}
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const connection = new Connection(RPC_URL, "confirmed");

export default function Try() {
  const talon = useRef<Wallet | null>(null); const [found, setFound] = useState(false);
  const [address, setAddress] = useState(""); const [note, setNote] = useState("Hello from the demo app"); const [to, setTo] = useState(""); const [amt, setAmt] = useState("0.001");
  const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [sig, setSig] = useState("");
  const [nonce, setNonce] = useState(""); const [session, setSession] = useState("");
  // Asked for ahead, so that a tap opens Talon at once: browsers block a window that opens later.
  useEffect(() => { if (!nonce) server<{ nonce: string }>({}).then((r) => setNonce(r.nonce), () => {}); }, [nonce]);
  useEffect(() => {
    const api = { register: (w: Wallet) => { if (w.name === "Talon") { talon.current = w; setFound(true); } return () => {}; } };
    const heard = (e: Event) => (e as CustomEvent).detail(api);
    addEventListener("wallet-standard:register-wallet", heard);
    dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
    if (!document.querySelector('script[src="/connect.js"]')) { const s = document.createElement("script"); s.src = "/connect.js"; document.body.append(s); }
    return () => removeEventListener("wallet-standard:register-wallet", heard);
  }, []);
  const run = async (label: string, work: () => Promise<void>) => { setBusy(label); setFail(""); setSig(""); try { await work(); } catch (e) { setFail((e as Error).message); } setBusy(""); };
  const connect = () => run("Waiting for Talon…", async () => { const { accounts } = await talon.current!.features["standard:connect"].connect(); setAddress(accounts[0]?.address ?? ""); });
  const signIn = () => run("Waiting for Talon…", async () => {
    try {
      const { account, signature } = await talon.current!.features["talon:signIn"].signIn({ nonce });
      setAddress(account.address);
      setBusy("Checking your note…");
      setSession((await server<{ address: string }>({ signature })).address);
    } finally { setNonce(""); }
  });
  const send = (ixs: TransactionInstruction[]) => run("Waiting for Talon…", async () => {
    const me = new PublicKey(address), { blockhash } = await connection.getLatestBlockhash();
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
    const [out] = await talon.current!.features["solana:signAndSendTransaction"].signAndSendTransaction({ account: talon.current!.accounts[0], chain: NETWORK.chain, transaction: tx.serialize() });
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; let n = 0n; for (const b of out.signature) n = n * 256n + BigInt(b);
    let s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of out.signature) { if (b) break; s = "1" + s; }
    setSig(s);
  });
  const lamports = parseUnits(amt, 9);
  return (
    <Screen title="Demo app" back="/explore">
      <p className="mb-5 text-silver">A pretend app, to try connecting Talon. A real site opens the same window, and asks you the same way.</p>
      {!address ? <div className="space-y-2"><Btn disabled={!found || !!busy} onClick={connect}>{busy || (found ? "Connect Talon" : "Finding Talon…")}</Btn><Btn kind="ghost" disabled={!found || !nonce || !!busy} onClick={signIn}>Sign in with Talon</Btn></div> : (<div className="space-y-3">
        <p className="flex items-center gap-2.5 rounded-2xl bg-panel p-4"><Icon n="check" s={18} />{session === address ? "Signed in as" : "Connected as"} <span className="font-mono text-[15px]">{short(address)}</span></p>
        {session !== address && <section className="rounded-[24px] bg-panel p-5"><h2 className="font-display text-lg font-semibold">Sign in</h2>
          <p className="mb-4 mt-1 text-silver">Shows this app&apos;s server that the wallet is yours, with a note on Solana. Moves nothing.</p>
          <Btn disabled={!nonce || !!busy} onClick={signIn}>{busy || "Sign in"}</Btn></section>}
        <section className="rounded-[24px] bg-panel p-5"><h2 className="font-display text-lg font-semibold">Sign a note</h2>
          <p className="mb-4 mt-1 text-silver">Writes a note on Solana, signed by your wallet. Moves nothing.</p>
          <Field label="Note" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3"><Btn disabled={!note.trim() || !!busy} onClick={() => send([new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: new PublicKey(address), isSigner: true, isWritable: false }], data: Buffer.from(note) })])}>{busy || "Write note"}</Btn></div></section>
        <section className="rounded-[24px] bg-panel p-5"><h2 className="mb-4 font-display text-lg font-semibold">Pay someone</h2>
          <div className="space-y-4"><Field label="To" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="A Solana address" spellCheck={false} autoCapitalize="none" />
            <Field label="Amount in SOL" value={amt} inputMode="decimal" onChange={(e) => setAmt(e.target.value)} />
            <Btn disabled={!isAddress(to) || !lamports || !!busy} onClick={() => send([SystemProgram.transfer({ fromPubkey: new PublicKey(address), toPubkey: new PublicKey(to), lamports: lamports! })])}>{busy || "Pay"}</Btn></div></section>
        <Btn kind="ghost" onClick={() => { void talon.current!.features["standard:disconnect"].disconnect(); setAddress(""); setSession(""); }}>Disconnect</Btn>
      </div>)}
      <Fault>{fail}</Fault>
      {sig && <p role="status" className="mt-3 text-silver">Done. <a className="underline underline-offset-4" href={explorer("tx", sig)} target="_blank" rel="noreferrer">See it on Solana Explorer</a></p>}
    </Screen>
  );
}
