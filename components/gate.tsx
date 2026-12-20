"use client";
import { useState } from "react";
import { Btn, NetworkTag, Notice } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { activate, useStored } from "@/lib/wallet";

/** Shows `children` once there is a wallet on this device, and a way to make one until then. */
export function Gate({ children }: { children: (wallet: Stored) => React.ReactNode }) {
  const wallet = useStored();
  if (wallet === undefined) return <main className="px-5 pt-5 text-mute" aria-busy="true">Loading…</main>;
  if (wallet) return <>{children(wallet)}</>;
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center justify-between"><span className="font-display text-lg font-semibold">Quantum</span><NetworkTag /></div>
      <h1 className="mt-24 font-display text-4xl font-semibold leading-tight">A Solana wallet held by a post-quantum key</h1>
      <p className="mb-8 mt-4 text-mute">Your Falcon-512 key is made on this device. Only its signature can move your SOL.</p>
      <div className="space-y-2"><Btn href="/create">Create wallet</Btn><Btn href="/create?restore" kind="ghost">Restore from backup</Btn></div>
      <p className="mt-6 text-sm text-mute">Devnet only. Test SOL has no real value.</p>
    </main>
  );
}

export function Activate({ wallet, done }: { wallet: Stored; done: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const go = async () => { setBusy(true); setErr(""); try { await activate(wallet); done(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return <Notice action={<button onClick={go} disabled={busy} className="shrink-0 rounded-[10px] border border-warn/50 px-3 py-2 disabled:opacity-40">{busy ? "Activating…" : "Activate"}</button>}>{err || "Activate this wallet on Solana so it can send. It's free."}</Notice>;
}
