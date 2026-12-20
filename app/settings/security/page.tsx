"use client";
import { Gate } from "@/components/gate";
import { FingerprintLock, LockTimer } from "@/components/security";
import { Header } from "@/components/ui";
export default function Page() {
  return <Gate>{(wallet) => (
    <main>
      <Header title="App lock and fingerprint" back="/settings" />
      <div className="space-y-3 px-5"><FingerprintLock wallet={wallet} /><LockTimer /></div>
    </main>
  )}</Gate>;
}
