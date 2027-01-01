"use client";
import { Link } from "@/components/link";
import { ActivityList } from "@/components/activity-list";
import { BalanceCard } from "@/components/balance-card";
import { Activate, Gate } from "@/components/gate";
import { HealthNotice } from "@/components/health";
import { Row, Section } from "@/components/settings";
import { Setup } from "@/components/setup";
import { TokenRow, useShownTokens } from "@/components/token-row";
import { UpdateNotice } from "@/components/updates";
import { Avatar, Icon, IconBtn, Notice } from "@/components/ui";
import { NETWORK } from "@/lib/network";
import { DOTS, usePrivate } from "@/lib/private";
import { brief } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { useVaults } from "@/lib/vault-client";
import { useHistory, useTokens, useWalletState } from "@/lib/wallet";

export default function Page() { return <Gate>{(wallet) => <Home key={wallet.address} wallet={wallet} />}</Gate>; }

const ACTIONS = [["/send", "send", "Send"], ["/receive", "receive", "Receive"], ["/stake", "stake", "Stake"], ["/vault", "vault", "Vault"]] as const;
const Title = ({ children, href, more }: { children: string; href: string; more: string }) => <div className="mb-1 mt-8 flex items-baseline justify-between"><h2 className="font-display text-xl font-semibold">{children}</h2><Link href={href} className="py-1 text-sm text-silver">{more}</Link></div>;

function Home({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address), held = useTokens(wallet.address), activity = useHistory(wallet.address, 15), vaults = useVaults(wallet.address), hide = usePrivate();
  const { tokens, collectibles, watching } = useShownTokens(held.value);
  const inVaults = (vaults.value ?? []).reduce((sum, v) => sum + BigInt(v.balance), 0n);
  const vaultTokens = new Set((vaults.value ?? []).flatMap((v) => v.tokens.filter((t) => t.amount > 0n && t.known).map((t) => t.mint))).size;
  return (
    <main className="flex-1 px-5 pb-4">
      <header className="safe-top flex items-center gap-2">
        <Link href="/wallets" aria-label="Switch wallet" className="flex min-w-0 flex-1 items-center gap-2.5 py-1"><Avatar address={wallet.address} size={40} className="bg-panel" /><span className="truncate font-display text-lg font-semibold">{wallet.name ?? "Talon"}</span><span className="text-mute"><Icon n="down" s={16} /></span></Link>
        <IconBtn icon="search" label="Search" href="/search" />
        <IconBtn icon="scan" label="Scan a QR code" href="/send?scan" />
      </header>
      <HealthNotice address={wallet.address} />
      <UpdateNotice address={wallet.address} />
      <BalanceCard address={wallet.address} spendable={state.value?.spendable} txs={activity.value} />
      {state.error && <div className="mt-3"><Notice quiet={!!state.value}>{state.value ? `${state.error} These are the last numbers Talon saw.` : state.error}</Notice></div>}
      {state.value?.funded && <div className="mt-3"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      <nav aria-label="Actions" className="mt-3 grid grid-cols-4 gap-2">
        {ACTIONS.map(([href, icon, label]) => <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-[22px] bg-panel pb-3 pt-4 text-sm font-medium active:bg-raised"><Icon n={icon} s={22} />{label}</Link>)}
      </nav>
      <Setup wallet={wallet} state={state.value} />

      <Title href="/tokens" more="Manage">Tokens</Title>
      <section aria-label="Tokens">
        <TokenRow symbol="SOL" name="Solana" note={NETWORK.name} amount={state.value && BigInt(state.value.spendable)} />
        {tokens.map((t) => <TokenRow key={t.mint} mint={t.mint} symbol={t.known ? t.symbol : undefined} name={t.known ? t.name : t.symbol} note={t.known ? NETWORK.name : "Unverified. Could be a scam."} amount={t.amount} decimals={t.decimals} />)}
        {watching.map((t) => <TokenRow key={t.mint} mint={t.mint} symbol={t.known ? t.symbol : undefined} name={t.known ? t.name : t.symbol} note="Watching. You hold none yet." amount={0n} />)}
      </section>
      <Section>
        {!!vaults.value?.length && <Row icon="vault" label="Vault" note={vaults.value.some((v) => v.frozen) ? "Frozen" : vaults.value.some((v) => v.waiting || v.tokens.some((t) => t.pocket?.waiting)) ? "Something is waiting" : vaultTokens ? `SOL and ${vaultTokens === 1 ? "1 token" : `${vaultTokens} tokens`}` : "Daily limit on"} value={`${hide ? DOTS : brief(inVaults, 9)} SOL`} href="/vault" />}
        <Row icon="image" label="Collectibles" value={collectibles.length || undefined} href="/nfts" />
      </Section>

      <Title href="/activity" more="See all">Activity</Title>
      <ActivityList address={wallet.address} txs={activity.value} error={activity.error} most={3} days={false} />
    </main>
  );
}
