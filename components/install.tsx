"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Btn, Icon } from "@/components/ui";
import { isAndroid, isApple, isInstalled, isSafari } from "@/lib/device";
import { askToKeep, readStored } from "@/lib/vault";

// The browser offers to install once, soon after the first page opens, so the offer is kept for whenever it's wanted.
type Offer = Event & { prompt: () => void; userChoice: Promise<unknown> };
let offer: Offer | null = null;
const listeners = new Set<() => void>();
const keep = (next: Offer | null) => { offer = next; listeners.forEach((l) => l()); };
const useOffer = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => offer, () => null);

/** Starts the service worker, asks to keep the wallet stored, and holds on to the browser's offer to install. Once, in the root layout. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    // Asked again each time the installed app opens: the browser may say no at first, and yes once it's in use.
    if (isInstalled() && readStored()) askToKeep();
    const offered = (e: Event) => { e.preventDefault(); keep(e as Offer); }, done = () => keep(null);
    addEventListener("beforeinstallprompt", offered); addEventListener("appinstalled", done);
    return () => { removeEventListener("beforeinstallprompt", offered); removeEventListener("appinstalled", done); };
  }, []);
  return null;
}

/**
 * How to install Talon here: one tap where the browser can, else the steps.
 * Android also has the app as a file (android/). An iPhone gives an installed
 * app storage of its own, so a wallet made in Safari has to be restored there
 * from its backup file. `fresh` is for before there is a wallet, when that
 * step isn't needed.
 */
export function Install({ fresh }: { fresh?: boolean }) {
  const [here, setHere] = useState<"" | "installed" | "apple" | "android" | "other">(""); const [got, setGot] = useState(false); const ready = useOffer();
  useEffect(() => {
    setHere(isInstalled() ? "installed" : isApple() ? "apple" : isAndroid() ? "android" : "other");
    const done = () => setHere("installed");
    addEventListener("appinstalled", done);
    return () => removeEventListener("appinstalled", done);
  }, []);
  if (!here) return null;
  if (here === "installed") return <p role="status" className="flex items-center gap-3 rounded-[24px] bg-panel p-5 font-medium"><Icon n="check" />Talon is installed on this device.</p>;
  const oneTap = ready && <Btn onClick={async () => { ready.prompt(); await ready.userChoice; keep(null); }}><Icon n="download" />Install Talon</Btn>;
  if (here === "android") return (
    <div className="space-y-2">
      {oneTap}
      <Btn kind={oneTap ? "ghost" : "primary"} href="/apk" file onClick={() => setGot(true)}><Icon n="download" />{oneTap ? "Or download the APK file" : "Download the Android app"}</Btn>
      {got ? <div role="status" className="pt-2"><Steps list={["Your browser asks before it downloads any app file. Tap Download anyway, then open the file.", "If Android asks, allow your browser to install apps, and tap Install.", fresh ? "Open Talon and create your wallet there." : "Open Talon. If your wallet isn't there yet, restore it from your backup file."]} /></div>
        : !oneTap && <p className="px-1 pt-2 text-sm text-mute">Or open your browser&apos;s menu, the three dots, and tap Install app or Add to Home screen.</p>}
    </div>
  );
  if (oneTap) return oneTap;
  return <Steps list={here === "apple"
    ? [...(isSafari() ? [] : ["Open this page in Safari."]), "Tap Share, the square with an arrow. If you don't see it, it's behind the three dots.", "Tap Add to Home Screen, then Add. If you see Open as Web App, leave it on.", fresh ? "Open Talon from your Home Screen and create your wallet there." : "Open Talon from your Home Screen, tap Restore from backup, and choose the file you saved."]
    : ["Open your browser's menu, the three dots.", "Tap Install app or Add to Home screen.", "Open Talon from your home screen. Your wallet is there."]} />;
}
export const Steps = ({ list }: { list: string[] }) => <ol className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{list.map((text, i) => <li key={text} className="flex gap-4 py-4"><span className="font-display font-semibold text-mute">{i + 1}</span>{text}</li>)}</ol>;
