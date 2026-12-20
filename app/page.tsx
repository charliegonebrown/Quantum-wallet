"use client";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { BalanceCard } from "@/components/balance-card";
import { Activate, Gate } from "@/components/gate";
import { Icon, Mark, NetworkTag, Notice } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { sol, useHistory, useWalletState } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Home wallet={wallet} />}</Gate>; }
const actions = [["/send", "send", "Send"], ["/receive", "receive", "Receive"], ["/activity", "clock", "History"], ["/create", "key", "Backup"]] as const;
function Home({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address); const txs = useHistory(wallet.address, 12);
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-gold text-ink"><Mark size={34} /></span><span className="flex-1 font-display text-lg font-semibold">Quantum</span><NetworkTag /></div>
      <BalanceCard address={wallet.address} spendable={state.value?.spendable} txs={txs.value} />
      {state.error && <div className="mt-3"><Notice>{state.error}</Notice></div>}
      {state.value && !state.value.active && <div className="mt-3"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      {!wallet.backedUp && <div className="mt-3"><Notice action={<Link href="/create" className="shrink-0 rounded-full bg-warn px-4 py-2 font-semibold text-ink">Back up</Link>}>Your backup isn&apos;t tested yet.</Notice></div>}
      <nav aria-label="Actions" className="mt-3 grid grid-cols-4 rounded-[32px] bg-panel px-2 py-5">
        {actions.map(([href, icon, label]) => <Link key={href} href={href} className="flex flex-col items-center gap-2 text-[13px] font-medium"><span className="grid h-12 w-12 place-items-center rounded-full bg-gold/15 text-gold"><Icon n={icon} /></span>{label}</Link>)}
      </nav>
      <div className="mt-3 flex items-center gap-3 rounded-[32px] bg-panel p-5">
        <div className="grid h-11 w-11 place-items-center rounded-full bg-raised font-display text-xs font-semibold text-gold">SOL</div>
        <div className="flex-1"><p className="text-[15px] font-medium">Solana</p><p className="text-xs text-mute">Test SOL, no real value</p></div>
        <p className="text-[15px] font-medium">{state.value ? sol(state.value.spendable) : "–"} <span className="text-mute">SOL</span></p>
      </div>
      <div className="mt-3"><ActivityList txs={txs.value} error={txs.error} most={3}>
        <div className="mb-4 flex items-baseline justify-between"><h2 className="font-display text-lg font-semibold">Activity</h2><Link href="/activity" className="text-sm text-gold">See all</Link></div>
      </ActivityList></div>
    </main>
  );
}
