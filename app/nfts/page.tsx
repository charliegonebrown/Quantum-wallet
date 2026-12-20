"use client";
import Link from "next/link";
import { useCallback } from "react";
import { Gate } from "@/components/gate";
import { Header, Mark } from "@/components/ui";
import { nfts, type Nft } from "@/lib/chain";
import { useHidden } from "@/lib/hidden";
import type { Stored } from "@/lib/vault";
import { useLive } from "@/lib/wallet";
export default function Page() { return <Gate>{(wallet) => <Gallery wallet={wallet} />}</Gate>; }
function Gallery({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => nfts(wallet.address), [wallet.address]);
  const { value, error } = useLive<Nft[]>(load, 60); const hidden = useHidden();
  const shown = value?.filter((n) => !hidden.includes(n.mint));
  return (
    <main>
      <Header title="Collectibles" back />
      <div className="px-5">
        {!shown ? <p className="text-mute">{error || "Loading…"}</p> : shown.length === 0 ? <p className="text-mute">No collectibles yet. Hidden ones are under Manage tokens.</p> : (
          <ul className="grid grid-cols-2 gap-3">
            {shown.map((n) => (
              <li key={n.mint}>
                <Link href={n.frozen ? "#" : `/send?asset=${n.mint}`} aria-disabled={n.frozen} className="block overflow-hidden rounded-[24px] bg-panel">
                  <div className="grid aspect-square place-items-center bg-raised text-silver">{n.image ? <img src={n.image} alt={n.name} loading="lazy" className="h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} /> : <Mark size={56} />}</div>
                  <p className="truncate px-3 pb-1 pt-2.5 text-sm font-medium">{n.name}</p>
                  <p className="px-3 pb-3 text-xs text-mute">{n.frozen ? "Locked by its maker" : "Tap to send"}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-sm text-mute">Pictures come from wherever the maker put them. Anyone can make an NFT that looks like a famous one.</p>
      </div>
    </main>
  );
}
