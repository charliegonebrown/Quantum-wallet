"use client";
import Link from "next/link";
import { Activate, Gate } from "@/components/gate";
import { Btn, Fingerprint, Icon, NetworkTag, Notice, TxRow } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { short, sol, useHistory, useWalletState } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Home wallet={wallet} />}</Gate>; }
function Home({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address); const txs = useHistory(wallet.address, 5);
  const [whole, part] = state.value ? (state.value.spendable / 1e9).toFixed(4).split(".") : ["–", ""];
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center justify-between"><span className="font-display text-lg font-semibold">Quantum</span><NetworkTag /></div>
      <section className="mt-12 flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-mute">Balance</p>
          <p data-testid="balance" className="mt-1 font-display text-[58px] font-semibold leading-none tracking-tight">{Number.isNaN(Number(whole)) ? whole : Number(whole).toLocaleString("en-US")}{part && <span className="text-3xl text-mute">.{part}</span>}</p>
          <p className="mt-3 text-sm text-mute">Devnet SOL · <span className="font-mono">{short(wallet.address)}</span></p>
        </div>
        <Fingerprint address={wallet.address} size={64} />
      </section>
      <div className="mt-8 grid grid-cols-3 gap-2">
        <Btn href="/send"><Icon n="send" s={18} />Send</Btn>
        <Btn href="/receive" kind="ghost"><Icon n="receive" s={18} />Receive</Btn>
        <Btn href="/activity" kind="ghost"><Icon n="clock" s={18} />History</Btn>
      </div>
      {state.error && <div className="mt-6"><Notice>{state.error}</Notice></div>}
      {state.value && !state.value.active && <div className="mt-6"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      <Link href="/create" className="mt-8 flex items-center gap-3 border-y border-line py-4">
        <span className={wallet.backedUp ? "text-ice" : "text-warn"}><Icon n="key" /></span>
        <span className="flex-1"><span className="block text-[15px]">Falcon-512 key</span><span className={`block text-sm ${wallet.backedUp ? "text-mute" : "text-warn"}`}>{wallet.backedUp ? "Backup tested" : "Backup not tested yet"}</span></span>
        <span className="text-sm text-mute">{wallet.backedUp ? "Security" : "Back up"}</span>
      </Link>
      <h2 className="mb-1 mt-9 font-display text-lg font-semibold">Assets</h2>
      <div className="flex items-center gap-3 py-3.5">
        <div className="grid h-10 w-10 place-items-center rounded-full border border-line font-display text-xs font-semibold">SOL</div>
        <div className="flex-1"><p className="text-[15px]">Solana</p><p className="text-xs text-mute">Test SOL, no real value</p></div>
        <p className="text-[15px]">{state.value ? sol(state.value.spendable) : "–"} <span className="text-mute">SOL</span></p>
      </div>
      <div className="mb-1 mt-9 flex items-baseline justify-between"><h2 className="font-display text-lg font-semibold">Recent activity</h2><Link href="/activity" className="text-sm text-mute">See all</Link></div>
      {txs.value?.length ? <div className="divide-y divide-line">{txs.value.slice(0, 3).map((t) => <TxRow key={t.id} t={t} />)}</div> : <p className="py-3 text-sm text-mute">{txs.error || (txs.value ? "Nothing yet. Receive SOL to get started." : "Loading…")}</p>}
    </main>
  );
}
