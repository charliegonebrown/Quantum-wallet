"use client";
import { Quantum } from "@/components/security";
import { Header } from "@/components/ui";
export default function Page() {
  return (
    <main>
      <Header title="How quantum-safe is this?" back="/settings" />
      <div className="px-5">
        <p className="mb-4 px-1 text-mute">A quantum computer can&apos;t steal from this wallet: there is no ordinary key behind it to break. Here is what that covers, and what it doesn&apos;t.</p>
        <Quantum />
      </div>
    </main>
  );
}
