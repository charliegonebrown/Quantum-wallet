"use client";
import { useEffect, useState } from "react";
import { Steps } from "@/components/install";
import { Btn, Icon, Screen } from "@/components/ui";

export default function Page() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // The extension answers from beside the page (extension/bridge.js).
    const heard = (e: MessageEvent) => { if (e.source === window && e.data?.talon === "here") setOn(true); };
    addEventListener("message", heard);
    window.postMessage({ talon: "hello" }, location.origin);
    return () => removeEventListener("message", heard);
  }, []);
  return (
    <Screen title="Talon on every site" back="/explore">
      <p className="mb-6 text-silver">The browser extension puts Talon in the wallet list of every Solana site, beside the other wallets. Your wallet and its key stay on Talon&apos;s own site, in the same browser.</p>
      {on ? <p role="status" className="flex items-center gap-3 rounded-[24px] bg-panel p-5 font-medium"><Icon n="check" />The extension is on. Open a Solana site and pick Talon.</p> : (
        <div className="space-y-4">
          <Steps list={["On your computer, open Talon in Chrome, Edge or Brave. Restore your wallet there from its backup file.", "Download the extension on the same computer, and unzip it.", "Open chrome://extensions and turn on Developer mode. Click Load unpacked, and choose the unzipped folder.", "Open a Solana site and pick Talon in its wallet list."]} />
          <Btn href="/extension.zip" file><Icon n="download" />Download the extension</Btn>
        </div>
      )}
      <p className="mt-5 px-1 text-sm text-mute">Talon runs on devnet for now. Sites that only work with real SOL will list Talon and connect, but can&apos;t send anything with it yet.</p>
    </Screen>
  );
}
