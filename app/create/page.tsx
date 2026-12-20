"use client";
/**
 * Setting up: a password, then the backup file (saved and tested), then
 * installing Talon, so the phone doesn't clear the key. With a wallet already
 * here, this is only for adding another; Settings has the rest.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Install, isInstalled } from "@/components/install";
import { BackupPanel, OpenBackup, paint } from "@/components/security";
import { Btn, Field, Mark } from "@/components/ui";
import { addWallet, createVault, weakness, type Stored } from "@/lib/vault";
import { useStored } from "@/lib/wallet";

const message = (e: unknown) => (e as Error).message;

export default function Page() {
  const wallet = useStored(); const router = useRouter();
  const [mode, setMode] = useState<"create" | "restore" | "setup" | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search), has = !!localStorage.getItem("quantum-wallet/v1");
    const next = q.has("setup") && has ? "setup" : q.has("restore") ? "restore" : q.has("add") || !has ? "create" : null;
    // A wallet is here and nothing is being added: its settings are elsewhere.
    if (next === null) router.replace("/settings"); else setMode(next);
  }, [router]);
  /** A new or restored wallet, beside any there are. Then the rest of setting up. */
  const save = (w: Stored) => { addWallet(w); history.replaceState(null, "", "/create?setup"); setMode("setup"); };
  const steps = wallet && mode === "setup" ? (wallet.backedUp ? 3 : 2) : 1;
  return (
    <main className="px-5 pb-10 pt-6">
      <div className="mb-8 flex items-center gap-2"><Mark size={26} /><span className="flex-1 font-display text-lg font-semibold">Talon</span>{mode !== "restore" && <span className="text-sm text-mute">Step {steps} of 3</span>}</div>
      {wallet === undefined || mode === null ? <p className="text-mute">Loading…</p>
        : mode === "setup" && wallet ? (wallet.backedUp ? <InstallStep /> : <BackupPanel wallet={wallet} />)
        : mode === "restore" ? <Restore save={save} other={() => setMode("create")} />
        : <Create save={save} other={() => setMode("restore")} />}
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

function Restore({ other, save }: { other: () => void; save: (w: Stored) => void }) {
  return (<>
    <h2 className="font-display text-3xl font-semibold leading-tight">Restore your wallet</h2>
    <p className="mb-8 mt-3 text-mute">Choose the backup file and enter the password you made it with.</p>
    <OpenBackup label="Restore wallet" onOpen={save} />
    <div className="mt-2"><Btn kind="ghost" onClick={other}>Create a new wallet instead</Btn></div>
  </>);
}

/** The last step: an installed app keeps the key; a browser tab may not. */
function InstallStep() {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => setInstalled(isInstalled()), []);
  if (installed === null) return null;
  return (<>
    <h2 className="font-display text-3xl font-semibold leading-tight">{installed ? "You're all set" : "Install Talon"}</h2>
    <p className="mt-3 text-mute">{installed ? "Your backup works, and Talon is installed." : "Your key lives in this browser, and browsers can clear it: Safari on iPhone does after about a week without a visit. Installed, Talon keeps it."}</p>
    {!installed && <Install />}
    <div className="mt-8 space-y-2"><Btn href="/">Go to wallet</Btn>{!installed && <p className="pt-2 text-center text-sm text-mute">You can install later from Settings.</p>}</div>
  </>);
}
