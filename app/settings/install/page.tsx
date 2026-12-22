"use client";
import { useEffect, useState } from "react";
import { Install } from "@/components/install";
import { Screen } from "@/components/ui";
import { isApple } from "@/lib/device";
import { useStored } from "@/lib/wallet";
export default function Page() {
  const wallet = useStored(); const [apple, setApple] = useState(false);
  useEffect(() => setApple(isApple()), []);
  return (
    <Screen title="Install Talon" back={wallet ? "/settings" : "/"}>
      <p className="mb-6 text-silver">{apple ? `Safari clears a site's data after about a week without a visit, your key with it. The installed app keeps it. It has storage of its own, so ${wallet ? "restore your wallet there from your backup file" : "install first, then create your wallet in the app"}.` : "Your key lives in this browser, and browsers can clear a site's data. Installed, Talon keeps it, and opens from your home screen like any app."}</p>
      <Install fresh={!wallet} />
    </Screen>
  );
}
