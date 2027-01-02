"use client";
/** The pieces of Settings that guard the key: backup, password, fingerprint, app lock, removal. */
import { useEffect, useState } from "react";
import { FilePick, canShareFiles, saveFile, shareFile } from "@/components/file-pick";
import { Link } from "@/components/link";
import { LoadingScreen } from "@/components/loader";
import { Btn, Chip, Fault, Field, Icon, Suggest } from "@/components/ui";
import { programControl, type Control } from "@/lib/chain";
import { biometric } from "@/lib/device";
import { addPasskey, hasPasskey, passkeySupported, removePasskey } from "@/lib/passkey";
import { backupText, lockAfter, parseBackup, removeWallet, setLockAfter, store, unlock, weakness, type Stored } from "@/lib/vault";

const message = (e: unknown) => (e as Error).message;
/** Lets the page draw "Working…" before the key work, which takes the whole thread. */
export const paint = () => new Promise((r) => setTimeout(r, 60));

/** A new password, typed twice, and good enough to guard a file that can be guessed at for years. */
export function NewPassword({ label, busy: working, act, children }: { label: string; busy: string; act: (password: string) => Promise<void>; children?: React.ReactNode }) {
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const weak = pw && weakness(pw), off = busy || !pw || !!weak || pw !== pw2;
  const go = async () => { setBusy(true); setFail(""); try { await act(pw); } catch (e) { setFail(message(e)); } setBusy(false); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!off) void go(); }}>
      <div className="space-y-5">{children}
        <Field label={children ? "New password" : "Password"} type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
        <Suggest use={(words) => { setPw(words); setPw2(""); setFail(""); }} />
        <Field label={children ? "Confirm new password" : "Confirm password"} type="password" autoComplete="new-password" value={pw2} onChange={(e) => { setPw2(e.target.value); setFail(""); }} /></div>
      <Fault>{fail || weak || (pw2 && pw !== pw2 && "Passwords don't match.")}</Fault>
      <div className="mt-7"><Btn disabled={off} submit>{label}</Btn></div>
      {busy && <LoadingScreen label={working} over />}
    </form>
  );
}

/** Opens a backup file with its password: the only proof that it works. */
export function OpenBackup({ label, onOpen }: { label: string; onOpen: (wallet: Stored) => void }) {
  const [file, setFile] = useState({ text: "", name: "" }); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  const off = busy || !file.name || !pw;
  const go = async () => {
    setBusy(true); setFail(""); await paint();
    try { const vault = parseBackup(file.text); (await unlock(vault, pw)).fill(0); onOpen({ ...vault, backedUp: true }); } catch (e) { setFail(message(e)); }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!off) void go(); }}>
      <div className="space-y-5"><FilePick name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} /></div>
      <Fault>{fail}</Fault>
      <div className="mt-6"><Btn disabled={off} submit>{label}</Btn></div>
      {busy && <LoadingScreen label="Opening your backup…" over />}
    </form>
  );
}

/** Save the backup file, then prove it opens. */
export function BackupPanel({ wallet }: { wallet: Stored }) {
  const [saved, setSaved] = useState(false); const [fail, setFail] = useState(""); const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(canShareFiles()), []);
  const name = `talon-${wallet.address.slice(0, 6)}.json`;
  const tested = (opened: Stored) => { if (opened.address !== wallet.address) setFail("That file works, but it's for a different wallet."); else { setFail(""); store({ ...wallet, backedUp: true }); } };
  return (<>
    <h2 className="text-balance font-display text-3xl font-semibold leading-tight">{wallet.backedUp ? "Your backup works" : "Save your backup file"}</h2>
    <p className="mb-6 mt-3 text-silver">It holds your key, locked with your password. Keep it somewhere other than this phone. Without both the file and the password, nobody can recover this wallet.</p>
    <div className="space-y-2">
      <Btn kind={wallet.backedUp || saved ? "ghost" : "primary"} onClick={() => { saveFile(backupText(wallet), name); setSaved(true); }}><Icon n="download" />Download backup file</Btn>
      {canShare && <Btn kind="ghost" onClick={async () => { if (await shareFile(backupText(wallet), name)) setSaved(true); }}><Icon n="share" />Send it to Drive, Files or email</Btn>}
    </div>
    {!wallet.backedUp && <section className="mt-6 rounded-[24px] bg-panel p-5"><h3 className="mb-4 font-display text-lg font-semibold">{saved ? "Now test that it opens" : "Then test that it opens"}</h3><OpenBackup label="Test my backup" onOpen={tested} /><Fault>{fail}</Fault></section>}
  </>);
}

