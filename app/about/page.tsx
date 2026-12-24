"use client";
import { Link } from "@/components/link";
import { DotFalcon } from "@/components/dot-falcon";
import { Mark } from "@/components/mark";
import { supportLink } from "@/lib/support";

const steps = [
  ["Your key is made on your phone", "A Falcon-512 key, locked with your password. It is never sent anywhere, and your backup file is the only other copy."],
  ["You sign every transfer with it", "With your fingerprint or your password. Before anything moves, Solana shows you what will change."],
  ["Solana checks the signature itself", "A program on Solana verifies the Falcon signature before a single lamport leaves. Each transfer costs 0.000005 SOL, the network's own fee, and nobody can move your funds for you."],
];
const features = [
  ["Send and receive", "SOL, tokens and NFTs, to an address, a contact or a .sol name."],
  ["A vault for savings", "For SOL and tokens: a daily limit, a wait for anything bigger, and a recovery file if your phone is stolen."],
  ["No surprises", "Solana previews every transfer, and Talon stops if the answer isn't what you approved."],
  ["Staking", "With low-fee validators, and out again whenever you like."],
  ["Apps", "Connect to Solana sites and sign in to them. You approve in Talon, or you don't."],
  ["On your home screen", "Installs from the browser, opens like any app, and locks itself."],
];
const ring = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-silver";

export default function About() {
  return (
    <div className="overflow-x-clip">
      <div className="mx-auto max-w-6xl px-6">
        <header className="safe-top flex items-center justify-between py-5">
          <Link href="/about" className={`flex items-center gap-2.5 ${ring}`}><Mark size={30} /><span className="font-display text-xl font-semibold">Talon</span></Link>
          <Link href="/" className={`rounded-full bg-bone px-5 py-2.5 text-sm font-semibold text-ink ${ring}`}>Open Talon</Link>
        </header>

        <section className="grid items-center gap-4 pb-20 md:grid-cols-[1fr_1.05fr] md:pb-28 md:pt-6">
          <DotFalcon className="order-first h-[46vh] max-h-[440px] w-full md:order-last md:h-[600px] md:max-h-none" />
          <div>
            <h1 className="text-balance font-display text-[clamp(2.7rem,7vw,5.4rem)] font-semibold leading-[0.97] tracking-[-0.03em]">A wallet a quantum computer can&apos;t open.</h1>
            <p className="mt-6 max-w-[33rem] text-lg leading-relaxed text-silver">Talon is a Solana wallet held by a Falcon-512 key, a post-quantum signature chosen by NIST. There is no ordinary key behind it for a quantum computer to break.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/" className={`rounded-full bg-bone px-7 py-4 font-semibold text-ink ${ring}`}>Open Talon</Link>
              <a href="/apk" className={`rounded-full bg-panel px-7 py-4 font-semibold ${ring}`}>Download for Android</a>
            </div>
            <p className="mt-5 text-sm text-mute">Public beta on Solana devnet, with test SOL only. The Android app is 0.2 MB and asks for no permissions.</p>
          </div>
        </section>

        <section className="grid gap-6 py-16 md:grid-cols-[1fr_1.4fr] md:py-24">
          <h2 className="text-balance font-display text-3xl font-semibold leading-tight tracking-[-0.02em] md:text-4xl">Why the key matters</h2>
          <div className="max-w-[38rem] space-y-4 text-lg leading-relaxed text-silver">
            <p>Every ordinary Solana wallet is guarded by one Ed25519 key, and on Solana your address is that key&apos;s public half. A large enough quantum computer could work back from it to the private key, and everything it guards.</p>
            <p>Talon&apos;s key is built on lattice maths that no known quantum attack can solve. Breaking it would need something new, not just a bigger machine.</p>
          </div>
        </section>

        <section id="how" className="scroll-mt-6 py-16 md:py-24">
          <h2 className="text-balance font-display text-3xl font-semibold leading-tight tracking-[-0.02em] md:text-4xl">How a transfer stays yours</h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            {steps.map(([title, text], i) => (
              <li key={title}>
                <span aria-hidden className="flex gap-2">{[0, 1, 2].map((d) => <span key={d} className={`h-3 w-3 rounded-full ${d <= i ? "bg-bone" : "bg-raised"}`} />)}</span>
                <h3 className="mt-5 font-display text-xl font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-mute">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="py-16 md:py-24">
          <h2 className="text-balance font-display text-3xl font-semibold leading-tight tracking-[-0.02em] md:text-4xl">Everything a wallet does</h2>
          <dl className="mt-10 grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(([title, text]) => <div key={title}><dt className="font-display text-xl font-semibold">{title}</dt><dd className="mt-2 leading-relaxed text-mute">{text}</dd></div>)}
          </dl>
        </section>

        <section className="grid gap-6 py-16 md:grid-cols-[1fr_1.4fr] md:py-24">
          <h2 className="text-balance font-display text-3xl font-semibold leading-tight tracking-[-0.02em] md:text-4xl">What it doesn&apos;t cover</h2>
          <div className="max-w-[38rem] space-y-4 text-lg leading-relaxed text-silver">
            <p>Solana&apos;s validators still sign with ordinary keys. Only Solana can change that, and it would affect every wallet alike.</p>
            <p>Talon is a beta on devnet and hasn&apos;t been audited yet. Nobody can get your wallet back without your backup file and its password, not even us.</p>
          </div>
        </section>

        <footer className="mt-10 flex flex-col gap-5 border-t border-panel py-10 text-sm text-mute sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2.5"><Mark size={22} />Built by Charliebrown</span>
          <span className="flex flex-wrap gap-x-6 gap-y-2"><a href="https://github.com/charliegonebrown/Quantum-wallet" className="hover:text-bone">Source on GitHub</a><a href={supportLink("About Talon")} className="hover:text-bone">Contact</a><Link href="/" className="hover:text-bone">Open Talon</Link></span>
        </footer>
      </div>
    </div>
  );
}
