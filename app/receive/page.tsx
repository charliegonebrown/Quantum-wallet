"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Gate } from "@/components/gate";
import Link from "next/link";
import { AddressBlock, Btn, Header, Icon, Notice } from "@/components/ui";
import { copyText } from "@/lib/copy";
export default function Page() { return <Gate>{(wallet) => <Receive address={wallet.address} backedUp={wallet.backedUp} />}</Gate>; }
function Receive({ address, backedUp }: { address: string; backedUp: boolean }) {
  const [svg, setSvg] = useState(""); const [ok, setOk] = useState(false); const [failed, setFailed] = useState(false); const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  useEffect(() => { QRCode.toString(address, { type: "svg", margin: 1, color: { dark: "#0e0e10", light: "#f2f2f5" } }).then(setSvg); }, [address]);
  const copy = async () => {
    if (await copyText(address)) { setOk(true); setFailed(false); setTimeout(() => setOk(false), 1800); } else setFailed(true);
  };
  const share = () => navigator.share({ text: address }).catch(() => {});
  return (
    <main>
      <Header title="Receive" back />
      <div className="px-5">
        {!backedUp && <div className="mb-6"><Notice action={<Link href="/settings/backup" className="shrink-0 rounded-full bg-warn px-4 py-2 font-semibold text-ink">Back up</Link>}>Back up first. If this browser is cleared, the SOL you receive is lost.</Notice></div>}
        <div className="mx-auto h-56 w-56 overflow-hidden rounded-[28px] bg-bone p-3 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-6 text-sm text-mute">Your address</p>
        <div className="mt-3 rounded-2xl bg-panel p-4"><AddressBlock address={address} /></div>
        <div className="mt-6 space-y-2">
          <Btn onClick={copy}><Icon n={ok ? "check" : "copy"} s={18} />{ok ? "Copied" : "Copy address"}</Btn>
          {canShare && <Btn kind="ghost" onClick={share}>Share address</Btn>}
        </div>
        {failed && <div className="mt-4 space-y-2" role="alert">
          <p className="text-sm text-warn">This browser didn&apos;t let Talon copy. Press and hold the address below, then tap Copy.</p>
          <input readOnly value={address} aria-label="Your address, to copy" onFocus={(e) => e.currentTarget.select()} className="w-full rounded-2xl border border-line bg-panel p-4 font-mono text-sm text-bone" />
        </div>}
        <p className="mt-4 text-sm text-warn">Devnet only: SOL and ordinary tokens like USDC. Anything from mainnet, and Token-2022 tokens or compressed NFTs, would be stuck here.</p>
      </div>
    </main>
  );
}
