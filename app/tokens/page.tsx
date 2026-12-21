"use client";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Header } from "@/components/ui";
import { holdings, readMint, type Holding } from "@/lib/chain";
import { isAddress } from "@/lib/account";
import { setWatched, useWatched } from "@/lib/watched";
import { Btn, Field } from "@/components/ui";
import { setHidden, useHidden } from "@/lib/hidden";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { sol, useLive } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Tokens wallet={wallet} />}</Gate>; }
function Tokens({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => holdings(wallet.address), [wallet.address]);
  const { value, error, refresh } = useLive<Holding[]>(load, 30); const hidden = useHidden(); const [note, setNote] = useState("");
  const shown = (value ?? []).filter((h) => h.amount > 0n);
  const empty = (value ?? []).filter((h) => h.closable).slice(0, 8), back = empty.reduce((sum, h) => sum + h.lamports, 0);
  return (
    <main>
      <Header title="Tokens" back />
      <div className="space-y-3 px-5">
        {!value ? <p className="text-mute">{error || "Loading…"}</p> : <>
          {shown.length ? <ul className="divide-y divide-line rounded-[32px] bg-panel px-5 py-2">{shown.map((h) => { const off = hidden.includes(h.mint); return (
            <li key={h.account} className="flex items-center gap-3 py-3">
              <span className={`min-w-0 flex-1 ${off ? "opacity-45" : ""}`}><span className="block truncate text-[15px] font-medium">{h.symbol}</span><span className="block text-xs text-mute">{formatUnits(h.amount, h.decimals)} · {h.known ? "Verified" : "Unverified"}</span></span>
              <button onClick={() => setHidden(h.mint, !off)} aria-label={`${off ? "Show" : "Hide"} ${h.symbol}`} className={`rounded-full px-4 py-2 text-sm font-semibold ${off ? "bg-bone text-ink" : "bg-raised"}`}>{off ? "Show" : "Hide"}</button>
            </li>); })}</ul> : <p className="px-1 text-mute">No tokens yet.</p>}
          <p className="px-1 text-sm text-mute">Hidden tokens stay in your wallet. They just leave your home screen and activity.</p>
          {empty.length > 0 && <section className="space-y-3 rounded-[28px] border border-line p-5">
            <h2 className="font-display text-lg font-semibold">Clean up</h2>
            <p className="text-sm text-mute">You have {empty.length} empty token account{empty.length > 1 ? "s" : ""}, often left by spam. Closing them gives back {sol(back)} SOL.</p>
            <Sign wallet={wallet} label={`Close ${empty.length} empty account${empty.length > 1 ? "s" : ""}`} act={async (open) => {
              await actOnVault({ type: "closeAccounts", accounts: empty.map((h) => h.account) }, [{ vault: wallet, open }]);
              setNote(`Closed. ${sol(back)} SOL is back in your wallet.`); await new Promise((r) => setTimeout(r, 1500)); await refresh();
            }} />
          </section>}
          {note && <p role="status" className="px-1 text-sm text-silver">{note}</p>}
          <ImportToken held={(value ?? []).map((h) => h.mint)} />
        </>}
      </div>
    </main>
  );
}

/** Watch a token by its address, before holding any. */
function ImportToken({ held }: { held: string[] }) {
  const watched = useWatched(); const [mint, setMint] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const add = async () => {
    setBusy(true); setFail("");
    try {
      const found = await readMint(mint);
      if (!found) throw new Error("That address isn't a token on devnet.");
      setWatched(found.mint, true); setNames((n) => ({ ...n, [found.mint]: found.symbol })); setMint("");
    } catch (e) { setFail((e as Error).message); }
    setBusy(false);
  };
  return (
    <section className="space-y-3 rounded-[28px] border border-line p-5">
      <h2 className="font-display text-lg font-semibold">Import a token</h2>
      <p className="text-sm text-mute">Paste a token&apos;s address to see it on your home screen before you hold any.</p>
      <Field label="Token address" value={mint} spellCheck={false} autoCapitalize="none" onChange={(e) => { setMint(e.target.value.trim()); setFail(""); }} />
      {fail && <p role="alert" className="text-sm text-warn">{fail}</p>}
      <Btn disabled={busy || !isAddress(mint)} onClick={add}>{busy ? "Checking…" : "Import"}</Btn>
      {watched.filter((m) => !held.includes(m)).length > 0 && <ul className="divide-y divide-line pt-2">{watched.filter((m) => !held.includes(m)).map((m) => (
        <li key={m} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1 truncate font-mono text-sm">{names[m] ?? `${m.slice(0, 4)}…${m.slice(-4)}`}</span><button onClick={() => setWatched(m, false)} aria-label={`Stop watching ${m}`} className="rounded-full bg-raised px-4 py-2 text-sm font-semibold">Remove</button></li>
      ))}</ul>}
    </section>
  );
}
