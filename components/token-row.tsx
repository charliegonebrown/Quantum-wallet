"use client";
import { Link } from "@/components/link";
import { useEffect, useState } from "react";
import { Coin } from "@/components/ui";
import { readMint, type Token } from "@/lib/chain";
import { useHidden } from "@/lib/hidden";
import { DOTS, usePrivate } from "@/lib/private";
import { brief } from "@/lib/units";
import { useWatched } from "@/lib/watched";

/** One token on a list: opens its own screen. */
export function TokenRow({ mint, symbol, name, note, amount, decimals = 9 }: { mint?: string; symbol?: string; name: string; note?: string; amount?: bigint; decimals?: number }) {
  const hide = usePrivate();
  return (
    <Link href={mint ? `/token?mint=${mint}` : "/token"} className="flex items-center gap-3 py-3">
      <Coin mint={mint ?? "SOL"} symbol={symbol} />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{name}</span>{note && <span className="block truncate text-sm text-mute">{note}</span>}</span>
      {amount === undefined ? <span className="dots h-3 w-14" /> : <span className="shrink-0 font-medium">{hide ? DOTS : brief(amount, decimals)}{symbol && <span className="font-normal text-mute"> {symbol}</span>}</span>}
    </Link>
  );
}

/** NFTs are tokens too: one of a kind, with no decimals. */
export const isCollectible = (t: Token) => t.decimals === 0 && t.amount === 1n;

/** The tokens to show: held ones that aren't hidden, then any watched before holding them. */
export function useShownTokens(held?: Token[]) {
  const hidden = useHidden(), watched = useWatched(); const [extra, setExtra] = useState<{ mint: string; symbol: string; name: string; known: boolean }[]>([]);
  useEffect(() => {
    if (!held) return;
    const mine = new Set(held.map((t) => t.mint)); let gone = false;
    void Promise.all(watched.filter((m) => !mine.has(m) && !hidden.includes(m)).map((m) => readMint(m).catch(() => null))).then((list) => { if (!gone) setExtra(list.filter((x): x is NonNullable<typeof x> => !!x)); });
    return () => { gone = true; };
  }, [held, watched, hidden]);
  const visible = (held ?? []).filter((t) => !hidden.includes(t.mint));
  return { tokens: visible.filter((t) => !isCollectible(t)), collectibles: visible.filter(isCollectible), watching: extra };
}
