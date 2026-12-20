"use client";
import { useEffect, useState } from "react";
import { Btn, Icon } from "@/components/ui";

/** Starts the service worker, once the page is up. */
export function ServiceWorker() {
  useEffect(() => { if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  return null;
}

export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const isPhone = () => /iphone|ipad|android/i.test(navigator.userAgent);

/** Offers to install Talon, where the browser can, or says how. With `always`, says so when it is installed. */
export function Install({ always }: { always?: boolean }) {
  const [prompt, setPrompt] = useState<any>(null); const [shown, setShown] = useState<"" | "installed" | "ios" | "other">("");
  useEffect(() => {
    if (isInstalled()) return setShown("installed");
    setShown(/iphone|ipad/i.test(navigator.userAgent) ? "ios" : "other");
    const keep = (e: Event) => { e.preventDefault(); setPrompt(e); };
    const done = () => setShown("installed");
    addEventListener("beforeinstallprompt", keep); addEventListener("appinstalled", done);
    return () => { removeEventListener("beforeinstallprompt", keep); removeEventListener("appinstalled", done); };
  }, []);
  if (!shown) return null;
  if (shown === "installed") return always ? <p role="status" className="mt-5 flex items-center gap-2 rounded-[24px] bg-panel p-5 font-medium"><Icon n="check" />Talon is installed on this device.</p> : null;
  return (
    <section className="mt-5 rounded-[28px] bg-panel p-5">
      {prompt ? <Btn onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); }}>Install Talon</Btn> : shown === "ios" ? (
        <ol className="space-y-3 text-[15px]">
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-raised text-sm font-semibold">1</span>Open Talon in Safari.</li>
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-raised text-sm font-semibold">2</span>Tap Share, the square with an arrow.</li>
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-raised text-sm font-semibold">3</span>Tap Add to Home Screen, then Add.</li>
        </ol>
      ) : <p className="text-[15px] text-silver">Open your browser&apos;s menu (⋮), then tap Install app or Add to Home screen.</p>}
    </section>
  );
}
