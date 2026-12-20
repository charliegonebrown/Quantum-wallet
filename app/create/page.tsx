"use client";
import { useEffect, useState } from "react";
import { FilePick } from "@/components/file-pick";
import { Install } from "@/components/install";
import { Strip } from "@/components/ui";
import { AddressBlock, Btn, Field, Fingerprint, Header, Icon } from "@/components/ui";
import { addPasskey, hasPasskey, passkeySupported, removePasskey } from "@/lib/passkey";
import { programControl, type Control } from "@/lib/chain";
import { addWallet, backupText, createVault, lockAfter, parseBackup, removeWallet, setLockAfter, store, unlock, weakness, type Stored } from "@/lib/vault";
import { useStored } from "@/lib/wallet";

const message = (e: unknown) => (e as Error).message;
/** Lets the page draw "Creating…" before the key work, which takes the whole thread. */
const paint = () => new Promise((r) => setTimeout(r, 60));

export default function Page() {
  const wallet = useStored(); const [restore, setRestore] = useState(false); const [adding, setAdding] = useState(false);
  useEffect(() => { const q = new URLSearchParams(location.search); setRestore(q.has("restore")); setAdding(q.has("add")); }, []);
  /** A new wallet, beside any there are. Then this page shows it. */
  const save = (w: Stored) => { addWallet(w); setAdding(false); history.replaceState(null, "", "/create"); };
  return (
    <main>
      <Header title="Security" back />
      <div className="px-5">
        {wallet === undefined ? <p className="text-mute">Loading…</p> : wallet && !adding ? <Manage wallet={wallet} /> : restore ? <Restore save={save} other={() => setRestore(false)} /> : <Create save={save} other={() => setRestore(true)} />}
      </div>
    </main>
  );
}

function Create({ other, save }: { other: () => void; save: (w: Stored) => void }) {
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const err = pw && weakness(pw) ? weakness(pw) : pw2 && pw !== pw2 ? "Passwords don't match." : "";
  const go = async () => {
    setBusy(true); setFail(""); await paint();
    try { save({ ...(await createVault(pw)), backedUp: false }); } catch (e) { setFail(message(e)); setBusy(false); }
  };
  return (<>
    <h2 className="font-display text-3xl font-semibold leading-tight">Lock your key with a password</h2>
    <p className="mb-8 mt-3 text-mute">Your Falcon key is created on this device and never leaves it unencrypted. The password is the lock on the safe that holds your only house key.</p>
    <div className="space-y-4">
      <Field label="Password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <Field label="Confirm password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
    </div>
    {(err || fail) && <p role="alert" className="mt-3 text-sm text-warn">{err || fail}</p>}
    <div className="mt-8 space-y-2"><Btn disabled={busy || !pw || !!err || pw !== pw2} onClick={go}>{busy ? "Creating your key…" : "Create wallet"}</Btn><Btn kind="ghost" onClick={other} disabled={busy}>I have a backup file</Btn></div>
  </>);
}

/** Opens a backup file with its password: the only proof that it works. */
function OpenBackup({ label, onOpen }: { label: string; onOpen: (wallet: Stored) => void }) {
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

function Restore({ other, save }: { other: () => void; save: (w: Stored) => void }) {
  return (<>
    <h2 className="font-display text-3xl font-semibold leading-tight">Restore your wallet</h2>
    <p className="mb-8 mt-3 text-mute">Choose the backup file and enter the password you made it with.</p>
    <OpenBackup label="Restore wallet" onOpen={save} />
    <div className="mt-2"><Btn kind="ghost" onClick={other}>Create a new wallet instead</Btn></div>
  </>);
}

const TIMERS = [[60, "1 min"], [300, "5 min"], [900, "15 min"], [0, "Never"]] as const;
function LockTimer() {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => setValue(lockAfter()), []);
  if (value === null) return null;
  return (
    <section className="mt-3 rounded-[28px] bg-panel p-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised"><Icon n="lock" /></span><div><h2 className="font-display text-lg font-semibold">App lock</h2><p className="text-sm text-mute">Locks Talon after this long without use.</p></div></div>
      <div role="group" aria-label="Lock after" className="mt-4 flex flex-wrap gap-2">{TIMERS.map(([v, text]) => <button key={v} aria-pressed={v === value} onClick={() => { setLockAfter(v); setValue(v); }} className={`rounded-full px-4 py-2 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-raised text-silver"}`}>{text}</button>)}</div>
    </section>
  );
}