const TIMERS = [[60, "1 min"], [300, "5 min"], [900, "15 min"], [0, "Never"]] as const;
export function LockTimer() {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => setValue(lockAfter()), []);
  if (value === null) return null;
  return (
    <section className="rounded-[24px] bg-panel p-5">
      <h2 className="flex items-center gap-3 font-display text-lg font-semibold"><Icon n="lock" s={22} />App lock</h2>
      <p className="mt-1.5 text-silver">Talon asks for your password after this long without use.</p>
      <div role="group" aria-label="Lock after" className="mt-4 flex flex-wrap gap-2">{TIMERS.map(([v, text]) => <button key={v} aria-pressed={v === value} onClick={() => { setLockAfter(v); setValue(v); }} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-raised text-bone"}`}>{text}</button>)}</div>
    </section>
  );
}

export function FingerprintLock({ wallet }: { wallet: Stored }) {
  const [state, setState] = useState<"" | "none" | "off" | "ask" | "on">(""); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  useEffect(() => { if (hasPasskey(wallet.address)) setState("on"); else void passkeySupported().then((ok) => setState(ok ? "off" : "none")); }, [wallet.address]);
  if (!state) return null;
  const add = async () => {
    setBusy(true); setFail(""); await paint();
    try { const secret = await unlock(wallet, pw); try { await addPasskey(wallet, secret); } finally { secret.fill(0); } setPw(""); setState("on"); } catch (e) { setFail(message(e)); }
    setBusy(false);
  };
  return (
    <section className="rounded-[24px] bg-panel p-5">
      <div className="flex items-center justify-between gap-3"><h2 className="flex items-center gap-3 font-display text-lg font-semibold"><Icon n="finger" s={22} />{biometric().replace(/^f/, "F")}</h2>
        {state === "off" && <Chip on onClick={() => setState("ask")}>Turn on</Chip>}{state === "on" && <Chip onClick={() => { removePasskey(wallet.address); setState("off"); }}>Turn off</Chip>}</div>
      <p className="mt-1.5 text-silver">{state === "on" ? "Unlocks Talon and signs your transfers on this device." : state === "none" ? `This browser can't use your ${biometric()}. Your password works everywhere.` : "Unlock and sign without typing your password."}</p>
      {state === "ask" && <form className="mt-5" onSubmit={(e) => { e.preventDefault(); if (pw && !busy) void add(); }}>
        <Field label="Your wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />
        <Fault>{fail}</Fault>
        <p className="mb-4 mt-3 text-sm text-mute">Anyone who can unlock this phone will be able to send. It only works on Talon&apos;s own address, but it can&apos;t tell if somebody has changed the site there.</p>
        <Btn disabled={busy || !pw} submit>{busy ? "Setting up…" : `Turn on ${biometric()}`}</Btn></form>}
    </section>
  );
}

/** What a quantum computer could and couldn't do here, read partly from the chain. */
export function Quantum() {
  const [control, setControl] = useState<Control | null | undefined>(undefined);
  useEffect(() => { programControl().then(setControl, () => setControl(null)); }, []);
  const row = (ok: boolean | null, title: string, text: string, more?: React.ReactNode) => (
    <li className="flex gap-4 py-4"><span className={ok ? "text-bone" : "text-mute"}><Icon n={ok ? "check" : "info"} /></span><span><span className="block font-medium">{title}</span><span className="block text-sm text-mute">{text}</span>{more}</span></li>
  );
  return (
    <ul className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">
      {row(true, "Spending your SOL", "Needs your Falcon-512 signature, checked on chain.")}
      {row(true, "Key on this device", "Encrypted with AES-256. Only as strong as your password.")}
      {row(!!control && control !== "ordinary", "The programs holding your SOL", control === undefined ? "Checking on chain…" : control === null ? "Couldn't check right now." : control === "locked" ? "Locked forever. Nobody can change their rules." : control === "shared" ? "Nobody can change them alone. Several wallets have to approve it, each with a Falcon-512 signature, and then it waits for everyone to see." : control === "falcon" ? "Only this app's maintainer can update them, with a Falcon-512 signature. No ordinary key can." : "An ordinary key can still replace them, so this wallet isn't fully quantum-safe yet.",
        control === "shared" && <Link href="/settings/programs" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm text-silver">Who decides, and what is on its way<Icon n="chevron" s={14} /></Link>)}
      {row(false, "Solana itself", "Its validators still use ordinary signatures. No wallet can fix that.")}
    </ul>
  );
}

/** Takes the key off this device, after saying what that means. */
export function RemoveWallet({ wallet }: { wallet: Stored }) {
  const [removing, setRemoving] = useState(false);
  if (!removing) return <button onClick={() => setRemoving(true)} className="mt-6 min-h-11 w-full text-sm text-mute">Remove wallet from this device</button>;
  return (
    <section className="mt-8 rounded-[24px] bg-panel p-5"><p className="mb-4 text-warn">{wallet.backedUp ? "This removes the key from this device. You'll need your backup file and password to return." : "You haven't tested a backup. If you remove this wallet now, its SOL may be lost forever."}</p>
      <div className="space-y-2"><Btn kind="danger" onClick={() => { removeWallet(wallet.address); setRemoving(false); }}>Remove from this device</Btn><Btn kind="ghost" onClick={() => setRemoving(false)}>Keep it</Btn></div></section>
  );
}
