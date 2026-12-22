"use client";
/** When a screen breaks: say so, and offer a way on. The key and the funds are not touched by it. */
import { useEffect } from "react";
import { Mark } from "@/components/mark";
import { Btn } from "@/components/ui";
import { supportLink } from "@/lib/support";
export default function Broken({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-[430px] flex-1 flex-col items-center justify-center px-5 text-center">
      <Mark size={72} />
      <h1 className="mt-6 font-display text-2xl font-semibold">This screen stopped working</h1>
      <p className="mb-7 mt-2 text-silver">Your wallet and your funds are fine. Try the screen again, or go back to your wallet.</p>
      <div className="w-full space-y-2"><Btn onClick={reset}>Try again</Btn><Btn kind="ghost" onClick={() => location.assign("/")}>Go to wallet</Btn></div>
      <a href={supportLink(`Talon stopped working: ${error.message.slice(0, 120)}`)} className="mt-3 min-h-11 py-3 text-sm text-silver">Tell us about it</a>
    </main>
  );
}
