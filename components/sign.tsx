"use client";
import { useEffect, useState } from "react";
import { Btn, Fault, Field, Icon } from "@/components/ui";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { unlock, type Stored } from "@/lib/vault";

/** Signs with this wallet's key, opened by fingerprint or password, and says what went wrong. */
export function Sign({ wallet, label, act, disabled, back, kind }: { wallet: Stored; label: string; act: (open: () => Promise<Uint8Array>) => Promise<void>; disabled?: boolean; back?: () => void; kind?: "danger" }) {
  const [finger, setFinger] = useState(false); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  useEffect(() => setFinger(hasPasskey(wallet.address)), [wallet.address]);
  const go = async (open: () => Promise<Uint8Array>) => { setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60)); try { await act(open); setPw(""); } catch (e) { setFail((e as Error).message); } setBusy(false); };
  const off = busy || disabled || (!finger && !pw);
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (!off && !finger) void go(() => unlock(wallet, pw)); }}>
      {!finger && <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />}
      <Fault>{fail}</Fault>
      <div className="pt-2"><Btn kind={kind} disabled={off} onClick={() => go(() => (finger ? openWithPasskey(wallet) : unlock(wallet, pw)))}>{finger && <Icon n="finger" />}{busy ? "Working…" : label}</Btn></div>
      {finger && <Btn kind="ghost" disabled={busy} onClick={() => { setFinger(false); setFail(""); }}>Use password</Btn>}
      {back && <Btn kind="ghost" disabled={busy} onClick={back}>Cancel</Btn>}
    </form>
  );
}
