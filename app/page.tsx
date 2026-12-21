"use client";
import { HealthNotice } from "@/components/health";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { BalanceCard } from "@/components/balance-card";
import { Activate, Gate } from "@/components/gate";
import { Fingerprint, Icon, Notice, Strip } from "@/components/ui";
import { isInstalled, isPhone } from "@/components/install";
import { useEffect, useState } from "react";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { useHidden } from "@/lib/hidden";
import { useWatched } from "@/lib/watched";
import { readMint } from "@/lib/chain";
import { useVaults } from "@/lib/vault-client";
import { sol, useHistory, useTokens, useWalletState } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Home wallet={wallet} />}</Gate>; }
const actions = [["/send", "send", "Send"], ["/receive", "receive", "Receive"], ["/stake", "clock", "Stake"], ["/vault", "lock", "Vault"]] as const;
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
  const [installNeeded, setInstallNeeded] = useState(false);
  useEffect(() => setInstallNeeded(isPhone() && !isInstalled()), []);
  const state = useWalletState(wallet.address); const held = useTokens(wallet.address); const txs = useHistory(wallet.address, 12); const vaults = useVaults(wallet.address); const hidden = useHidden(); const watched = useWatched(); const [extra, setExtra] = useState<{ mint: string; symbol: string; name: string; known: boolean }[]>([]);
  useEffect(() => { if (!held.value) return; const mine = new Set(held.value.map((t) => t.mint)); Promise.all(watched.filter((m) => !mine.has(m) && !hidden.includes(m)).map((m) => readMint(m).catch(() => null))).then((list) => setExtra(list.filter((x): x is NonNullable<typeof x> => !!x))); }, [held.value, watched, hidden]);
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center gap-3">
        <Link href="/wallets" aria-label="Switch wallet" className="flex min-w-0 flex-1 items-center gap-2.5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-panel"><Fingerprint address={wallet.address} size={26} /></span><span className="truncate font-display text-lg font-semibold">{wallet.name ?? "Talon"}</span><span className="rotate-[-90deg] text-mute"><Icon n="back" s={14} /></span></Link>
        <Link href="/search" aria-label="Search" className="grid h-10 w-10 place-items-center rounded-full bg-panel"><Icon n="search" s={18} /></Link>
        <Link href="/send?scan" aria-label="Scan a QR code" className="grid h-10 w-10 place-items-center rounded-full bg-panel"><Icon n="scan" s={18} /></Link>
      </div>
      <HealthNotice address={wallet.address} />
      <BalanceCard address={wallet.address} spendable={state.value?.spendable} txs={txs.value} />
      {state.error && <div className="mt-3"><Notice>{state.error}</Notice></div>}
      {state.value && !state.value.active && <div className="mt-3"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      {!wallet.backedUp && <div className="mt-3"><Strip icon="key" href="/settings/backup" action="Back up">Your backup isn&apos;t tested yet</Strip></div>}
      {installNeeded && <div className="mt-3"><Strip icon="phone" href="/settings/install" action="Install">Install Talon so this phone keeps your key</Strip></div>}
      <nav aria-label="Actions" className="mt-3 grid grid-cols-4 rounded-[32px] bg-panel px-2 py-5">
        {actions.map(([href, icon, label]) => <Link key={href} href={href} className="flex flex-col items-center gap-2 text-[13px] font-medium"><span className="grid h-12 w-12 place-items-center rounded-full bg-raised text-bone"><Icon n={icon} /></span>{label}</Link>)}
      </nav>
      {!!vaults.value?.length && <Link href="/vault" className="mt-3 flex items-center gap-3 rounded-[24px] bg-panel px-4 py-3.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-raised"><Icon n="lock" s={18} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">Vault</span><span className="block text-xs text-mute">{vaults.value.some((v) => v.frozen) ? "Frozen" : vaults.value.some((v) => v.waiting) ? "Something is waiting" : "Daily limit on"}</span></span>
        <span className="whitespace-nowrap text-[15px] font-medium">{sol(vaults.value.reduce((sum, v) => sum + v.balance, 0))} <span className="text-mute">SOL</span></span>
      </Link>}
      <div className="mb-2 mt-6 flex items-baseline justify-between px-1"><h2 className="font-display text-lg font-semibold">Tokens</h2><Link href="/tokens" className="text-sm text-silver">Manage</Link></div>
      <section aria-label="Assets" className="divide-y divide-line rounded-[32px] bg-panel px-5 py-2">
        <Asset href="/send" badge="SOL" name="Solana" note="Test SOL, no real value" amount={state.value ? sol(state.value.spendable) : "–"} symbol="SOL" />
        {held.value?.filter((t) => !hidden.includes(t.mint) && !(t.decimals === 0 && t.amount === 1n)).map((t) => <Asset key={t.mint} href={`/send?asset=${t.mint}`} badge={t.known ? t.symbol : "?"} name={t.known ? t.name : t.symbol} note={t.known ? "Test token, no real value" : "Unverified token. Could be a scam."} amount={formatUnits(t.amount, t.decimals)} symbol={t.known ? t.symbol : ""} />)}
        {extra.map((t) => <Asset key={t.mint} href="/receive" badge={t.known ? t.symbol : "?"} name={t.known ? t.name : t.symbol} note="Watching. You hold none yet." amount="0" symbol={t.known ? t.symbol : ""} />)}
      </section>
      <Link href="/nfts" className="mt-3 flex items-center gap-3 rounded-[24px] bg-panel px-4 py-3.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-raised"><Icon n="image" s={18} /></span><span className="flex-1 text-[15px] font-medium">Collectibles</span><span className="text-mute"><Icon n="chevron" s={16} /></span></Link>
      <div className="mt-6"><ActivityList txs={txs.value} error={txs.error} most={3}>
        <div className="mb-4 flex items-baseline justify-between"><h2 className="font-display text-lg font-semibold">Activity</h2><Link href="/activity" className="text-sm text-silver">See all</Link></div>
      </ActivityList></div>
    </main>
  );
}
