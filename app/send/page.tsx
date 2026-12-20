"use client";
import { useEffect, useState } from "react";
import { Activate, Gate } from "@/components/gate";
import { AddressBlock, Btn, Field, Fingerprint, Header, Icon } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { waitFor } from "@/lib/chain";
import type { Stored } from "@/lib/vault";
import { explorer, parseAmount, quote, signAndSend, sol, useWalletState, type Quote } from "@/lib/wallet";
const TTL = 110; // A little less than the 300 slots the signature allows.
export default function Page() { return <Gate>{(wallet) => <Send wallet={wallet} />}</Gate>; }
function Send({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address);
  const [to, setTo] = useState(""); const [amt, setAmt] = useState(""); const [q, setQ] = useState<Quote | null>(null);
  const [left, setLeft] = useState(TTL); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(""); const [fail, setFail] = useState("");
  const [sent, setSent] = useState<string | null>(null); const [result, setResult] = useState<"pending" | "confirmed" | "failed" | "unknown">("pending");
  const lamports = parseAmount(amt); const max = state.value?.spendable ?? 0;
  const err = to && !isAddress(to) ? "Enter a valid Solana address." : to === wallet.address ? "That's your own address." : amt && lamports === null ? "Enter an amount in SOL." : state.value && lamports && lamports > BigInt(max) ? "That's more than your balance." : "";
  const ready = !!to && !!lamports && !err && !!state.value?.active && !busy;
  useEffect(() => {
    if (!q) return;
    const end = Date.now() + TTL * 1000; setLeft(TTL);
    const i = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500);
    return () => clearInterval(i);
  }, [q]);
  useEffect(() => { if (sent) waitFor(sent).then(setResult, () => setResult("unknown")); }, [sent]);
  const review = async () => { setBusy("Checking…"); setFail(""); try { setQ(await quote(wallet, to, lamports!)); } catch (e) { setFail((e as Error).message); } setBusy(""); };
  const sign = async () => { setBusy("Signing…"); setFail(""); try { const id = await signAndSend(wallet, q!, pw); if (!id) setResult("confirmed"); setSent(id ?? ""); setPw(""); } catch (e) { setFail((e as Error).message); } setBusy(""); };
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  if (sent !== null && q) return (
    <main><Header title={result === "confirmed" ? "Sent" : "Sending"} /><div className="px-5"><div className={`grid h-16 w-16 place-items-center rounded-full ${result === "failed" ? "bg-warn text-ink" : "bg-gold text-ink"}`}><Icon n={result === "confirmed" ? "check" : "clock"} s={26} /></div>
      <p role="status" className="mt-6 font-display text-3xl font-semibold">{result === "confirmed" ? `${sol(Number(q.lamports))} SOL sent` : result === "failed" ? "This transfer failed" : `${sol(Number(q.lamports))} SOL on its way`}</p>
      <p className="mt-2 text-mute">{result === "confirmed" ? "Confirmed on Solana devnet, signed by your Falcon key." : result === "failed" ? "Nothing left your wallet." : result === "unknown" ? "Devnet is slow to confirm. Check Activity before you send again." : "The network is confirming it."}</p>
      <div className="mt-8 space-y-2"><Btn href="/">Back to wallet</Btn><a href={sent ? explorer("tx", sent) : explorer("address", wallet.address)} target="_blank" rel="noreferrer" className="block py-3 text-center text-sm text-gold">See it on Solana Explorer</a></div></div></main>
  );
  return (
    <main>
      <Header title={q ? "Review" : "Send"} back />
      <div className="px-5">
        {!q ? (<>
          {state.value && !state.value.active && <div className="mb-6"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
          <label className="block rounded-[28px] bg-gold p-5 text-sm font-medium text-ink">Amount
            <div className="mt-1 flex items-baseline gap-2">
              <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" placeholder="0" className="w-full min-w-0 bg-transparent font-display text-6xl font-semibold text-ink outline-none placeholder:text-ink/35" />
              <span className="font-display text-2xl">SOL</span></div></label>
          <p className="mb-8 mt-3 flex justify-between text-sm text-mute"><span>{state.value ? `Available ${sol(max)} SOL` : state.error || "Loading balance…"}</span><button onClick={() => setAmt((max / 1e9).toFixed(9).replace(/\.?0+$/, ""))} className="text-gold">Use max</button></p>
          <Field label="Recipient" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoCorrect="off" autoComplete="off" />
          {(err || fail) && <p role="alert" className="mt-3 text-sm text-warn">{err || fail}</p>}
          <div className="mt-8"><Btn disabled={!ready} onClick={review}>{busy || "Review"}</Btn></div>
        </>) : (<>
          <div className="rounded-[28px] bg-gold p-5 text-ink"><p className="text-sm font-medium">You send</p>
          <p className="break-all font-display text-5xl font-semibold leading-tight">{sol(Number(q.lamports))}<span className="ml-2 text-2xl">SOL</span></p></div>
          <dl className="mt-6 divide-y divide-line rounded-[28px] bg-panel px-5 text-[15px]">
            <div className="py-4"><div className="mb-3 flex items-center justify-between"><dt className="text-mute">To</dt><Fingerprint address={q.to} size={48} /></div><dd><AddressBlock address={q.to} /></dd></div>
            <div className="flex justify-between py-4"><dt className="text-mute">Network fee</dt><dd>Paid for you</dd></div>
            <div className="py-4"><div className="flex justify-between"><dt className="text-mute">Expires in</dt><dd className={left === 0 ? "text-warn" : ""}>{mm}</dd></div>
              <div className="mt-3 h-1 rounded-full bg-line"><div className="h-1 rounded-full bg-gold transition-all duration-500 ease-linear" style={{ width: `${(left / TTL) * 100}%` }} /></div></div>
          </dl>
          <p className="mb-5 mt-4 text-sm text-mute">{left === 0 ? "This request expired. Edit and review again." : "Check every character of the address. Your password unlocks the Falcon key for this one signature."}</p>
          <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
          {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
          <div className="mt-6 space-y-2"><Btn disabled={left === 0 || !pw || !!busy} onClick={sign}>{busy || "Sign and send"}</Btn><Btn kind="ghost" disabled={!!busy} onClick={() => { setQ(null); setPw(""); setFail(""); }}>Edit</Btn></div>
        </>)}
      </div>
    </main>
  );
}
