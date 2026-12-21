"use client";
import Link from "next/link";
import { DotFalcon } from "@/components/dot-falcon";
import { supportLink } from "@/lib/support";

const steps = [
  ["Your key is made on your phone", "A Falcon-512 key, locked with your password. It is never sent anywhere, and your backup file is the only other copy."],
  ["You sign every transfer with it", "With your fingerprint or your password. Before anything moves, Solana shows you what will change."],
  ["Solana checks the signature itself", "A program on Solana verifies the Falcon signature before a single lamport leaves. Talon pays the network fee for you, and can't move your funds."],
];
const features = [
  "Send and receive SOL, tokens and NFTs",
  "A vault with a daily limit and a recovery key",
  "A preview from Solana before every transfer",
  "Staking with low-fee validators",
  "Sign in to apps that add Talon Connect",
  "Pay to .sol names",
  "Installs on your home screen",
];

export default function About() {
  return (
    <div className="fixed inset-0 z-20 overflow-y-auto bg-ink text-bone">
      <div className="pointer-events-none fixed inset-0 opacity-[0.22]" style={{ backgroundImage: "radial-gradient(#63636e 1px, transparent 1.2px)", backgroundSize: "22px 22px" }} />
      <div className="relative mx-auto max-w-6xl px-6">
        <header className="flex items-center justify-between py-6">
          <span className="font-display text-xl font-semibold">Talon</span>
          <Link href="/" className="rounded-full bg-bone px-5 py-2.5 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-silver">Open Talon</Link>
        </header>

        <section className="grid items-center gap-6 pb-20 pt-4 md:grid-cols-[1fr_1.1fr] md:pt-10">
          <DotFalcon className="order-first h-[52vh] max-h-[560px] w-full md:order-last md:h-[620px] md:max-h-none" />
          <div>
            <h1 className="font-display text-[clamp(2.6rem,7vw,5.2rem)] font-semibold leading-[0.98] tracking-[-0.03em]">A wallet a quantum computer can&apos;t open.</h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-silver">Talon is a Solana wallet held by a Falcon-512 key, the post-quantum signature NIST chose. There is no ordinary key behind it for a quantum computer to break.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/" className="rounded-full bg-bone px-7 py-4 font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-silver">Open Talon</Link>
              <a href="#how" className="rounded-full border border-raised px-7 py-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-silver">How it works</a>
            </div>
            <p className="mt-5 text-sm text-mute">Public beta on Solana devnet, with test SOL only.</p>
          </div>
        </section>

        <section className="grid gap-8 border-t border-panel py-20 md:grid-cols-[1fr_1.4fr]">
          <h2 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">Why the key matters</h2>
          <div className="max-w-[38rem] space-y-4 text-lg leading-relaxed text-silver">
            <p>Every ordinary Solana wallet is guarded by one Ed25519 key, and on Solana your address is that key&apos;s public half. A large enough quantum computer could work back from it to the private key, and everything it guards.</p>
            <p>Talon&apos;s key is built on lattice maths that no known quantum attack can solve. Breaking it would need something new, not just a bigger machine.</p>
          </div>
        </section>

        <section id="how" className="scroll-mt-6 border-t border-panel py-20">
          <h2 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">How a transfer stays yours</h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            {steps.map(([title, text], i) => (
              <li key={title}>
                <span className="font-display text-5xl font-semibold text-raised">{i + 1}</span>
                <h3 className="mt-3 font-display text-xl font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-mute">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-8 border-t border-panel py-20 md:grid-cols-[1fr_1.4fr]">
          <h2 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">Everything a wallet does</h2>
          <ul className="max-w-[38rem] divide-y divide-panel text-lg">
            {features.map((f) => <li key={f} className="py-3.5 text-silver">{f}</li>)}
          </ul>
        </section>

        <section className="grid gap-8 border-t border-panel py-20 md:grid-cols-[1fr_1.4fr]">
          <h2 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">What it doesn&apos;t cover</h2>
          <div className="max-w-[38rem] space-y-4 text-lg leading-relaxed text-silver">
            <p>Solana&apos;s validators still sign with ordinary keys. Only Solana can change that, and it would affect every wallet alike.</p>
            <p>Talon is a beta on devnet and hasn&apos;t been audited yet. If you lose both your backup file and your password, nobody can get your wallet back. Not even us.</p>
          </div>
        </section>

        <footer className="flex flex-col gap-4 border-t border-panel py-10 text-sm text-mute sm:flex-row sm:items-center sm:justify-between">
          <span>Talon, built by Charliebrown</span>
          <span className="flex gap-6"><a href="https://github.com/charliegonebrown/Quantum-wallet" className="hover:text-bone">Source on GitHub</a><a href={supportLink("About Talon")} className="hover:text-bone">Contact</a><Link href="/" className="hover:text-bone">Open Talon</Link></span>
        </footer>
      </div>
    </div>
  );
}
