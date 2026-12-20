"use client";
import { Install } from "@/components/install";
import { Header } from "@/components/ui";
export default function Page() {
  return (
    <main>
      <Header title="Install Talon" back="/settings" />
      <div className="px-5">
        <p className="px-1 text-mute">Your key lives on this phone, in the browser. Browsers can clear a website&apos;s data, and Safari on iPhone does so after about a week without a visit. An installed app keeps it. Your backup file is still the only copy anywhere else.</p>
        <Install always />
      </div>
    </main>
  );
}
