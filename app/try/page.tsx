"use client";
/**
 * A pretend app, to try Talon Connect from a phone. It is what any site sees:
 * it loads /connect.js, finds Talon in the Wallet Standard list, and asks.
 */
import { Connection, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { useEffect, useRef, useState } from "react";
import { Btn, Field, Header } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { parseUnits } from "@/lib/units";
import { explorer, short } from "@/lib/wallet";

type Wallet = { name: string; accounts: { address: string }[]; features: Record<string, any> };
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const connection = new Connection("https://api.devnet.solana.com", "confirmed");

export default function Try() {
  const talon = useRef<Wallet | null>(null); const [found, setFound] = useState(false);
  const [address, setAddress] = useState(""); const [note, setNote] = useState("Hello from the demo app"); const [to, setTo] = useState(""); const [amt, setAmt] = useState("0.001");
  const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [sig, setSig] = useState("");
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
  const send = (ixs: TransactionInstruction[]) => run("Waiting for Talon…", async () => {
    const me = new PublicKey(address), { blockhash } = await connection.getLatestBlockhash();
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
    const [out] = await talon.current!.features["solana:signAndSendTransaction"].signAndSendTransaction({ account: talon.current!.accounts[0], chain: "solana:devnet", transaction: tx.serialize() });
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; let n = 0n; for (const b of out.signature) n = n * 256n + BigInt(b);
    let s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of out.signature) { if (b) break; s = "1" + s; }
    setSig(s);
  });
  const lamports = parseUnits(amt, 9);
  return (
    <main>
      <Header title="Demo app" back />
      <div className="space-y-4 px-5">
        <p className="text-sm text-mute">A pretend app, to try connecting Talon. On a real site, the same window opens and asks you the same way.</p>
        {!address ? (
          <Btn disabled={!found || !!busy} onClick={connect}>{busy || (found ? "Connect Talon" : "Finding Talon…")}</Btn>
        ) : (<>
          <p className="rounded-2xl bg-panel p-4 text-sm">Connected as <span className="font-mono">{short(address)}</span></p>
          <section className="space-y-3 rounded-[28px] border border-line p-5">
            <h2 className="font-display text-lg font-semibold">Sign a note</h2>
            <p className="text-sm text-mute">Writes a note on Solana, signed by your wallet. Moves nothing.</p>
            <Field label="Note" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
            <Btn disabled={!note.trim() || !!busy} onClick={() => send([new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: new PublicKey(address), isSigner: true, isWritable: false }], data: Buffer.from(note) })])}>{busy || "Write note"}</Btn>
          </section>
          <section className="space-y-3 rounded-[28px] border border-line p-5">
            <h2 className="font-display text-lg font-semibold">Pay someone</h2>
            <Field label="To" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="A Solana address" spellCheck={false} autoCapitalize="none" />
            <Field label="Amount in SOL" value={amt} inputMode="decimal" onChange={(e) => setAmt(e.target.value)} />
            <Btn disabled={!isAddress(to) || !lamports || !!busy} onClick={() => send([SystemProgram.transfer({ fromPubkey: new PublicKey(address), toPubkey: new PublicKey(to), lamports: lamports! })])}>{busy || "Pay"}</Btn>
          </section>
          <Btn kind="ghost" onClick={() => { void talon.current!.features["standard:disconnect"].disconnect(); setAddress(""); }}>Disconnect</Btn>
        </>)}
        {fail && <p role="alert" className="text-sm text-warn">{fail}</p>}
        {sig && <p role="status" className="text-sm">Done. <a className="text-silver underline" href={explorer("tx", sig)} target="_blank" rel="noreferrer">See it on Solana Explorer</a></p>}
      </div>
    </main>
  );
}
