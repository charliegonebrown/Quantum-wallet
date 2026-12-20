"use client";
import { useEffect, useState } from "react";
import { Btn, Field, Icon } from "@/components/ui";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { unlock, type Stored } from "@/lib/vault";

/** Signs with this wallet's key, opened by fingerprint or password, and says what went wrong. */
export function Sign({ wallet, label, act, disabled, back }: { wallet: Stored; label: string; act: (open: () => Promise<Uint8Array>) => Promise<void>; disabled?: boolean; back?: () => void }) {
  const [finger, setFinger] = useState(false); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  useEffect(() => setFinger(hasPasskey(wallet.address)), [wallet.address]);
  const go = async (open: () => Promise<Uint8Array>) => { setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60)); try { await act(open); setPw(""); } catch (e) { setFail((e as Error).message); } setBusy(false); };
  return (
    <div className="space-y-2">
      {!finger && <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />}
      {fail && <p role="alert" className="py-1 text-sm text-warn">{fail}</p>}
      <div className="pt-2">{finger ? <Btn disabled={busy || disabled} onClick={() => go(() => openWithPasskey(wallet))}><Icon n="finger" />{busy ? "Working…" : label}</Btn> : <Btn disabled={busy || disabled || !pw} onClick={() => go(() => unlock(wallet, pw))}>{busy ? "Working…" : label}</Btn>}</div>
      {finger && <Btn kind="ghost" disabled={busy} onClick={() => { setFinger(false); setFail(""); }}>Use password</Btn>}
      {back && <Btn kind="ghost" disabled={busy} onClick={back}>Back</Btn>}
    </div>
  );
}
