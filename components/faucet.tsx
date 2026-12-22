"use client";
import { useState } from "react";
import { Btn, Icon } from "@/components/ui";
import { askFaucet } from "@/lib/chain";
import { copyText } from "@/lib/copy";

/** Free SOL to try Talon with: from Solana's own faucet in one tap, or its website when that one is busy. */
export function Faucet({ address }: { address: string }) {
  const [at, setAt] = useState<"" | "asking" | "got" | "busy">("");
  return (
    <section className="card rounded-[28px] p-5">
      <h2 className="flex items-center gap-2.5 font-display text-xl font-semibold"><Icon n="drop" s={22} />Get test SOL</h2>
      <p role="status" className="mb-5 mt-1.5 text-silver">{at === "got" ? "1 test SOL is in your wallet." : at === "busy" ? "The one-tap faucet is busy. Solana's website has another: paste your address there and sign in with GitHub." : "Free devnet SOL, to try everything with."}</p>
      {at === "busy" ? <a href="https://faucet.solana.com" target="_blank" rel="noreferrer" onClick={() => void copyText(address)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-bone px-5 font-semibold text-ink">Copy address and open faucet<Icon n="out" s={18} /></a>
        : at === "got" ? <Btn href="/">Go to wallet</Btn>
        : <Btn disabled={at === "asking"} onClick={async () => { setAt("asking"); setAt((await askFaucet(address)) ? "got" : "busy"); }}>{at === "asking" ? "Asking Solana…" : "Get 1 test SOL"}</Btn>}
    </section>
  );
}
