"use client";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Btn, IconBtn, Screen, ago } from "@/components/ui";
import { readSites, removeSite, type Site } from "@/lib/app-client";
import type { Stored } from "@/lib/vault";

export default function Page() { return <Gate>{(wallet) => <Apps wallet={wallet} />}</Gate>; }
const Code = ({ children }: { children: string }) => <pre className="mt-3 overflow-x-auto rounded-2xl bg-ink p-4 font-mono text-xs">{children}</pre>;
function Apps({ wallet }: { wallet: Stored }) {
  const here = typeof location === "undefined" ? "" : location.origin;
  const [sites, setSites] = useState<Site[]>([]);
  useEffect(() => { const read = () => setSites(readSites().filter((s) => s.address === wallet.address)); read(); addEventListener("storage", read); return () => removeEventListener("storage", read); }, [wallet.address]);
  return (
    <Screen title="Connected apps" back="/settings">
      {sites.length ? (
        <ul>{sites.map((s) => (
          <li key={s.origin} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.origin.replace(/^[a-z-]+:\/\//, "")}</span><span className="block text-sm text-mute">Connected {ago(s.since / 1000)}</span></span>
            <IconBtn icon="trash" label={`Disconnect ${s.origin}`} onClick={() => removeSite(s.origin, s.address)} plain /></li>
        ))}</ul>
      ) : <p>No apps are connected to this wallet.</p>}
      <p className="mt-3 text-sm text-mute">A connected app sees your address and can ask you to approve transactions. Nothing moves until you approve it in Talon. Disconnecting stops even the asking.</p>
      <section className="mt-7 rounded-[24px] bg-panel p-5">
        <h2 className="font-display text-lg font-semibold">For app makers</h2>
        <p className="mt-1 text-silver">Add this line to a site, and Talon appears in its wallet list. People with Talon&apos;s extension or Android app don&apos;t need it. Devnet only.</p>
        <Code>{`<script src="${here}/connect.js"></script>`}</Code>
        <p className="mt-5 text-silver">To sign people in, ask with a code from your server. Then check the answer there with <a className="underline underline-offset-4" href="/sign-in.mjs" target="_blank" rel="noreferrer">this file</a>, which says how.</p>
        <Code>{`const { signature } = await wallet
  .features["talon:signIn"]
  .signIn({ nonce });`}</Code>
        <div className="mt-4"><Btn href="/try">Try it on a demo app</Btn></div>
      </section>
    </Screen>
  );
}
