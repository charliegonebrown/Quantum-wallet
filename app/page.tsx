"use client";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { BalanceCard } from "@/components/balance-card";
import { Activate, Gate } from "@/components/gate";
import { Icon, Mark, NetworkTag, Notice, Strip } from "@/components/ui";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { sol, useHistory, useTokens, useWalletState } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Home wallet={wallet} />}</Gate>; }
const actions = [["/send", "send", "Send"], ["/receive", "receive", "Receive"], ["/send?scan", "scan", "Scan"], ["/contacts", "person", "Contacts"]] as const;
function Asset({ href, badge, name, note, amount, symbol }: { href: string; badge: string; name: string; note: string; amount: string; symbol: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 py-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised font-display text-[11px] font-semibold text-bone">{badge}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{name}</span><span className="block text-xs text-mute">{note}</span></span>
      <span className="whitespace-nowrap text-[15px] font-medium">{amount} <span className="text-mute">{symbol}</span></span>
    </Link>
  );
}
function Home({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address); const held = useTokens(wallet.address); const txs = useHistory(wallet.address, 12);
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-bone text-ink"><Mark size={34} /></span><span className="flex-1 font-display text-lg font-semibold">Talon</span><NetworkTag /></div>
      <BalanceCard address={wallet.address} spendable={state.value?.spendable} txs={txs.value} />
      {state.error && <div className="mt-3"><Notice>{state.error}</Notice></div>}
      {state.value && !state.value.active && <div className="mt-3"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      {!wallet.backedUp && <div className="mt-3"><Strip icon="key" href="/create" action="Back up">Your backup isn&apos;t tested yet</Strip></div>}
      <nav aria-label="Actions" className="mt-3 grid grid-cols-4 rounded-[32px] bg-panel px-2 py-5">
        {actions.map(([href, icon, label]) => <Link key={href} href={href} className="flex flex-col items-center gap-2 text-[13px] font-medium"><span className="grid h-12 w-12 place-items-center rounded-full bg-raised text-bone"><Icon n={icon} /></span>{label}</Link>)}
      </nav>
      <section aria-label="Assets" className="mt-3 divide-y divide-line rounded-[32px] bg-panel px-5 py-2">
        <Asset href="/send" badge="SOL" name="Solana" note="Test SOL, no real value" amount={state.value ? sol(state.value.spendable) : "–"} symbol="SOL" />
        {held.value?.map((t) => <Asset key={t.mint} href={`/send?asset=${t.mint}`} badge={t.known ? t.symbol : "?"} name={t.known ? t.name : t.symbol} note={t.known ? "Test token, no real value" : "Unverified token. Could be a scam."} amount={formatUnits(t.amount, t.decimals)} symbol={t.known ? t.symbol : ""} />)}
      </section>
      <div className="mt-3"><ActivityList txs={txs.value} error={txs.error} most={3}>
        <div className="mb-4 flex items-baseline justify-between"><h2 className="font-display text-lg font-semibold">Activity</h2><Link href="/activity" className="text-sm text-silver">See all</Link></div>
      </ActivityList></div>
    </main>
  );
}
