"use client";
/** What a recovery file can do: freeze a vault, stop what waits, and move it to this wallet. */
import { useState } from "react";
import { Big } from "@/components/balance-card";
import { FilePick } from "@/components/file-pick";
import { Sign } from "@/components/sign";
import { isCollectible } from "@/components/token-row";
import { Btn, Fault, Field, Notice, Screen } from "@/components/ui";
import { NETWORK_FEE } from "@/lib/account";
import { vaultAt } from "@/lib/chain";
import { formatUnits } from "@/lib/units";
import { unlock, type Stored } from "@/lib/vault";
import { activateRecovery, actOnVault, openRecovery, type FoundVault, type Recovery } from "@/lib/vault-client";
import type { VaultOp } from "@/lib/vault-ops";
import { short, sol, useWalletState } from "@/lib/wallet";
import { Heading, message, pause, waitsIn } from "./parts";

export function Recover({ wallet, leave }: { wallet: Stored; leave: () => void }) {
  const [file, setFile] = useState({ text: "", name: "" }); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [note, setNote] = useState("");
  const [recovery, setRecovery] = useState<Recovery | null>(null); const [vault, setVault] = useState<FoundVault | null>(null); const [asked, setAsked] = useState<"" | "move" | "thaw">(""); const mine = useWalletState(wallet.address);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); setNote(""); await pause(60); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  const load = async (r: Recovery) => { const v = await vaultAt(r.vault); if (!v) throw new Error("There's no vault at the address in this file."); if (v.recovery !== r.key.address) throw new Error("This file is no longer the vault's recovery key."); setVault(v); };
  const holder = () => ({ vault: recovery!.key, open: () => unlock(recovery!.key, pw) });
  /** What the recovery key and this wallet sign together. This wallet repays the network fee. */
  const both = async (op: VaultOp, open: () => Promise<Uint8Array>, text: string) => {
    if (!mine.value || mine.value.spendable < Number(NETWORK_FEE)) throw new Error(`This wallet needs ${sol(Number(NETWORK_FEE))} SOL for the network fee.`);
    await actOnVault(op, [holder(), { vault: wallet, open }]); setAsked(""); await pause(1500); await load(recovery!); setNote(text);
  };
  const act = (ops: VaultOp[], text: string) => run(async () => { for (const op of ops) await actOnVault(op, [holder()]); await pause(1500); await load(recovery!); setNote(text); });
  if (!recovery || !vault) return (
    <Screen title="Recover a vault" back={leave} foot={<Btn disabled={busy || !file.name || !pw} onClick={() => run(async () => { const r = await openRecovery(file.text, pw); await load(r); await activateRecovery(r.key); setRecovery(r); })}>{busy ? "Opening…" : "Open recovery file"}</Btn>}>
      <Heading>Use your recovery file</Heading><p className="mb-6 mt-3 text-silver">It can freeze the vault, cancel what&apos;s waiting, and move the vault to this wallet.</p>
      <div className="space-y-5"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <Fault>{fail}</Fault>
    </Screen>
  );
  const ours = vault.owner === wallet.address, waits = waitsIn(vault), held = vault.tokens.filter((t) => t.amount > 0n);
  return (
    <Screen title="Recover a vault" back={leave} foot={<Btn kind="ghost" disabled={busy} onClick={leave}>Done</Btn>}>
      <section className="card rounded-[28px] p-5"><p className="mb-2 text-sm text-silver">Vault <span className="font-mono">{short(vault.address)}</span></p><Big units={BigInt(vault.balance)} />
        {held.length > 0 && <p className="mt-3 text-silver">and {held.map((t) => (isCollectible(t) ? "a collectible" : `${formatUnits(t.amount, t.decimals)} ${t.symbol}`)).join(", ")}</p>}
        <p className="mt-4 text-sm text-silver">{vault.frozen ? "Frozen. Nothing can leave it." : "Not frozen."} {ours ? "It belongs to this wallet." : `It belongs to ${short(vault.owner)}.`}</p></section>
      {waits.map((w) => <div key={w.id} className="mt-3"><Notice>Waiting: {w.what}</Notice></div>)}
      {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}<Fault>{fail}</Fault>
      <div className="mt-4 space-y-2">
        {!vault.frozen && <Btn disabled={busy} onClick={() => act([{ type: "freeze", vault: vault.address, frozen: true }], "Frozen. Nothing can leave the vault.")}>{busy ? "Working…" : "Freeze the vault now"}</Btn>}
        {vault.frozen && ours && !asked && <Btn disabled={busy} onClick={() => setAsked("thaw")}>Unfreeze</Btn>}
        {vault.frozen && ours && asked && <section className="rounded-[24px] bg-panel p-5"><Sign wallet={wallet} label="Unfreeze the vault" back={() => setAsked("")} act={(open) => both({ type: "freeze", vault: vault.address, frozen: false }, open, "Unfrozen.")} /></section>}
        {!vault.frozen && waits.length > 0 && <Btn kind="ghost" disabled={busy} onClick={() => act(waits.map((w) => w.cancel), "Cancelled.")}>Cancel what&apos;s waiting</Btn>}
        {!ours && !asked && <Btn kind={vault.frozen ? "primary" : "ghost"} disabled={busy || !mine.value?.active} onClick={() => setAsked("move")}>Move it to this wallet</Btn>}
        {!ours && mine.value && !mine.value.active && <Notice quiet>Add SOL to turn this wallet on first.</Notice>}
        {!ours && asked && <section className="rounded-[24px] bg-panel p-5"><p className="mb-4 text-sm text-silver">The old wallet loses the vault at once. Only do this from a wallet the thief doesn&apos;t have.</p><Sign wallet={wallet} label="Move the vault here" back={() => setAsked("")} act={(open) => both({ type: "recover", vault: vault.address }, open, "The vault is yours in this wallet. Make sure this wallet is backed up.")} /></section>}
      </div>
    </Screen>
  );
}
