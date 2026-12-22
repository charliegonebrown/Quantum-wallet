"use client";
import { Quantum } from "@/components/security";
import { Screen } from "@/components/ui";
export default function Page() {
  return (
    <Screen title="How quantum-safe is this?" back="/settings">
      <p className="mb-6 text-silver">A quantum computer can&apos;t steal from this wallet: there is no ordinary key behind it to break. Here is what that covers, and what it doesn&apos;t.</p>
      <Quantum />
    </Screen>
  );
}
