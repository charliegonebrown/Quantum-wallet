"use client";
/** The pieces of Settings that guard the key: backup, fingerprint, app lock, removal. */
import { useEffect, useState } from "react";
import { FilePick } from "@/components/file-pick";
import { Btn, Field, Icon } from "@/components/ui";
import { addPasskey, hasPasskey, passkeySupported, removePasskey } from "@/lib/passkey";
import { programControl, type Control } from "@/lib/chain";
import { backupText, lockAfter, parseBackup, removeWallet, setLockAfter, store, unlock, type Stored } from "@/lib/vault";

const message = (e: unknown) => (e as Error).message;
/** Lets the page draw "Working…" before the key work, which takes the whole thread. */
export const paint = () => new Promise((r) => setTimeout(r, 60));

/** Opens a backup file with its password: the only proof that it works. */
export function OpenBackup({ label, onOpen }: { label: string; onOpen: (wallet: Stored) => void }) {
  const [file, setFile] = useState({ text: "", name: "" }); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const go = async () => {
    setBusy(true); setFail(""); await paint();
    try { const vault = parseBackup(file.text); (await unlock(vault, pw)).fill(0); onOpen({ ...vault, backedUp: true }); } catch (e) { setFail(message(e)); }
    setBusy(false);
  };
  return (<>
    <div className="space-y-4"><FilePick name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
    {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
    <div className="mt-6"><Btn disabled={busy || !file.name || !pw} onClick={go}>{busy ? "Opening…" : label}</Btn></div>
  </>);
}


/** Save the backup file, then prove it opens. `done` once it has. */
export function BackupPanel({ wallet, done }: { wallet: Stored; done?: () => void }) {
  const [saved, setSaved] = useState(false); const [fail, setFail] = useState("");
  const download = () => {
    const url = URL.createObjectURL(new Blob([backupText(wallet)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `talon-${wallet.address.slice(0, 6)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); setSaved(true);
  };
  const tested = (opened: Stored) => { if (opened.address !== wallet.address) setFail("That file works, but it's for a different wallet."); else { setFail(""); store({ ...wallet, backedUp: true }); } };
  return (<>
    <h2 className="font-display text-3xl font-semibold leading-tight">{wallet.backedUp ? "Your backup works" : "Save your backup file"}</h2>
    <p className="mb-6 mt-3 text-mute">Keep it somewhere safe and offline. Lose the file or the password and nobody can recover this wallet.</p>
    <Btn onClick={download} kind={wallet.backedUp ? "ghost" : "primary"}>Download backup file</Btn>
    {!wallet.backedUp && <div className="mt-8 rounded-[28px] bg-panel p-5"><h3 className="mb-4 font-display text-lg font-semibold">{saved ? "Now test that it opens" : "Then test that it opens"}</h3><OpenBackup label="Test my backup" onOpen={tested} />{fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}</div>}
    {wallet.backedUp && done && <div className="mt-2"><Btn onClick={done}>Continue</Btn></div>}

  </>);
}

const TIMERS = [[60, "1 min"], [300, "5 min"], [900, "15 min"], [0, "Never"]] as const;
export function LockTimer() {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => setValue(lockAfter()), []);
  if (value === null) return null;
  return (
    <section className="rounded-[28px] bg-panel p-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised"><Icon n="lock" /></span><div><h2 className="font-display text-lg font-semibold">App lock</h2><p className="text-sm text-mute">Locks Talon after this long without use.</p></div></div>
      <div role="group" aria-label="Lock after" className="mt-4 flex flex-wrap gap-2">{TIMERS.map(([v, text]) => <button key={v} aria-pressed={v === value} onClick={() => { setLockAfter(v); setValue(v); }} className={`rounded-full px-4 py-2 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-raised text-silver"}`}>{text}</button>)}</div>
    </section>
  );
}

export function FingerprintLock({ wallet }: { wallet: Stored }) {
  const [state, setState] = useState<"" | "off" | "ask" | "on">(""); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  useEffect(() => { if (hasPasskey(wallet.address)) setState("on"); else passkeySupported().then((ok) => ok && setState("off")); }, [wallet.address]);
  if (!state) return null;
  const add = async () => {
    setBusy(true); setFail(""); await paint();
    try { const secret = await unlock(wallet, pw); try { await addPasskey(wallet, secret); } finally { secret.fill(0); } setPw(""); setState("on"); } catch (e) { setFail(message(e)); }
    setBusy(false);
  };
  return (
    <section className="rounded-[28px] bg-panel p-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised"><Icon n="finger" /></span><div className="flex-1"><h2 className="font-display text-lg font-semibold">Fingerprint</h2><p className="text-sm text-mute">{state === "on" ? "Signs your transfers on this device." : "Sign without typing your password."}</p></div>
        {state === "off" && <button onClick={() => setState("ask")} className="rounded-full bg-bone px-4 py-2 text-sm font-semibold text-ink">Turn on</button>}
        {state === "on" && <button onClick={() => { removePasskey(wallet.address); setState("off"); }} className="rounded-full bg-raised px-4 py-2 text-sm font-semibold">Turn off</button>}</div>
      {state === "ask" && <form className="mt-5" onSubmit={(e) => { e.preventDefault(); void add(); }}><label className="block text-sm text-mute">Your wallet password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="mt-2 w-full rounded-2xl bg-ink px-4 py-4 text-[15px] text-bone outline-none" /></label>
        {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
        <p className="mt-3 text-sm text-mute">Anyone whose fingerprint or screen lock opens this phone will be able to send.</p>
        <div className="mt-4"><Btn disabled={busy || !pw} onClick={add}>{busy ? "Setting up…" : "Turn on fingerprint"}</Btn></div></form>}
    </section>
  );
}


/** What a quantum computer could and couldn't do here, read partly from the chain. */
export function Quantum() {
  const [control, setControl] = useState<Control | null | undefined>(undefined);
  useEffect(() => { programControl().then(setControl, () => setControl(null)); }, []);
  const row = (ok: boolean | null, title: string, text: string) => (
    <li className="flex gap-3 py-4"><span className={ok ? "text-silver" : "text-warn"}><Icon n={ok ? "check" : "key"} /></span><span><span className="block text-[15px]">{title}</span><span className="block text-sm text-mute">{text}</span></span></li>
  );
  return (<>
    <ul className="mt-4 divide-y divide-line rounded-[28px] bg-panel px-5">
      {row(true, "Spending your SOL", "Needs your Falcon-512 signature, checked on chain.")}
      {row(true, "Key on this device", "Encrypted with AES-256. Only as strong as your password.")}
      {row(control === "locked" || control === "falcon", "The programs holding your SOL", control === undefined ? "Checking on chain…" : control === null ? "Couldn't check right now." : control === "locked" ? "Locked forever. Nobody can change their rules." : control === "falcon" ? "Only this app's maintainer can update them, with a Falcon-512 signature. No ordinary key can." : "An ordinary key can still replace them, so this wallet isn't fully quantum-safe yet.")}
      {row(false, "Solana itself", "Its validators still use ordinary signatures. No wallet can fix that.")}
    </ul>

  </>);
}

/** Takes the key off this device, after saying what that means. */
export function RemoveWallet({ wallet }: { wallet: Stored }) {
  const [removing, setRemoving] = useState(false);
  return (<>
    <div className="mt-8">{removing
      ? <div className="space-y-2 rounded-[28px] bg-panel p-5"><p className="mb-4 text-sm text-warn">{wallet.backedUp ? "This removes the key from this device. You'll need your backup file and password to return." : "You haven't tested a backup. If you remove this wallet now, its SOL may be lost forever."}</p><Btn onClick={() => { removeWallet(wallet.address); setRemoving(false); }}>Remove from this device</Btn><Btn kind="ghost" onClick={() => setRemoving(false)}>Keep it</Btn></div>
      : <button onClick={() => setRemoving(true)} className="w-full py-3 text-sm text-mute">Remove wallet from this device</button>}</div>
  </>);
}
