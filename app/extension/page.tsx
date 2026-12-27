"use client";
import { useEffect, useState } from "react";
import { Steps } from "@/components/install";
import { Btn, Icon, Pills, Screen } from "@/components/ui";
import { isAndroid } from "@/lib/device";

const PLACES = ["Android phone", "Computer"] as const;

export default function Page() {
  const [on, setOn] = useState(false); const [place, setPlace] = useState<(typeof PLACES)[number] | null>(null);
  useEffect(() => {
    setPlace(PLACES[isAndroid() ? 0 : 1]);
    // The extension answers from beside the page (extension/bridge.js).
    const heard = (e: MessageEvent) => { if (e.source === window && e.data?.talon === "here") setOn(true); };
    addEventListener("message", heard);
    window.postMessage({ talon: "hello" }, location.origin);
    return () => removeEventListener("message", heard);
  }, []);
  return (
    <Screen title="Talon on every site" back="/explore">
      <p className="mb-5 text-silver">Connect Talon to any Solana site, as you would another wallet. Your key stays in Talon, and nothing moves unless you approve it there.</p>
      {place && <div className="mb-5"><Pills label="Where" options={PLACES} value={place} onChange={setPlace} /></div>}
      {place === "Android phone" && (
        <div className="space-y-4">
          <Steps list={["Download the newest Talon app and open it. It goes over the one you have, and your wallet stays.", "Open a Solana site in Chrome and tap its Connect button.", "Pick Mobile Wallet Adapter. That's what sites call a wallet app. If Chrome asks to reach other apps on this device, allow it.", "Talon opens and shows who asks. Tap Connect, and you're back at the site."]} />
          <Btn href="/apk" file><Icon n="download" />Download the Android app</Btn>
        </div>
      )}
      {place === "Computer" && (on ? <p role="status" className="flex items-center gap-3 rounded-[24px] bg-panel p-5 font-medium"><Icon n="check" />The extension is on. Open a Solana site and pick Talon.</p> : (
        <div className="space-y-4">
          <Steps list={["On your computer, open Talon in Chrome, Edge or Brave. Restore your wallet there from its backup file.", "Download the extension on the same computer, and unzip it.", "Open chrome://extensions and turn on Developer mode. Click Load unpacked, and choose the unzipped folder.", "Open a Solana site and pick Talon in its wallet list."]} />
          <Btn href="/extension.zip" file><Icon n="download" />Download the extension</Btn>
        </div>
      ))}
      <p className="mt-5 px-1 text-sm text-mute">Talon runs on devnet for now. Sites that only work with real SOL can connect to it, but can&apos;t send anything with it yet.</p>
    </Screen>
  );
}
