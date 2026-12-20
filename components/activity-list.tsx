"use client";
import { useState } from "react";
import { Pills, TxRow } from "@/components/ui";
import type { Tx } from "@/lib/wallet";
const KINDS = ["All", "Received", "Sent"] as const;
export function ActivityList({ txs, error, most, children }: { txs?: Tx[]; error?: string; most?: number; children?: React.ReactNode }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>("All");
  const shown = (txs ?? []).filter((t) => kind === "All" || t.kind === kind.toLowerCase()).slice(0, most);
  return (
    <section className="rounded-[32px] bg-panel p-5">
      {children}
      <Pills options={KINDS} value={kind} onChange={setKind} />
      {shown.length ? <div className="mt-2 divide-y divide-line">{shown.map((t) => <TxRow key={t.id} t={t} />)}</div> : <p className="pb-1 pt-5 text-sm text-mute">{error || (!txs ? "Loading…" : txs.length ? `Nothing ${kind.toLowerCase()} lately.` : "Nothing yet. Receive SOL to get started.")}</p>}
    </section>
  );
}
