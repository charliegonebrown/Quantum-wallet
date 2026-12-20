"use client";
import { useEffect, useState } from "react";
import { Btn, Field, Icon, Mark } from "@/components/ui";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { isLocked, markUnlocked, subscribe, unlock } from "@/lib/vault";
import { useStored } from "@/lib/wallet";

/** Covers the app until the wallet in use opens it. */
export function AppLock({ children }: { children: React.ReactNode }) {
  const wallet = useStored(); const [locked, setLocked] = useState<boolean | null>(null);
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [finger, setFinger] = useState(false);
  useEffect(() => {
    const check = () => setLocked(isLocked());
    const used = () => { if (!isLocked()) markUnlocked(); };
    check(); if (!isLocked()) markUnlocked();
    const timer = setInterval(check, 10_000), stop = subscribe(check);
    const shown = () => document.visibilityState === "visible" && check();
    for (const e of ["pointerdown", "keydown"]) addEventListener(e, used, { passive: true });
    document.addEventListener("visibilitychange", shown);
    return () => { clearInterval(timer); stop(); for (const e of ["pointerdown", "keydown"]) removeEventListener(e, used); document.removeEventListener("visibilitychange", shown); };
  }, []);
  useEffect(() => { if (wallet) setFinger(hasPasskey(wallet.address)); }, [wallet]);
  if (wallet === undefined || locked === null) return null;
  if (!wallet || !locked) return <>{children}</>;
  const open = async (key: () => Promise<Uint8Array>) => {
    setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60));
    try { (await key()).fill(0); markUnlocked(); setPw(""); setLocked(false); } catch (e) { setFail((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-ink">
      <main className="mx-auto flex min-h-full max-w-[430px] flex-col px-5 pb-10 pt-24">
        <div className="mx-auto grid h-28 w-28 place-items-center rounded-full card"><Mark size={84} /></div>
        <h1 className="mt-8 text-center font-display text-3xl font-semibold">Talon is locked</h1>
        <p className="mb-8 mt-2 text-center text-mute">{wallet.name ?? "Your wallet"}</p>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pw) void open(() => unlock(wallet, pw)); }}>
          {finger && <Btn disabled={busy} onClick={() => open(() => openWithPasskey(wallet))}><Icon n="finger" />Unlock with fingerprint</Btn>}
          <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
          {fail && <p role="alert" className="text-sm text-warn">{fail}</p>}
          <Btn kind={finger ? "ghost" : "primary"} disabled={busy || !pw} onClick={() => open(() => unlock(wallet, pw))}>{busy ? "Opening…" : "Unlock"}</Btn>
        </form>
      </main>
    </div>
  );
}
