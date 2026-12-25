"use client";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { DotMark } from "@/components/mark";
import { Avatar, Btn, Fault, Field, Icon, Sheet } from "@/components/ui";
import { biometric } from "@/lib/device";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { isLocked, markUnlocked, removeWallet, subscribe, switchWallet, unlock, type Stored } from "@/lib/vault";
import { short, useStored, useWallets } from "@/lib/wallet";

/** When the falcon's first blink is over (globals.css), in ms, and where a tab notes that it has been seen. */
const BLINK = 620, OPENED = "talon/opened";

/**
 * The loading screen while Talon opens. It is in the page as it arrives, so
 * the falcon is there, and blinking, before any script is. Someone opening
 * the app sees that blink out: a fraction of a second on a fast phone, and
 * nothing extra on a slow one. Then the falcon fades into the app, or flies
 * up to its place on the lock screen. `ready` is when what's behind can show.
 */
function Splash({ ready, brief, done }: { ready: boolean; brief: boolean; done: () => void }) {
  const falcon = useRef<HTMLDivElement>(null), end = useRef(done); const [to, setTo] = useState<number | "fade" | null>(null);
  useEffect(() => {
    if (!ready) return;
    const blink = brief || sessionStorage.getItem(OPENED) ? undefined : falcon.current?.getAnimations?.({ subtree: true })[0];
    const left = blink ? Math.max(0, BLINK - Number(blink.currentTime ?? 0)) : 0;
    sessionStorage.setItem(OPENED, "1");
    const go = setTimeout(() => {
      const place = document.getElementById("perch")?.getBoundingClientRect().top;
      setTo(place === undefined ? "fade" : place - falcon.current!.getBoundingClientRect().top);
    }, left), over = setTimeout(() => end.current(), left + 280);
    return () => { clearTimeout(go); clearTimeout(over); };
  }, [ready, brief]);
  return (
    <div role="status" aria-label="Opening Talon" className={`fixed inset-0 z-50 grid place-items-center ${to === null ? "" : "pointer-events-none"}`}>
      <div className={`absolute inset-0 bg-ink transition-opacity duration-200 ${to === null ? "" : "opacity-0"}`} />
      <div ref={falcon} style={typeof to === "number" ? { transform: `translateY(${to}px)` } : undefined} className={`relative transition duration-[250ms] ease-out ${to === "fade" ? "opacity-0" : ""}`}><DotMark size={148} blinks /></div>
    </div>
  );
}

const Lock = createContext({ locked: false, opening: false, open: () => {} });
/** Takes the wallet's owner at their word, once its key has been opened. */
export const useOpenLock = () => useContext(Lock).open;

/** Covers the app until the wallet in use opens it. What other sites and apps ask says for itself what it covers (Behind). */
export function AppLock({ children }: { children: React.ReactNode }) {
  const wallet = useStored(), path = usePathname(); const [locked, setLocked] = useState<boolean | null>(null); const [opening, setOpening] = useState(true);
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
  const ready = wallet !== undefined && locked !== null, popup = path === "/connect", open = () => { markUnlocked(); setLocked(false); };
  return (<Lock.Provider value={{ locked: !!locked, opening, open }}>
    {!ready ? null : wallet && locked && !popup ? <Locked key={wallet.address} wallet={wallet} open={open} opening={opening} /> : children}
    {opening && <Splash ready={ready} brief={popup} done={() => setOpening(false)} />}
  </Lock.Provider>);
}

/** Covers what a site or an app asks, and says who does. Not before `when`. */
export function Behind({ when, asks, children }: { when: boolean; asks: string; children: React.ReactNode }) {
  const { locked, opening, open } = useContext(Lock), wallet = useStored();
  return when && wallet && locked ? <Locked key={wallet.address} wallet={wallet} open={open} opening={opening} asks={asks} /> : children;
}

function Locked({ wallet, open, opening, asks }: { wallet: Stored; open: () => void; opening: boolean; asks?: string }) {
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [finger, setFinger] = useState(false);
  const [sheet, setSheet] = useState<"" | "wallets" | "forgot">(""); const others = useWallets().filter((w) => w.address !== wallet.address);
  useEffect(() => setFinger(hasPasskey(wallet.address)), [wallet]);
  const go = async (key: () => Promise<Uint8Array>) => {
    setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60));
    try { (await key()).fill(0); open(); } catch (e) { setFail((e as Error).message); setBusy(false); }
  };
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col px-5">
      <div className="grid flex-1 place-items-center pb-6 pt-16"><div id="perch" className={opening ? "invisible" : ""}><DotMark size={148} blinks={busy} /></div></div>
      <h1 className="text-center font-display text-3xl font-semibold">Talon is locked</h1>
      {asks && <p className="mt-2 break-words text-center text-silver">{asks}</p>}
      <p className="mb-7 mt-2 text-center text-mute">{others.length > 0 ? <button onClick={() => setSheet("wallets")} className="inline-flex items-center gap-1.5 rounded-full py-1 text-silver">{wallet.name ?? "Your wallet"}<Icon n="down" s={15} /></button> : wallet.name ?? "Your wallet"}</p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pw && !busy) void go(() => unlock(wallet, pw)); }}>
        {finger && <Btn disabled={busy} onClick={() => go(() => openWithPasskey(wallet))}><Icon n="finger" />Unlock with {biometric()}</Btn>}
        <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
        <Fault>{fail}</Fault>
        <Btn kind={finger ? "ghost" : "primary"} disabled={busy || !pw} submit>{busy ? "Opening…" : "Unlock"}</Btn>
      </form>
      <button onClick={() => setSheet("forgot")} className="safe-bottom mt-2 py-4 text-sm text-silver">Forgot your password?</button>
      {sheet === "wallets" && <Sheet title="Switch wallet" close={() => setSheet("")}><ul className="pb-2">{others.map((w) => <li key={w.address}><button onClick={() => switchWallet(w.address)} className="flex w-full items-center gap-3 py-3 text-left"><Avatar address={w.address} /><span><span className="block font-medium">{w.name}</span><span className="block font-mono text-xs text-mute">{short(w.address)}</span></span></button></li>)}</ul><p className="pb-3 text-sm text-mute">Each wallet opens with its own password.</p></Sheet>}
      {sheet === "forgot" && <Sheet title="Forgot your password?" close={() => setSheet("")}><Forgot wallet={wallet} finger={finger} popup={!!asks} /></Sheet>}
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
