"use client";
import { Gate } from "@/components/gate";
import { Header, TxRow } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { explorer, useHistory } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Activity wallet={wallet} />}</Gate>; }
function Activity({ wallet }: { wallet: Stored }) {
  const { value, error } = useHistory(wallet.address, 15);
  return (
    <main>
      <Header title="Activity" />
      {value?.length ? <div className="divide-y divide-line px-5">{value.map((t) => <TxRow key={t.id} t={t} />)}</div> : <p className="px-5 text-mute">{error || (value ? "No transactions yet. Receive SOL to get started." : "Loading…")}</p>}
      <p className="px-5 pt-6 text-sm"><a className="text-ice" href={explorer("address", wallet.address)} target="_blank" rel="noreferrer">See the full history on Solana Explorer</a></p>
    </main>
  );
}
