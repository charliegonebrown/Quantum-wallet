"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DotMark, Mark } from "@/components/mark";
import { Avatar, Btn, Fault, Field, Icon, Sheet } from "@/components/ui";
import { biometric } from "@/lib/device";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { isLocked, markUnlocked, removeWallet, subscribe, switchWallet, unlock, type Stored } from "@/lib/vault";
import { short, useStored, useWallets } from "@/lib/wallet";

/** While the page finds out whether there is a wallet: the mark, not a blank. */
const Splash = () => <div aria-busy="true" className="grid min-h-dvh place-items-center text-bone"><Mark size={72} /></div>;

/** Covers the app until the wallet in use opens it. */
export function AppLock({ children }: { children: React.ReactNode }) {
  const wallet = useStored(), path = usePathname(); const [locked, setLocked] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => setLocked(isLocked());
    const used = () => { if (!isLocked()) markUnlocked(); };
    check(); used();
    const timer = setInterval(check, 10_000), stop = subscribe(check);
    const shown = () => document.visibilityState === "visible" && check();
    for (const e of ["pointerdown", "keydown"]) addEventListener(e, used, { passive: true });
    document.addEventListener("visibilitychange", shown);
    return () => { clearInterval(timer); stop(); for (const e of ["pointerdown", "keydown"]) removeEventListener(e, used); document.removeEventListener("visibilitychange", shown); };
  }, []);
  if (wallet === undefined || locked === null) return <Splash />;
  if (!wallet || !locked) return <>{children}</>;
  return <Locked key={wallet.address} wallet={wallet} open={() => { markUnlocked(); setLocked(false); }} popup={path === "/connect"} />;
}

function Locked({ wallet, open, popup }: { wallet: Stored; open: () => void; popup: boolean }) {
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [finger, setFinger] = useState(false);
  const [sheet, setSheet] = useState<"" | "wallets" | "forgot">(""); const others = useWallets().filter((w) => w.address !== wallet.address);
  useEffect(() => setFinger(hasPasskey(wallet.address)), [wallet]);
  const go = async (key: () => Promise<Uint8Array>) => {
    setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60));
    try { (await key()).fill(0); open(); } catch (e) { setFail((e as Error).message); setBusy(false); }
  };
  return (
    <main className="mx-auto flex min-h-dvh max-w-[430px] flex-col px-5">
      <div className="grid flex-1 place-items-center pb-6 pt-16"><DotMark size={148} /></div>
      <h1 className="text-center font-display text-3xl font-semibold">Talon is locked</h1>
      <p className="mb-7 mt-2 text-center text-mute">{others.length > 0 ? <button onClick={() => setSheet("wallets")} className="inline-flex items-center gap-1.5 rounded-full py-1 text-silver">{wallet.name ?? "Your wallet"}<Icon n="down" s={15} /></button> : wallet.name ?? "Your wallet"}</p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pw && !busy) void go(() => unlock(wallet, pw)); }}>
        {finger && <Btn disabled={busy} onClick={() => go(() => openWithPasskey(wallet))}><Icon n="finger" />Unlock with {biometric()}</Btn>}
        <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
        <Fault>{fail}</Fault>
        <Btn kind={finger ? "ghost" : "primary"} disabled={busy || !pw} onClick={() => go(() => unlock(wallet, pw))}>{busy ? "Opening…" : "Unlock"}</Btn>
      </form>
      <button onClick={() => setSheet("forgot")} className="safe-bottom mt-2 py-4 text-sm text-silver">Forgot your password?</button>
      {sheet === "wallets" && <Sheet title="Switch wallet" close={() => setSheet("")}><ul className="pb-2">{others.map((w) => <li key={w.address}><button onClick={() => switchWallet(w.address)} className="flex w-full items-center gap-3 py-3 text-left"><Avatar address={w.address} /><span><span className="block font-medium">{w.name}</span><span className="block font-mono text-xs text-mute">{short(w.address)}</span></span></button></li>)}</ul><p className="pb-3 text-sm text-mute">Each wallet opens with its own password.</p></Sheet>}
      {sheet === "forgot" && <Sheet title="Forgot your password?" close={() => setSheet("")}><Forgot wallet={wallet} finger={finger} popup={popup} /></Sheet>}
    </main>
  );
}

/** Nobody can reset it, so this says what still works, and lets someone start over. */
function Forgot({ wallet, finger, popup }: { wallet: Stored; finger: boolean; popup: boolean }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-4 pb-2 text-silver">
      <p>Your password never leaves this device, so nobody can reset it for you. Your backup file opens with the password you had when you saved it.</p>
      {finger && <p>Your {biometric()} still opens this wallet. Unlock with it, then move your funds to a new wallet.</p>}
      {popup ? <p>To use another wallet, open Talon itself.</p> : !sure ? <Btn kind="ghost" onClick={() => setSure(true)}>Remove this wallet and start over</Btn> : (<>
        <p className="text-warn">This takes {wallet.name ?? "this wallet"} off this device. Without its backup file and password, its funds are gone for good.</p>
        <Btn kind="danger" onClick={() => removeWallet(wallet.address)}>Remove {wallet.name ?? "this wallet"}</Btn>
      </>)}
    </div>
  );
}
