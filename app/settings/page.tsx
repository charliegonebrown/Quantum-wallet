"use client";
import { Link } from "@/components/link";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Row, Section } from "@/components/settings";
import { Avatar, Icon, Screen } from "@/components/ui";
import { readSites } from "@/lib/app-client";
import { isInstalled } from "@/lib/device";
import { NETWORK } from "@/lib/network";
import { hasPasskey } from "@/lib/passkey";
import { setPrivate, usePrivate } from "@/lib/private";
import { supportLink } from "@/lib/support";
import { hasSay, useUpdates, waitingFor } from "@/lib/updates";
import { lockAfter, lockNow, type Stored } from "@/lib/vault";
import { short, useWallets } from "@/lib/wallet";

export default function Page() { return <Gate>{(wallet) => <Settings wallet={wallet} />}</Gate>; }
function Settings({ wallet }: { wallet: Stored }) {
  const wallets = useWallets(), hide = usePrivate(), updates = useUpdates(wallet.address).value, waits = updates ? waitingFor(updates, wallet.address).length : 0, say = hasSay(updates, wallet.address);
  const [local, setLocal] = useState<{ lock: number; finger: boolean; apps: number; installed: boolean } | null>(null);
  useEffect(() => setLocal({ lock: lockAfter(), finger: hasPasskey(wallet.address), apps: readSites().filter((s) => s.address === wallet.address).length, installed: isInstalled() }), [wallet.address]);
  return (
    <Screen title="Settings">
      <Link href="/wallets" className="flex items-center gap-3 rounded-[24px] bg-panel p-4 active:bg-raised">
        <Avatar address={wallet.address} size={48} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{wallet.name ?? "Your wallet"}</span><span className="block font-mono text-sm text-mute">{short(wallet.address)}</span></span>
        {wallets.length > 1 && <span className="text-sm text-mute">{wallets.length} wallets</span>}<span className="text-mute"><Icon n="chevron" s={16} /></span>
      </Link>
      <Section title="Security">
        <Row icon="download" label="Backup" value={wallet.backedUp ? "Tested" : "Not tested"} warn={!wallet.backedUp} href="/settings/backup" />
        <Row icon="finger" label="App lock and fingerprint" value={local ? (local.lock ? `${local.lock / 60} min` : "Off") + (local.finger ? ", on" : "") : ""} href="/settings/security" />
        <Row icon="key" label="Change password" href="/settings/password" />
        <Row icon="shield" label="How quantum-safe is this?" href="/settings/quantum" />
        <Row icon="lock" label="Lock Talon now" onClick={lockNow} />
      </Section>
      <Section title="Wallet">
        <Row icon="person" label="Contacts" href="/contacts" />
        <Row icon="coins" label="Tokens" href="/tokens" />
        <Row icon="link" label="Connected apps" value={local?.apps || undefined} href="/apps" />
        <Row icon="pen" label="Signed messages" href="/message" />
        <Row icon={hide ? "eyeOff" : "eye"} label="Balances" value={hide ? "Hidden" : "Shown"} onClick={() => setPrivate(!hide)} />
      </Section>
      <Section title="Talon">
        <Row icon="globe" label="Network" value={`Solana ${NETWORK.name}`} href="/settings/network" />
        {(say || !!updates?.proposals.length) && <Row icon="cube" label="Program updates" value={waits ? `${waits} waiting` : updates!.proposals.some((p) => p.state === "approved") ? "On its way" : say ? "None waiting" : "Proposed"} href="/settings/programs" />}
        <Row icon="phone" label="Install Talon" value={local ? (local.installed ? "Installed" : "Not installed") : ""} href="/settings/install" />
        <Row icon="mail" label="Contact support" href={supportLink()} />
        <Row icon="info" label="About Talon" href="/about" />
      </Section>
      <p className="mt-8 text-center text-sm text-mute">Built by Charliebrown</p>
    </Screen>
  );
}
