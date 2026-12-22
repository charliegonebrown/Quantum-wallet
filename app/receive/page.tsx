"use client";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Qr } from "@/components/qr";
import { AddressBlock, Btn, Chip, Field, Icon, Notice, Screen } from "@/components/ui";
import { copyText } from "@/lib/copy";
import { parseUnits, plainUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
export default function Page() { return <Gate>{(wallet) => <Receive wallet={wallet} />}</Gate>; }
function Receive({ wallet }: { wallet: Stored }) {
  const { address } = wallet; const [ok, setOk] = useState(false); const [failed, setFailed] = useState(false); const [canShare, setCanShare] = useState(false);
  const [asking, setAsking] = useState(false); const [amt, setAmt] = useState(""); const units = parseUnits(amt, 9), amount = asking && units ? plainUnits(units, 9) : "";
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const copy = async () => {
    if (await copyText(address)) { setOk(true); setFailed(false); setTimeout(() => setOk(false), 1800); } else setFailed(true);
  };
  return (
    <Screen title="Receive" back="/" foot={<div className="flex gap-2"><Btn onClick={copy}><Icon n={ok ? "check" : "copy"} />{ok ? "Copied" : "Copy address"}</Btn>{canShare && <Btn kind="ghost" onClick={() => void navigator.share({ text: address }).catch(() => {})}><Icon n="share" />Share</Btn>}</div>}>
      {!wallet.backedUp && <div className="mb-5"><Notice action={<Chip href="/settings/backup">Back up</Chip>}>Back up first. If this browser is cleared, what you receive is lost.</Notice></div>}
      {/* A plain address on its own; with an amount, a Solana Pay link that any Solana wallet can read. */}
      <Qr text={amount ? `solana:${address}?amount=${amount}` : address} label={amount ? `QR code asking for ${amount} SOL` : "QR code of your address"} />
      <p className="mb-2 mt-6 text-center font-medium">{amount ? `Asking for ${amount} SOL` : wallet.name ?? "Your address"}</p>
      <div className="mx-auto max-w-[330px] text-center"><AddressBlock address={address} /></div>
      {failed && <div className="mt-4 space-y-2" role="alert">
        <p className="text-sm text-warn">This browser didn&apos;t let Talon copy. Press and hold the address below, then tap Copy.</p>
        <input readOnly value={address} aria-label="Your address, to copy" onFocus={(e) => e.currentTarget.select()} className="w-full rounded-2xl border border-raised bg-panel p-4 font-mono text-base text-bone" />
      </div>}
      <div className="mt-5">{asking ? <Field label="Amount to ask for, in SOL" inputMode="decimal" placeholder="0" autoFocus value={amt} onChange={(e) => setAmt(e.target.value)} side={<Chip onClick={() => { setAsking(false); setAmt(""); }}>Clear</Chip>} /> : <button onClick={() => setAsking(true)} className="mx-auto flex min-h-11 items-center gap-2 px-3 text-sm font-semibold text-silver"><Icon n="plus" s={17} />Ask for an amount</button>}</div>
      <p className="mt-4 text-center text-sm text-mute">For devnet SOL, ordinary tokens like USDC, and NFTs. Anything sent on mainnet, and Token-2022 tokens or compressed NFTs, would be stuck here.</p>
    </Screen>
  );
}
