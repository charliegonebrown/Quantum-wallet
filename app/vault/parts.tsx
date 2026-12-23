"use client";
/** What the vault's screens share. */
import { useEffect, useState } from "react";
import { isCollectible } from "@/components/token-row";
import { span } from "@/components/ui";
import type { Token } from "@/lib/chain";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import type { FoundVault, VaultToken } from "@/lib/vault-client";
import type { VaultOp } from "@/lib/vault-ops";
import { short } from "@/lib/wallet";

export const message = (e: unknown) => (e as Error).message;
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const useNow = () => { const [now, setNow] = useState(() => Date.now() / 1000); useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []); return now; };

/** One of the forms on a vault. `asset` is the token it is about: empty for SOL. */
export type Part = {
  wallet: Stored; vault: FoundVault; asset: string; setAsset: (mint: string) => void;
  /** The list of tokens to choose from is open, over the form. */
  picking: boolean; pick: () => void; back: () => void; home: () => void; done: (note: string) => Promise<void>;
};
export const SOL = { mint: "", symbol: "SOL", decimals: 9 };
export const nameOf = (t: Token) => (isCollectible(t) ? `Collectible ${t.symbol}` : t.known ? t.name : t.symbol);
/** A token without a pocket has no limit of its own yet, so all of it waits. */
export const rulesOf = (token: VaultToken) => token.pocket ?? { limit: 0n, window: 0, spent: 0n, waiting: null };

/** Everything that waits in a vault, in words, with how to stop it. */
export function waitsIn(vault: FoundVault): { id: string; what: string; ready: number; token?: VaultToken; short: boolean; cancel: VaultOp }[] {
  const w = vault.waiting, list = [];
  if (w) list.push({
    id: `sol/${w.id}`, ready: w.ready, short: w.kind === "transfer" && w.amount > BigInt(vault.balance),
    what: w.kind === "transfer" ? `${formatUnits(w.amount, 9)} SOL to ${short(w.to)}` : `New rules: ${formatUnits(w.limit, 9)} SOL a day, ${span(w.delay)} wait${w.recovery !== vault.recovery ? ", and a different recovery key" : ""}`,
    cancel: { type: "cancel" as const, vault: vault.address, id: w.id.toString() },
  });
  for (const token of vault.tokens) {
    const w = token.pocket?.waiting;
    if (w) list.push({
      id: `${token.mint}/${w.id}`, token, ready: w.ready, short: w.kind === "transfer" && w.amount > token.amount,
      what: w.kind === "transfer" ? `${formatUnits(w.amount, token.decimals)} ${token.symbol} to ${short(w.to)}` : `New daily limit: ${formatUnits(w.limit, token.decimals)} ${token.symbol}`,
      cancel: { type: "cancelToken" as const, vault: vault.address, mint: token.mint, id: w.id.toString() },
    });
  }
  return list;
}

const DELAYS = [[60, "1 min (test)"], [3600, "1 hour"], [86400, "1 day"], [259200, "3 days"]] as const;
export const Waits = ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
  <div role="group" aria-label="Waiting period" className="flex flex-wrap gap-2">{DELAYS.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-panel text-silver"}`}>{text}</button>)}</div>
);
export const Heading = ({ children }: { children: React.ReactNode }) => <h2 className="text-balance font-display text-3xl font-semibold leading-tight">{children}</h2>;
export const Rows = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-4"><dt className="text-mute">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>;
export const Lost = ({ onClick }: { onClick: () => void }) => <button type="button" onClick={onClick} className="mt-4 min-h-11 w-full text-sm text-silver">Phone lost or stolen? Use a recovery file</button>;
