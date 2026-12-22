"use client";
import { Link } from "@/components/link";
import { useEffect, useState } from "react";
import { firstDeposit } from "@/components/gate";
import { Icon } from "@/components/ui";
import type { WalletState } from "@/lib/chain";
import { isApple, isInstalled, isPhone } from "@/lib/device";
import type { Stored } from "@/lib/vault";

/** What is left before this wallet is ready and safe to use. Gone once it's all done. */
export function Setup({ wallet, state }: { wallet: Stored; state?: WalletState }) {
  const [install, setInstall] = useState<boolean | null>(null); // Null where there is nothing to install to.
  useEffect(() => setInstall(isPhone() ? !isInstalled() : null), []);
  if (!state) return null;
  const steps = [
    { done: state.active || state.funded, icon: "drop", title: "Add test SOL", note: `It's free. The first ${firstDeposit(state)} SOL turns your wallet on.`, href: "/explore" },
    { done: wallet.backedUp, icon: "download", title: "Back up your wallet", note: "The only way back if this phone is lost.", href: "/settings/backup" },
    ...(install === null ? [] : [{ done: !install, icon: "phone", title: "Install Talon", note: isApple() ? "So this phone keeps your key." : "It opens like any app.", href: "/settings/install" }]),
  ];
  const left = steps.filter((s) => !s.done);
  if (!left.length) return null;
  return (
    <section aria-label="Finish setting up" className="mt-4 rounded-[28px] border border-raised px-5 pb-1 pt-4">
      <div className="flex items-center justify-between"><h2 className="font-display text-lg font-semibold">Finish setting up</h2>
        <span role="img" aria-label={`${steps.length - left.length} of ${steps.length} done`} className="flex gap-1.5">{steps.map((s) => <span key={s.title} className={`h-2 w-2 rounded-full ${s.done ? "bg-bone" : "bg-raised"}`} />)}</span></div>
      <ul className="mt-1 divide-y divide-line/60">{left.map((s) => (
        <li key={s.title}><Link href={s.href} className="flex items-center gap-3 py-3.5"><Icon n={s.icon} /><span className="min-w-0 flex-1"><span className="block font-medium">{s.title}</span><span className="block text-sm text-mute">{s.note}</span></span><span className="text-mute"><Icon n="chevron" s={16} /></span></Link></li>
      ))}</ul>
    </section>
  );
}
