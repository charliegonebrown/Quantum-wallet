"use client";
import { useCallback } from "react";
import { Header, Icon } from "@/components/ui";
import { useLive } from "@/lib/wallet";

type Health = { stopped: boolean; providers: number };
export default function Page() {
  const load = useCallback(async () => (await (await fetch("/api/health")).json()) as Health, []);
  const { value, error } = useLive<Health>(load, 30);
  const option = (name: string, note: string, on: boolean) => (
    <li className={`flex items-center gap-3 px-4 py-4 ${on ? "" : "opacity-45"}`} aria-disabled={!on}>
      <span className="min-w-0 flex-1"><span className="block text-[15px]">{name}</span><span className="block text-xs text-mute">{note}</span></span>
      {on && <span className="grid h-7 w-7 place-items-center rounded-full bg-bone text-ink"><Icon n="check" s={16} /></span>}
    </li>
  );
  return (
    <main>
      <Header title="Network" back="/settings" />
      <div className="px-5">
        <ul className="divide-y divide-line overflow-hidden rounded-[24px] bg-panel" aria-label="Networks">
          {option("Solana Devnet", "Test SOL, with no real value", true)}
          {option("Solana Mainnet", "After the security audit", false)}
        </ul>
        <h2 className="mb-2 mt-6 px-1 text-xs font-semibold uppercase tracking-wider text-mute">Status</h2>
        <dl className="divide-y divide-line rounded-[24px] bg-panel px-4 text-[15px]">
          <div className="flex justify-between py-3.5"><dt>Solana</dt><dd className={value?.stopped ? "text-warn" : "text-mute"}>{value ? (value.stopped ? "Stopped" : "Running") : error ? "Can't reach it" : "Checking…"}</dd></div>
          <div className="flex justify-between py-3.5"><dt>Data checked against</dt><dd className="text-mute">{value ? `${value.providers} ${value.providers === 1 ? "provider" : "providers"}` : "…"}</dd></div>
        </dl>
        <p className="mt-3 px-1 text-sm text-mute">Talon tells you on the home screen if Solana stops, or if data providers disagree about your wallet.</p>
      </div>
    </main>
  );
}
