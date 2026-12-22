"use client";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Btn, IconBtn, Screen, ago } from "@/components/ui";
import { readSites, removeSite, type Site } from "@/lib/app-client";
import type { Stored } from "@/lib/vault";

export default function Page() { return <Gate>{(wallet) => <Apps wallet={wallet} />}</Gate>; }
function Apps({ wallet }: { wallet: Stored }) {
  const [sites, setSites] = useState<Site[]>([]);
  useEffect(() => { const read = () => setSites(readSites().filter((s) => s.address === wallet.address)); read(); addEventListener("storage", read); return () => removeEventListener("storage", read); }, [wallet.address]);
  return (
    <Screen title="Connected apps" back="/settings">
      {sites.length ? (
        <ul>{sites.map((s) => (
          <li key={s.origin} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.origin.replace(/^https?:\/\//, "")}</span><span className="block text-sm text-mute">Connected {ago(s.since / 1000)}</span></span>
            <IconBtn icon="trash" label={`Disconnect ${s.origin}`} onClick={() => removeSite(s.origin, s.address)} plain /></li>
        ))}</ul>
      ) : <p>No apps are connected to this wallet.</p>}
      <p className="mt-3 text-sm text-mute">A connected app sees your address and can ask you to approve transactions. Nothing moves until you approve it in Talon. Disconnecting stops even the asking.</p>
      <section className="mt-7 rounded-[24px] bg-panel p-5">
        <h2 className="font-display text-lg font-semibold">For app makers</h2>
        <p className="mt-1 text-silver">Add this line to a site, and Talon appears in its wallet list. Devnet only.</p>
        <pre className="mt-3 overflow-x-auto rounded-2xl bg-ink p-4 font-mono text-xs">{`<script src="${typeof location === "undefined" ? "" : location.origin}/connect.js"></script>`}</pre>
        <div className="mt-4"><Btn href="/try">Try it on a demo app</Btn></div>
      </section>
    </Screen>
  );
}
