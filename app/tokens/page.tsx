"use client";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Header } from "@/components/ui";
import { holdings, type Holding } from "@/lib/chain";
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
        </>}
      </div>
    </main>
  );
}
