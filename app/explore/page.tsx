"use client";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { Row, Section } from "@/components/settings";
import { Btn, Header, Icon } from "@/components/ui";
import { copyText } from "@/lib/copy";
import type { Stored } from "@/lib/vault";

export default function Page() { return <Gate>{(wallet) => <Explore wallet={wallet} />}</Gate>; }
function Explore({ wallet }: { wallet: Stored }) {
  const [copied, setCopied] = useState("");
  return (
    <main>
      <Header title="Explore" />
      <div className="px-5 pb-6">
        <section className="rounded-[28px] card p-5">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-raised"><Icon n="drop" /></span>
          <h2 className="mt-4 font-display text-xl font-semibold">Get test SOL</h2>
          <p className="mt-1 text-sm text-silver">Solana&apos;s faucet gives free devnet SOL to try Talon with. Copy your address, then paste it there. It asks you to sign in with GitHub.</p>
          <div className="mt-5 space-y-2">
            <Btn onClick={async () => setCopied(await copyText(wallet.address) ? "Address copied" : "Couldn't copy. Use Receive instead.")}><Icon n={copied === "Address copied" ? "check" : "copy"} s={18} />{copied || "Copy my address"}</Btn>
            <a href="https://faucet.solana.com" target="_blank" rel="noreferrer" className="flex w-full items-center justify-center rounded-full bg-panel py-4 text-[15px] font-semibold text-bone">Open the Solana faucet</a>
          </div>
        </section>
        <Section title="Earn">
          <Row icon="clock" label="Stake SOL" note="Earn by lending SOL to a validator" href="/stake" />
          <Row icon="lock" label="Vault" note="A daily limit, and a way back if your phone is stolen" href="/vault" />
        </Section>
        <Section title="Apps that work with Talon">
          <Row icon="link" label="Demo app" note="Try connecting Talon to a site" href="/try" />
          <Row icon="pen" label="Add Talon to your app" note="One line of code" href="/apps" />
        </Section>
        <Section title="Learn">
          <Row icon="shield" label="How quantum-safe is this?" href="/settings/quantum" />
          <Row icon="info" label="About Talon" href="/about" />
        </Section>
      </div>
    </main>
  );
}
