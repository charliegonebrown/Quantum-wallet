"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { WalletState } from "@/lib/chain";
import { Btn, Mark, NetworkTag, Notice } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { activate, sol, useStored } from "@/lib/wallet";

/** Shows `children` once there is a wallet on this device, and a way to make one until then. */
export function Gate({ children }: { children: (wallet: Stored) => React.ReactNode }) {
  const wallet = useStored();
  if (wallet === undefined) return <main className="px-5 pt-5 text-mute" aria-busy="true">Loading…</main>;
  if (wallet) return <>{children(wallet)}</>;
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center justify-between"><span className="font-display text-lg font-semibold">Quantum</span><NetworkTag /></div>
      <div className="mt-5 grid h-64 place-items-center rounded-[32px] bg-gold text-ink"><Mark size={208} /></div>
      <h1 className="mt-7 font-display text-4xl font-semibold leading-tight">A Solana wallet held by a post-quantum key</h1>
      <p className="mb-6 mt-3 text-mute">Your Falcon-512 key is made on this device. Only its signature can move your SOL.</p>
      <div className="space-y-2"><Btn href="/create">Create wallet</Btn><Btn href="/create?restore" kind="ghost">Restore from backup</Btn></div>
      <p className="mt-6 text-sm text-mute">Devnet only. Test SOL has no real value.</p>
    </main>
  );
}

/** Until the account exists on chain. It activates itself once its deposit is there. */
export function Activate({ wallet, state, done }: { wallet: Stored; state: WalletState; done: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const started = useRef(false);
  const go = async () => { setBusy(true); setErr(""); try { await activate(wallet); done(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  useEffect(() => { if (state.funded && !started.current) { started.current = true; void go(); } });
  if (!state.funded) return <Notice action={<Link href="/receive" className="shrink-0 rounded-full bg-warn px-4 py-2 font-semibold text-ink">Receive</Link>}>Receive SOL to activate this wallet. Solana keeps {sol(state.deposit)} SOL of it as a deposit.</Notice>;
  return <Notice action={!busy && <button onClick={go} className="shrink-0 rounded-full bg-warn px-4 py-2 font-semibold text-ink">Activate</button>}>{busy ? "Activating your wallet…" : err || "Activate this wallet so it can send."}</Notice>;
}
