"use client";
import { useEffect, useState } from "react";
import { Btn, Icon } from "@/components/ui";

/** Starts the service worker, once the page is up. */
export function ServiceWorker() {
  useEffect(() => { if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  return null;
}

/** Offers to install Talon, where the browser can, or says how. */
export function Install() {
  const [prompt, setPrompt] = useState<any>(null); const [shown, setShown] = useState<"" | "installed" | "ios" | "other">("");
  useEffect(() => {
    if (matchMedia("(display-mode: standalone)").matches) return setShown("installed");
    setShown(/iphone|ipad/i.test(navigator.userAgent) ? "ios" : "other");
    const keep = (e: Event) => { e.preventDefault(); setPrompt(e); };
    addEventListener("beforeinstallprompt", keep); addEventListener("appinstalled", () => setShown("installed"));
    return () => removeEventListener("beforeinstallprompt", keep);
  }, []);
  if (!shown || shown === "installed") return null;
  return (
    <section className="mt-3 rounded-[28px] bg-panel p-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised"><Icon n="receive" /></span><div><h2 className="font-display text-lg font-semibold">Install Talon</h2><p className="text-sm text-mute">Opens like an app, from your home screen.</p></div></div>
      <div className="mt-4">{prompt ? <Btn onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null); }}>Install</Btn>
        : <p className="text-sm text-silver">{shown === "ios" ? "In Safari, tap Share, then Add to Home Screen." : "Open your browser's menu, then Install app or Add to Home screen."}</p>}</div>
    </section>
  );
}
