"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Btn, Fault, Field, Icon, IconBtn, Screen, Sheet } from "@/components/ui";
import { DOTS, usePrivate } from "@/lib/private";
import { brief } from "@/lib/units";
import { renameWallet, switchWallet, type Stored } from "@/lib/vault";
import { short, useWalletState, useWallets } from "@/lib/wallet";
export default function Page() {
  const wallets = useWallets(); const [editing, setEditing] = useState<Stored | null>(null); const [name, setName] = useState(""); const [fail, setFail] = useState("");
  // The one in use is kept first; here each stays in its place, whichever that is.
  const list = [...wallets].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true }));
  const rename = () => { try { renameWallet(editing!.address, name); setEditing(null); } catch (x) { setFail((x as Error).message); } };
  return (
    <Screen title="Wallets" back="/" foot={<><Btn href="/create?add"><Icon n="plus" />Create a new wallet</Btn><Btn href="/create?add&restore" kind="ghost">Restore another wallet</Btn></>}>
      <ul>{list.map((w) => <WalletRow key={w.address} wallet={w} used={w.address === wallets[0].address} rename={() => { setEditing(w); setName(w.name ?? ""); setFail(""); }} />)}</ul>
      <p className="mt-5 text-sm text-mute">Each wallet has its own key, password and backup file. Contacts are shared.</p>
      {editing && <Sheet title="Rename wallet" close={() => setEditing(null)}><form className="space-y-4 pb-2" onSubmit={(e) => { e.preventDefault(); rename(); }}><Field label="Wallet name" maxLength={24} autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setFail(""); }} /><Fault>{fail}</Fault><Btn disabled={!name.trim()} submit>Save</Btn></form></Sheet>}
    </Screen>
  );
}
function WalletRow({ wallet, used, rename }: { wallet: Stored; used: boolean; rename: () => void }) {
  const router = useRouter(), state = useWalletState(wallet.address), hide = usePrivate();
  return (
    <li className="flex items-center gap-1 py-2.5">
      <button onClick={() => { switchWallet(wallet.address); router.push("/"); }} aria-current={used || undefined} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="relative"><Avatar address={wallet.address} />{used && <span className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full border-2 border-ink bg-bone text-ink"><Icon n="check" s={11} /></span>}</span>
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{wallet.name}</span><span className="block font-mono text-sm text-mute">{short(wallet.address)}</span></span>
        <span className="shrink-0 font-medium">{state.value ? <>{hide ? DOTS : brief(BigInt(state.value.spendable), 9)} <span className="font-normal text-mute">SOL</span></> : state.error ? "" : <span className="dots block h-3 w-14" />}</span>
      </button>
      <IconBtn icon="pen" label={`Rename ${wallet.name}`} onClick={rename} plain />
    </li>
  );
}
