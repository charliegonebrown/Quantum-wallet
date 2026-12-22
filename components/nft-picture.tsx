"use client";
import { useState } from "react";
import { Mark } from "@/components/mark";
import type { Nft } from "@/lib/chain";
/** A collectible's picture, through our own server; the mark where there is none. */
export function NftPicture({ nft }: { nft: Nft }) {
  const [broken, setBroken] = useState(false);
  return <span className="grid aspect-square place-items-center bg-raised text-mute">{nft.image && !broken ? <img src={nft.image} alt={nft.name} className="h-full w-full object-cover" onError={() => setBroken(true)} /> : <Mark size={56} />}</span>;
}
