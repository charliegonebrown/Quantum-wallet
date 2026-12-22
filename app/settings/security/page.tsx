"use client";
import { Gate } from "@/components/gate";
import { FingerprintLock, LockTimer } from "@/components/security";
import { Screen } from "@/components/ui";
export default function Page() {
  return <Gate>{(wallet) => <Screen title="App lock and fingerprint" back="/settings"><div className="space-y-3"><FingerprintLock wallet={wallet} /><LockTimer /></div></Screen>}</Gate>;
}
