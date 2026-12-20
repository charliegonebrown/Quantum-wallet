"use client";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Btn, Header, Icon, ago } from "@/components/ui";
import { readSites, removeSite, type Site } from "@/lib/app-client";
import type { Stored } from "@/lib/vault";

export default function Page() { return <Gate>{(wallet) => <Apps wallet={wallet} />}</Gate>; }
function Apps({ wallet }: { wallet: Stored }) {
  const [sites, setSites] = useState<Site[]>([]);
  useEffect(() => { const read = () => setSites(readSites().filter((s) => s.address === wallet.address)); read(); addEventListener("storage", read); return () => removeEventListener("storage", read); }, [wallet.address]);
  return (
    <main>
      <Header title="Connected apps" back />
      <div className="space-y-4 px-5">
        {sites.length ? (
          <ul className="divide-y divide-line rounded-[32px] bg-panel px-5 py-2">
            {sites.map((s) => (
              <li key={s.origin} className="flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{s.origin.replace(/^https?:\/\//, "")}</span><span className="block text-xs text-mute">Connected {ago(s.since / 1000)}</span></span>
                <button onClick={() => removeSite(s.origin, s.address)} aria-label={`Disconnect ${s.origin}`} className="grid h-10 w-10 place-items-center rounded-full text-mute"><Icon n="trash" s={18} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="px-1 text-mute">No apps are connected to this wallet.</p>}
        <p className="px-1 text-sm text-mute">A connected app sees your address and can ask you to approve transactions. Every transaction still needs your approval in Talon. Disconnecting stops even the asking.</p>
        <section className="rounded-[28px] border border-line p-5">
          <h2 className="font-display text-lg font-semibold">For app makers</h2>
          <p className="mt-1 text-sm text-mute">Add this to a site and Talon appears in its wallet list, like Phantom or Solflare. Devnet only.</p>
          <pre className="mt-3 overflow-x-auto rounded-2xl bg-panel p-3 font-mono text-xs">{`<script src="${typeof location === "undefined" ? "" : location.origin}/connect.js"></script>`}</pre>
          <div className="mt-4"><Btn kind="ghost" href="/try">Try it on a demo app</Btn></div>
        </section>
      </div>
    </main>
  );
}
