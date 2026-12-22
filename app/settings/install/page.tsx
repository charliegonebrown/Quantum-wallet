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
      <p className="mb-6 text-silver">{apple ? `Safari clears a site's data after about a week without a visit, your key with it. The installed app keeps it. It has storage of its own, so ${wallet ? "restore your wallet there from your backup file" : "install first, then create your wallet in the app"}.` : "Installed, Talon opens from your home screen like any app. Your key stays in this browser's storage, so if you ever clear your browsing data, you'll need your backup file."}</p>
      <Install fresh={!wallet} />
    </Screen>
  );
}
