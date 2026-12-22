"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Btn, Icon } from "@/components/ui";
import { isApple, isInstalled, isSafari } from "@/lib/device";

// The browser offers to install once, soon after the first page opens, so the offer is kept for whenever it's wanted.
type Offer = Event & { prompt: () => void; userChoice: Promise<unknown> };
let offer: Offer | null = null;
const listeners = new Set<() => void>();
const keep = (next: Offer | null) => { offer = next; listeners.forEach((l) => l()); };
const useOffer = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => offer, () => null);

/** Starts the service worker, and keeps the browser's offer to install. Once, in the root layout. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const offered = (e: Event) => { e.preventDefault(); keep(e as Offer); }, done = () => keep(null);
    addEventListener("beforeinstallprompt", offered); addEventListener("appinstalled", done);
    return () => { removeEventListener("beforeinstallprompt", offered); removeEventListener("appinstalled", done); };
  }, []);
  return null;
}

/**
 * How to install Talon here: one tap where the browser can, else the steps.
 * An iPhone gives an installed app storage of its own, so a wallet made in
 * Safari has to be restored there from its backup file. `fresh` is for before
 * there is a wallet, when that step isn't needed.
 */
export function Install({ fresh }: { fresh?: boolean }) {
  const [here, setHere] = useState<"" | "installed" | "apple" | "other">(""); const ready = useOffer();
  useEffect(() => {
    setHere(isInstalled() ? "installed" : isApple() ? "apple" : "other");
    const done = () => setHere("installed");
    addEventListener("appinstalled", done);
    return () => removeEventListener("appinstalled", done);
  }, []);
  if (!here) return null;
  if (here === "installed") return <p role="status" className="flex items-center gap-3 rounded-[24px] bg-panel p-5 font-medium"><Icon n="check" />Talon is installed on this device.</p>;
  if (ready) return <Btn onClick={async () => { ready.prompt(); await ready.userChoice; keep(null); }}><Icon n="download" />Install Talon</Btn>;
  const steps = here === "apple"
    ? [...(isSafari() ? [] : ["Open this page in Safari."]), "Tap Share, the square with an arrow. If you don't see it, it's behind the three dots.", "Tap Add to Home Screen, then Add. If you see Open as Web App, leave it on.", fresh ? "Open Talon from your Home Screen and create your wallet there." : "Open Talon from your Home Screen, tap Restore from backup, and choose the file you saved."]
    : ["Open your browser's menu, the three dots.", "Tap Install app or Add to Home screen.", "Open Talon from your home screen. Your wallet is there."];
  return <ol className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{steps.map((text, i) => <li key={text} className="flex gap-4 py-4"><span className="font-display font-semibold text-mute">{i + 1}</span>{text}</li>)}</ol>;
}
