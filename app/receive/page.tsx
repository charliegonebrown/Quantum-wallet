"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Gate } from "@/components/gate";
import Link from "next/link";
import { AddressBlock, Btn, Header, Notice } from "@/components/ui";
export default function Page() { return <Gate>{(wallet) => <Receive address={wallet.address} backedUp={wallet.backedUp} />}</Gate>; }
function Receive({ address, backedUp }: { address: string; backedUp: boolean }) {
  const [svg, setSvg] = useState(""); const [ok, setOk] = useState(false);
  useEffect(() => { QRCode.toString(address, { type: "svg", margin: 1, color: { dark: "#0e0e10", light: "#f2f2f5" } }).then(setSvg); }, [address]);
  const copy = async () => { try { await navigator.clipboard.writeText(address); setOk(true); setTimeout(() => setOk(false), 1800); } catch {} };
  return (
    <main>
      <Header title="Receive" back />
      <div className="px-5">
        {!backedUp && <div className="mb-6"><Notice action={<Link href="/settings/backup" className="shrink-0 rounded-full bg-warn px-4 py-2 font-semibold text-ink">Back up</Link>}>Back up first. If this browser is cleared, the SOL you receive is lost.</Notice></div>}
        <div className="mx-auto h-56 w-56 overflow-hidden rounded-[28px] bg-bone p-3 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-6 text-sm text-mute">Your address</p>
        <div className="mt-3 rounded-2xl bg-panel p-4"><AddressBlock address={address} /></div>
        <div className="mt-6"><Btn onClick={copy}>{ok ? "Copied" : "Copy address"}</Btn></div>
        <p className="mt-4 text-sm text-warn">Devnet only: SOL and ordinary tokens like USDC. Anything from mainnet, and Token-2022 tokens or compressed NFTs, would be stuck here.</p>
      </div>
    </main>
  );
}
