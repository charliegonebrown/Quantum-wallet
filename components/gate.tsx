"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { WalletState } from "@/lib/chain";
import { Btn, Mark, Strip } from "@/components/ui";
import type { Stored } from "@/lib/vault";
import { activate, useStored } from "@/lib/wallet";

/** Shows `children` once there is a wallet on this device, and a way to make one until then. */
export function Gate({ children }: { children: (wallet: Stored) => React.ReactNode }) {
  const wallet = useStored();
  if (wallet === undefined) return <main className="px-5 pt-5 text-mute" aria-busy="true">Loading…</main>;
  if (wallet) return <>{children(wallet)}</>;
  return (
    <main className="px-5 pt-5">
      <div className="flex items-center justify-between"><span className="font-display text-lg font-semibold">Talon</span></div>
      <div className="mt-5 grid h-64 place-items-center rounded-[32px] card"><Mark size={208} /></div>
      <h1 className="mt-7 font-display text-4xl font-semibold leading-tight">A Solana wallet held by a post-quantum key</h1>
      <p className="mb-6 mt-3 text-mute">Your Falcon-512 key is made on this device. Only its signature can move your SOL.</p>
      <div className="space-y-2"><Btn href="/create">Create wallet</Btn><Btn href="/create?restore" kind="ghost">Restore from backup</Btn></div>
      <p className="mt-6 text-sm text-mute">Devnet only. Test SOL has no real value. <Link href="/about" className="text-silver underline">What is Talon?</Link></p>
    </main>
  );
}

/** Until the account exists on chain. It activates itself once its deposit is there. */
export function Activate({ wallet, state, done }: { wallet: Stored; state: WalletState; done: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const started = useRef(false);
  const go = async () => { setBusy(true); setErr(""); try { await activate(wallet); done(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  useEffect(() => { if (state.funded && !started.current) { started.current = true; void go(); } });
  // Rounded up: a deposit a little too small would not activate it.
  if (!state.funded) return <Strip icon="key" href="/receive" action="Add SOL">Activate with <span className="font-semibold">{(Math.ceil(state.deposit / 1e5) / 1e4).toFixed(4)} SOL</span></Strip>;
  if (busy || !err) return <Strip icon="clock">Activating your wallet…</Strip>;
  return <Strip icon="key" onClick={go} action="Try again">{err}</Strip>;
}
