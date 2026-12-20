"use client";
import { ActivityList } from "@/components/activity-list";
import { Gate } from "@/components/gate";
import { Header } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { explorer, useHistory } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Activity wallet={wallet} />}</Gate>; }
function Activity({ wallet }: { wallet: Stored }) {
  const { value, error } = useHistory(wallet.address, 15);
  return (
    <main>
      <Header title="Activity" />
      <div className="px-5">
        <ActivityList txs={value} error={error} />
        <p className="pt-6 text-center text-sm"><a className="text-silver" href={explorer("address", wallet.address)} target="_blank" rel="noreferrer">See the full history on Solana Explorer</a></p>
      </div>
    </main>
  );
}
