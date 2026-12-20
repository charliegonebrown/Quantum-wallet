"use client";
import { Gate } from "@/components/gate";
import { BackupPanel, RemoveWallet } from "@/components/security";
import { AddressBlock, Fingerprint, Header } from "@/components/ui";
export default function Page() {
  return <Gate>{(wallet) => (
    <main>
      <Header title="Backup" back="/settings" />
      <div className="px-5">
        <div className="mb-8 flex items-center gap-4"><Fingerprint address={wallet.address} size={64} /><AddressBlock address={wallet.address} /></div>
        <BackupPanel wallet={wallet} />
        <RemoveWallet wallet={wallet} />
      </div>
    </main>
  )}</Gate>;
}
