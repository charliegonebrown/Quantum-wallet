"use client";
import { isCollectible } from "@/components/token-row";
import { Coin, Icon, Sheet } from "@/components/ui";
import type { Token } from "@/lib/chain";
import { brief } from "@/lib/units";

/** What to send, chosen from what the wallet holds. */
export function TokenPicker({ tokens, sol, asset, pick, close }: { tokens: Token[]; sol?: bigint; asset: string; pick: (mint: string) => void; close: () => void }) {
  const row = (mint: string, name: string, amount?: string) => (
    <li key={mint}><button onClick={() => pick(mint)} aria-pressed={asset === mint} className="flex w-full items-center gap-3 py-3 text-left"><Coin mint={mint || "SOL"} /><span className="min-w-0 flex-1 truncate font-medium">{name}</span><span className="text-mute">{amount}</span>{asset === mint && <Icon n="check" s={18} />}</button></li>
  );
  return (
    <Sheet title="What to send" close={close}>
      <ul className="pb-2">{row("", "Solana", sol === undefined ? undefined : brief(sol, 9))}{tokens.map((t) => row(t.mint, isCollectible(t) ? `Collectible ${t.symbol}` : t.known ? t.name : t.symbol, brief(t.amount, t.decimals)))}</ul>
    </Sheet>
  );
}
