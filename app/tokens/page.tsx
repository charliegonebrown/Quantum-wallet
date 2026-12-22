"use client";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Btn, Chip, Coin, Fault, Field, Loading, Screen } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { holdings, readMint, type Holding } from "@/lib/chain";
import { setHidden, useHidden } from "@/lib/hidden";
import { brief } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { setWatched, useWatched } from "@/lib/watched";
import { short, sol, useLive } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Tokens wallet={wallet} />}</Gate>; }
function Tokens({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => holdings(wallet.address), [wallet.address]);
  const { value, error, refresh } = useLive<Holding[]>(load, 30, `holdings/${wallet.address}`); const hidden = useHidden(); const [note, setNote] = useState("");
  const shown = (value ?? []).filter((h) => h.amount > 0n);
  const empty = (value ?? []).filter((h) => h.closable).slice(0, 8), back = empty.reduce((sum, h) => sum + h.lamports, 0), them = `${empty.length} empty account${empty.length > 1 ? "s" : ""}`;
  return (
    <Screen title="Tokens" back="/">
      {!value ? (error ? <p className="text-mute">{error}</p> : <Loading />) : (<>
        {shown.length ? <ul>{shown.map((h) => { const off = hidden.includes(h.mint); return (
          <li key={h.account} className="flex items-center gap-3 py-3"><span className={`flex min-w-0 flex-1 items-center gap-3 ${off ? "opacity-45" : ""}`}><Coin mint={h.mint} symbol={h.known ? h.symbol : undefined} />
            <span className="min-w-0"><span className="block truncate font-medium">{h.symbol}</span><span className="block text-sm text-mute">{brief(h.amount, h.decimals)}{h.known ? "" : ", unverified"}</span></span></span>
            <Chip on={off} label={`${off ? "Show" : "Hide"} ${h.symbol}`} onClick={() => setHidden(h.mint, !off)}>{off ? "Show" : "Hide"}</Chip></li>); })}</ul> : <p className="py-2 text-mute">No tokens yet. Ones sent to this wallet show here.</p>}
        {shown.length > 0 && <p className="mt-1 text-sm text-mute">A hidden token stays in your wallet. It only leaves your home screen and activity.</p>}
        {empty.length > 0 && <section className="mt-7 rounded-[24px] bg-panel p-5"><h2 className="font-display text-lg font-semibold">Clean up</h2>
          <p className="mb-4 mt-1 text-silver">You have {them}, often left by spam. Closing gives you back {sol(back)} SOL.</p>
          <Sign wallet={wallet} label={`Close ${them}`} act={async (open) => {
            await actOnVault({ type: "closeAccounts", accounts: empty.map((h) => h.account) }, [{ vault: wallet, open }]);
            setNote(`Closed. ${sol(back)} SOL is back in your wallet.`); await new Promise((r) => setTimeout(r, 1500)); await refresh();
          }} /></section>}
        {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}
        <ImportToken held={value.map((h) => h.mint)} />
      </>)}
    </Screen>
  );
}

/** Watch a token by its address, before holding any. */
function ImportToken({ held }: { held: string[] }) {
  const watched = useWatched().filter((m) => !held.includes(m)); const [mint, setMint] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const add = async () => {
    setBusy(true); setFail("");
    try {
      const found = await readMint(mint);
      if (!found) throw new Error("That address isn't a token on devnet.");
      setWatched(found.mint, true); setNames((n) => ({ ...n, [found.mint]: found.symbol })); setMint("");
    } catch (e) { setFail((e as Error).message); }
    setBusy(false);
  };
  return (
    <section className="mt-7"><h2 className="font-display text-lg font-semibold">Import a token</h2>
      <p className="mb-4 mt-1 text-silver">See one on your home screen before you hold any.</p>
      <Field label="Token address" value={mint} spellCheck={false} autoCapitalize="none" autoComplete="off" onChange={(e) => { setMint(e.target.value.trim()); setFail(""); }} />
      <Fault>{fail || (mint && !isAddress(mint) ? "Enter a valid token address." : "")}</Fault>
      <div className="mt-3"><Btn kind="ghost" disabled={busy || !isAddress(mint)} onClick={add}>{busy ? "Checking…" : "Import"}</Btn></div>
      {watched.length > 0 && <ul className="mt-4">{watched.map((m) => <li key={m} className="flex items-center gap-3 py-2.5"><Coin mint={m} size={36} /><span className="min-w-0 flex-1 truncate font-mono text-sm">{names[m] ?? short(m)}</span><Chip label={`Stop watching ${m}`} onClick={() => setWatched(m, false)}>Remove</Chip></li>)}</ul>}
    </section>
  );
}
