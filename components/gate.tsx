"use client";
import { Link } from "@/components/link";
import { useEffect, useRef, useState } from "react";
import { DotFalcon } from "@/components/dot-falcon";
import { Mark } from "@/components/mark";
import { Btn, Chip, Icon, Notice } from "@/components/ui";
import type { WalletState } from "@/lib/chain";
import { copyText } from "@/lib/copy";
import { isApple, isInApp, isInstalled } from "@/lib/device";
import type { Stored } from "@/lib/vault";
import { activate, useStored } from "@/lib/wallet";

/** Shows `children` once there is a wallet on this device, and a way to make one until then. */
export function Gate({ children }: { children: (wallet: Stored) => React.ReactNode }) {
  const wallet = useStored();
  if (wallet === undefined) return null;
  return wallet ? <>{children(wallet)}</> : <Welcome />;
}

function Welcome() {
  const [place, setPlace] = useState<"" | "app" | "apple">(""); const [copied, setCopied] = useState(false);
  useEffect(() => setPlace(isInApp() ? "app" : isApple() && !isInstalled() ? "apple" : ""), []);
  return (
    <main className="flex flex-1 flex-col px-5">
      <div className="safe-top flex items-center gap-2.5"><Mark size={28} /><span className="font-display text-lg font-semibold">Talon</span></div>
      <DotFalcon className="min-h-[clamp(120px,24dvh,240px)] w-full flex-1" />
      <h1 className="font-display text-balance text-[clamp(27px,8.2vw,32px)] font-semibold leading-[1.1] tracking-tight">A Solana wallet held by a <span className="whitespace-nowrap">post-quantum</span> key</h1>
      <p className="mt-3 text-silver">Your Falcon-512 key is made on this device, and only its signature can move your SOL.</p>
      <div className="safe-bottom mt-6 space-y-2">
        {place === "app" && <Notice action={<Chip onClick={async () => setCopied(await copyText(location.origin))}>{copied ? "Copied" : "Copy link"}</Chip>}>You&apos;re inside another app&apos;s browser, which can lose your wallet. Open Talon in Chrome or Safari first.</Notice>}
        {place === "apple" && <Notice quiet action={<Chip href="/settings/install">Show me</Chip>}>On iPhone, install Talon first. A wallet made in Safari stays in Safari.</Notice>}
        <Btn href="/create">Create wallet</Btn>
        <Btn href="/create?restore" kind="ghost">Restore from backup</Btn>
        <p className="pt-3 text-center text-sm text-mute">Runs on Solana devnet, with test SOL. <Link href="/about" className="whitespace-nowrap text-silver underline underline-offset-4">What is Talon?</Link></p>
      </div>
    </main>
  );
}

/** The least SOL that turns a wallet on, rounded up: a little too small would not do. */
export const firstDeposit = (state: WalletState) => (Math.ceil(state.deposit / 1e5) / 1e4).toFixed(4);

/** Until the account exists on chain. It activates itself once its deposit is there. */
export function Activate({ wallet, state, done }: { wallet: Stored; state: WalletState; done: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const started = useRef(false);
  const go = async () => { setBusy(true); setErr(""); try { await activate(wallet); done(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  useEffect(() => { if (state.funded && !started.current) { started.current = true; void go(); } });
  if (state.active) return null;
  if (!state.funded) return <Notice quiet action={<Chip href="/receive">Add SOL</Chip>}>Your wallet turns on with its first {firstDeposit(state)} SOL.</Notice>;
  if (busy || !err) return <p role="status" className="flex items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-sm text-silver"><Icon n="clock" s={18} />Turning your wallet on…</p>;
  return <Notice action={<Chip onClick={go}>Try again</Chip>}>{err}</Notice>;
}