function FingerprintLock({ wallet }: { wallet: Stored }) {
  const [state, setState] = useState<"" | "off" | "ask" | "on">(""); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  useEffect(() => { if (hasPasskey(wallet.address)) setState("on"); else passkeySupported().then((ok) => ok && setState("off")); }, [wallet.address]);
  if (!state) return null;
  const add = async () => {
    setBusy(true); setFail(""); await paint();
    try { const secret = await unlock(wallet, pw); try { await addPasskey(wallet, secret); } finally { secret.fill(0); } setPw(""); setState("on"); } catch (e) { setFail(message(e)); }
    setBusy(false);
  };
  return (
    <section className="mt-8 rounded-[28px] bg-panel p-5">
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

function Manage({ wallet }: { wallet: Stored }) {
  const [saved, setSaved] = useState(false); const [fail, setFail] = useState(""); const [removing, setRemoving] = useState(false);
  const [control, setControl] = useState<Control | null | undefined>(undefined);
  useEffect(() => { programControl().then(setControl, () => setControl(null)); }, []);
  const download = () => {
    const url = URL.createObjectURL(new Blob([backupText(wallet)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `talon-${wallet.address.slice(0, 6)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); setSaved(true);
  };
  const tested = (opened: Stored) => { if (opened.address !== wallet.address) setFail("That file works, but it's for a different wallet."); else { setFail(""); store({ ...wallet, backedUp: true }); } };
  const row = (ok: boolean | null, title: string, text: string) => (
    <li className="flex gap-3 py-4"><span className={ok ? "text-silver" : "text-warn"}><Icon n={ok ? "check" : "key"} /></span><span><span className="block text-[15px]">{title}</span><span className="block text-sm text-mute">{text}</span></span></li>
  );
  return (<>
    <div className="flex items-center gap-4"><Fingerprint address={wallet.address} size={72} /><AddressBlock address={wallet.address} /></div>
    <h2 className="mt-10 font-display text-3xl font-semibold leading-tight">{wallet.backedUp ? "Your backup works" : "Save your backup file"}</h2>
    <p className="mb-6 mt-3 text-mute">Keep it somewhere safe and offline. Lose the file or the password and nobody can recover this wallet.</p>
    <Btn onClick={download} kind={wallet.backedUp ? "ghost" : "primary"}>Download backup file</Btn>
    {!wallet.backedUp && <div className="mt-8 rounded-[28px] bg-panel p-5"><h3 className="mb-4 font-display text-lg font-semibold">{saved ? "Now test that it opens" : "Then test that it opens"}</h3><OpenBackup label="Test my backup" onOpen={tested} />{fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}</div>}
    {wallet.backedUp && <div className="mt-2"><Btn href="/">Go to wallet</Btn></div>}

    <FingerprintLock wallet={wallet} />
    <LockTimer />
    <Install />
    <div className="mt-3 space-y-3"><Strip icon="person" href="/message" action="Open">Signed messages</Strip><Strip icon="scan" href="/apps" action="Open">Connected apps</Strip></div>

    <h2 className="mt-12 font-display text-lg font-semibold">How quantum-safe is this?</h2>
    <ul className="mt-4 divide-y divide-line rounded-[28px] bg-panel px-5">
      {row(true, "Spending your SOL", "Needs your Falcon-512 signature, checked on chain.")}
      {row(true, "Key on this device", "Encrypted with AES-256. Only as strong as your password.")}
      {row(control === "locked" || control === "falcon", "The programs holding your SOL", control === undefined ? "Checking on chain…" : control === null ? "Couldn't check right now." : control === "locked" ? "Locked forever. Nobody can change their rules." : control === "falcon" ? "Only this app's maintainer can update them, with a Falcon-512 signature. No ordinary key can." : "An ordinary key can still replace them, so this wallet isn't fully quantum-safe yet.")}
      {row(false, "Solana itself", "Its validators still use ordinary signatures. No wallet can fix that.")}
    </ul>

    <div className="mt-8">{removing
      ? <div className="space-y-2 rounded-[28px] bg-panel p-5"><p className="mb-4 text-sm text-warn">{wallet.backedUp ? "This removes the key from this device. You'll need your backup file and password to return." : "You haven't tested a backup. If you remove this wallet now, its SOL may be lost forever."}</p><Btn onClick={() => { removeWallet(wallet.address); setRemoving(false); }}>Remove from this device</Btn><Btn kind="ghost" onClick={() => setRemoving(false)}>Keep it</Btn></div>
      : <button onClick={() => setRemoving(true)} className="w-full py-3 text-sm text-mute">Remove wallet from this device</button>}</div>
  </>);
}
