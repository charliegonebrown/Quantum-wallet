"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Gate } from "@/components/gate";
import { AddressBlock, Btn, Header } from "@/components/ui";
export default function Page() { return <Gate>{(wallet) => <Receive address={wallet.address} />}</Gate>; }
function Receive({ address }: { address: string }) {
  const [svg, setSvg] = useState(""); const [ok, setOk] = useState(false);
  useEffect(() => { QRCode.toString(address, { type: "svg", margin: 1, color: { dark: "#0e1012", light: "#ece9e2" } }).then(setSvg); }, [address]);
  const copy = async () => { try { await navigator.clipboard.writeText(address); setOk(true); setTimeout(() => setOk(false), 1800); } catch {} };
  return (
    <main>
      <Header title="Receive" back />
      <div className="px-5">
        <div className="mx-auto h-56 w-56 overflow-hidden rounded-2xl bg-bone [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-6 text-sm text-mute">Your address</p>
        <div className="mt-3"><AddressBlock address={address} /></div>
        <div className="mt-6"><Btn onClick={copy}>{ok ? "Copied" : "Copy address"}</Btn></div>
        <p className="mt-4 text-sm text-warn">Only send devnet SOL here. Tokens, NFTs and real (mainnet) SOL would be stuck: this wallet can't move them.</p>
      </div>
    </main>
  );
}
