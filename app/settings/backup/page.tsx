"use client";
import { Gate } from "@/components/gate";
import { BackupPanel, RemoveWallet } from "@/components/security";
import { Avatar, Screen } from "@/components/ui";
import { short } from "@/lib/wallet";
export default function Page() {
  return <Gate>{(wallet) => (
    <Screen title="Backup" back="/settings">
      <div className="mb-7 flex items-center gap-3"><Avatar address={wallet.address} /><p><span className="block font-medium">{wallet.name ?? "Your wallet"}</span><span className="block font-mono text-sm text-mute">{short(wallet.address)}</span></p></div>
      <BackupPanel wallet={wallet} />
      <RemoveWallet wallet={wallet} />
    </Screen>
  )}</Gate>;
}
