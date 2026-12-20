"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Btn, Fingerprint, Header, Icon } from "@/components/ui";
import { renameWallet, switchWallet } from "@/lib/vault";
import { short, useWallets } from "@/lib/wallet";
export default function Page() {
  const wallets = useWallets(); const router = useRouter(); const [editing, setEditing] = useState(""); const [name, setName] = useState(""); const [fail, setFail] = useState("");
  return (
    <main>
      <Header title="Wallets" back />
      <div className="space-y-3 px-5">
        <ul className="divide-y divide-line rounded-[32px] bg-panel px-5 py-2">
          {wallets.map((w, i) => (
            <li key={w.address} className="py-3">
              {editing === w.address ? (
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); try { renameWallet(w.address, name); setEditing(""); setFail(""); } catch (x) { setFail((x as Error).message); } }}>
                  <input aria-label="Wallet name" autoFocus maxLength={24} value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded-2xl border border-[#63636e]/60 bg-ink/40 px-4 text-[15px] outline-none" />
                  <button className="rounded-full bg-bone px-4 py-2.5 text-sm font-semibold text-ink">Save</button>
                </form>
              ) : (
                <div className="flex items-center gap-3">
                  <button onClick={() => { switchWallet(w.address); router.push("/"); }} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Fingerprint address={w.address} size={40} />
                    <span className="min-w-0"><span className="block truncate text-[15px] font-medium">{w.name}</span><span className="block font-mono text-xs text-mute">{short(w.address)}{i === 0 && <span className="ml-2 font-sans text-silver">In use</span>}</span></span>
                  </button>
                  <button onClick={() => { setEditing(w.address); setName(w.name ?? ""); }} aria-label={`Rename ${w.name}`} className="rounded-full px-3 py-2 text-sm text-silver">Rename</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {fail && <p role="alert" className="px-1 text-sm text-warn">{fail}</p>}
        <Btn href="/create?add"><Icon n="key" s={18} />Create a new wallet</Btn>
        <Btn href="/create?add&restore" kind="ghost">Restore another wallet</Btn>
        <p className="px-1 pt-2 text-sm text-mute">Each wallet has its own key, password and backup file. Contacts are shared.</p>
      </div>
    </main>
  );
}
