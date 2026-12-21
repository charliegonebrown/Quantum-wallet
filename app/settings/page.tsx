"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Row, Section } from "@/components/settings";
import { Fingerprint, Header, Icon } from "@/components/ui";
import { readSites } from "@/lib/app-client";
import { hasPasskey } from "@/lib/passkey";
import { lockAfter, type Stored } from "@/lib/vault";
import { SUPPORT, supportLink } from "@/lib/support";
import { short, useWallets } from "@/lib/wallet";

export default function Page() { return <Gate>{(wallet) => <Settings wallet={wallet} />}</Gate>; }
function Settings({ wallet }: { wallet: Stored }) {
  const wallets = useWallets();
  const [local, setLocal] = useState<{ lock: number; finger: boolean; apps: number; installed: boolean } | null>(null);
  useEffect(() => setLocal({ lock: lockAfter(), finger: hasPasskey(wallet.address), apps: readSites().filter((s) => s.address === wallet.address).length, installed: matchMedia("(display-mode: standalone)").matches }), [wallet.address]);
  const lock = local ? (local.lock === 0 ? "Off" : `${local.lock / 60} min`) : "";
  return (
    <main>
      <Header title="Settings" />
      <div className="px-5 pb-6">
        <Link href="/wallets" className="flex items-center gap-3 rounded-[24px] bg-panel p-4">
          <Fingerprint address={wallet.address} size={44} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{wallet.name ?? "Your wallet"}</span><span className="block font-mono text-xs text-mute">{short(wallet.address)}</span></span>
          <span className="text-sm text-mute">{wallets.length > 1 ? `${wallets.length} wallets` : "Manage"}</span>
          <span className="text-mute"><Icon n="chevron" s={16} /></span>
        </Link>
        <Section title="Security">
          <Row icon="download" label="Backup" value={wallet.backedUp ? "Tested" : "Not tested"} warn={!wallet.backedUp} href="/settings/backup" />
          <Row icon="lock" label="App lock and fingerprint" value={local ? `${lock}${local.finger ? " · Fingerprint" : ""}` : ""} href="/settings/security" />
          <Row icon="shield" label="How quantum-safe is this?" href="/settings/quantum" />
        </Section>
        <Section title="Wallet">
          <Row icon="person" label="Contacts" href="/contacts" />
          <Row icon="coins" label="Tokens" value="Hide or close" href="/tokens" />
          <Row icon="link" label="Connected apps" value={local?.apps ? String(local.apps) : "None"} href="/apps" />
          <Row icon="pen" label="Signed messages" href="/message" />
        </Section>
        <Section title="Network">
          <Row icon="globe" label="Network" value="Solana Devnet" href="/settings/network" />
        </Section>
        <Section title="Help">
          <Row icon="mail" label="Contact support" note={SUPPORT} href={supportLink()} />
        </Section>
        <Section title="This device">
          <Row icon="phone" label="Install Talon" value={local?.installed ? "Installed" : "Recommended"} warn={local ? !local.installed : false} href="/settings/install" />
        </Section>
        <p className="mt-8 text-center text-xs text-mute">Talon · Built by Charliebrown</p>
      </div>
    </main>
  );
}
