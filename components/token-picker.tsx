"use client";
import { isCollectible } from "@/components/token-row";
import { Coin, Icon, Sheet } from "@/components/ui";
import type { Token } from "@/lib/chain";
import { brief } from "@/lib/units";

/** The token a form is about, and the way to choose another. */
export const AssetField = ({ label, mint, name, open }: { label: string; mint: string; name: string; open: () => void }) => (
  <div><p className="mb-2 text-sm text-mute">{label}</p><button type="button" onClick={open} aria-label={`${label}: ${name}. Change`} className="flex h-14 w-full items-center gap-3 rounded-2xl border border-raised px-3 text-left active:bg-panel"><Coin mint={mint || "SOL"} size={34} /><span className="min-w-0 flex-1 truncate font-medium">{name}</span><Icon n="down" s={16} /></button></div>
);

/** What to send, chosen from what there is. */
export function TokenPicker({ title = "What to send", tokens, sol, asset, pick, close }: { title?: string; tokens: Token[]; sol?: bigint; asset: string; pick: (mint: string) => void; close: () => void }) {
  const row = (mint: string, name: string, amount?: string) => (
    <li key={mint}><button onClick={() => pick(mint)} aria-pressed={asset === mint} className="flex w-full items-center gap-3 py-3 text-left"><Coin mint={mint || "SOL"} /><span className="min-w-0 flex-1 truncate font-medium">{name}</span><span className="text-mute">{amount}</span>{asset === mint && <Icon n="check" s={18} />}</button></li>
  );
  return (
    <Sheet title={title} close={close}>
      <ul className="pb-2">{row("", "Solana", sol === undefined ? undefined : brief(sol, 9))}{tokens.map((t) => row(t.mint, isCollectible(t) ? `Collectible ${t.symbol}` : t.known ? t.name : t.symbol, brief(t.amount, t.decimals)))}</ul>
    </Sheet>
  );
}
