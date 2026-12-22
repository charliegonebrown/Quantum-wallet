"use client";
/** One collectible, large, and what can be done with it. */
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { Gate } from "@/components/gate";
import { NftPicture } from "@/components/nft-picture";
import { Row, Section } from "@/components/settings";
import { Btn, Loading, Screen } from "@/components/ui";
import { nfts, type Nft } from "@/lib/chain";
import { copyText } from "@/lib/copy";
import { setHidden, useHidden } from "@/lib/hidden";
import type { Stored } from "@/lib/vault";
import { explorer, short, useLive } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Collectible wallet={wallet} />}</Gate>; }
function Collectible({ wallet }: { wallet: Stored }) {
  const mint = useSearchParams().get("mint") ?? "";
  const load = useCallback(() => nfts(wallet.address), [wallet.address]);
  const { value, error } = useLive<Nft[]>(load, 60, `nfts/${wallet.address}`); const hidden = useHidden(); const [copied, setCopied] = useState(false);
  const nft = value?.find((n) => n.mint === mint), off = hidden.includes(mint);
  if (!nft) return <Screen title="Collectible" back="/nfts">{value ? <p className="text-mute">This collectible isn&apos;t in your wallet any more.</p> : error ? <p className="text-mute">{error}</p> : <Loading rows={1} />}</Screen>;
  return (
    <Screen title={nft.name} back="/nfts" foot={<Btn href={`/send?asset=${mint}`} disabled={nft.frozen}>Send</Btn>}>
      <div className="overflow-hidden rounded-[28px]"><NftPicture nft={nft} /></div>
      {nft.frozen && <p className="mt-4 text-sm text-warn">Its maker locked it, so it can&apos;t be sent.</p>}
      <Section>
        <Row icon={copied ? "check" : "copy"} label={copied ? "Address copied" : "Copy its address"} value={<span className="font-mono">{short(mint)}</span>} onClick={async () => { if (await copyText(mint)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }} />
        <Row icon={off ? "eye" : "eyeOff"} label={off ? "Show it again" : "Hide it"} onClick={() => setHidden(mint, !off)} />
        <Row icon="globe" label="See it on Solana Explorer" href={explorer("address", mint)} />
      </Section>
    </Screen>
  );
}
