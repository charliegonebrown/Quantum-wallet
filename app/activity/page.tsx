"use client";
import { useState } from "react";
import { ActivityList } from "@/components/activity-list";
import { Gate } from "@/components/gate";
import { Btn, Pills, Screen } from "@/components/ui";
import { useHidden } from "@/lib/hidden";
import type { Stored } from "@/lib/vault";
import { explorer, useHistory } from "@/lib/wallet";
const KINDS = ["All", "Received", "Sent"] as const;
export default function Page() { return <Gate>{(wallet) => <Activity wallet={wallet} />}</Gate>; }
function Activity({ wallet }: { wallet: Stored }) {
  const { value, error, older, busy, more } = useHistory(wallet.address, 15); const hidden = useHidden(); const [kind, setKind] = useState<(typeof KINDS)[number]>("All");
  const shown = value?.filter((t) => !(t.mint && hidden.includes(t.mint)) && (kind === "All" || t.kind === kind.toLowerCase()));
  return (
    <Screen title="Activity">
      <Pills label="Show" options={KINDS} value={kind} onChange={setKind} />
      <ActivityList address={wallet.address} txs={shown} error={error} empty={kind === "All" || !value?.length ? undefined : `Nothing ${kind.toLowerCase()} lately.`} />
      {older && <div className="mt-5"><Btn kind="ghost" disabled={busy} onClick={more}>{busy ? "Loading…" : "Show older"}</Btn></div>}
      {!!value?.length && <p className="pt-6 text-center text-sm"><a className="text-silver" href={explorer("address", wallet.address)} target="_blank" rel="noreferrer">Full history on Solana Explorer</a></p>}
    </Screen>
  );
}
