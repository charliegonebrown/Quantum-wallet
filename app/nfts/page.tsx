"use client";
import { Link } from "@/components/link";
import { useCallback } from "react";
import { Gate } from "@/components/gate";
import { NftPicture } from "@/components/nft-picture";
import { Loading, Screen } from "@/components/ui";
import { nfts, type Nft } from "@/lib/chain";
import { useHidden } from "@/lib/hidden";
import type { Stored } from "@/lib/vault";
import { useLive } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Gallery wallet={wallet} />}</Gate>; }
function Gallery({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => nfts(wallet.address), [wallet.address]);
  const { value, error } = useLive<Nft[]>(load, 60, `nfts/${wallet.address}`); const hidden = useHidden();
  const shown = value?.filter((n) => !hidden.includes(n.mint));
  return (
    <Screen title="Collectibles" back="/">
      {!shown ? (error ? <p className="text-mute">{error}</p> : <Loading />) : shown.length === 0 ? <p className="text-mute">No collectibles yet. NFTs sent to this wallet show here.</p> : (
        <ul className="grid grid-cols-2 gap-3">{shown.map((n) => (
          <li key={n.mint}><Link href={`/nft?mint=${n.mint}`} className="block overflow-hidden rounded-[22px] bg-panel"><NftPicture nft={n} /><p className="truncate px-3.5 py-3 text-sm font-medium">{n.name}</p></Link></li>
        ))}</ul>
      )}
      <p className="mt-6 text-sm text-mute">Anyone can make an NFT that looks like a famous one.</p>
    </Screen>
  );
}
