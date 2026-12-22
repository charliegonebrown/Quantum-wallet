"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/ui";
import { copyText } from "@/lib/copy";
import { DOTS, setPrivate, usePrivate } from "@/lib/private";
import { brief } from "@/lib/units";
import { short, type Tx } from "@/lib/wallet";

const COLS = 42, GAP = 8;
/** The balance in lamports at the end of each column, worked back from what it is now. */
function columns(txs: Tx[], now: number, days: number) {
  const today = Date.now() / 1000, dated = txs.filter((t) => t.time);
  const first = dated.at(-1)?.time ?? today;
  // From the first transaction there is, with a little before it, unless a shorter time was asked for.
  const start = days ? today - days * 86400 : first - Math.max(60, (today - first) * 0.1);
  return Array.from({ length: COLS }, (_, i) => {
    const time = start + ((i + 1) / COLS) * (today - start);
    return { time, value: Math.max(0, dated.reduce((value, t) => (t.time! > time ? value - t.sol : value), now)) };
  });
}
export type Point = { time: number; value: number };

/** The balance over time as a field of dots, lit up to what it was. Slide a finger across to read it. */
export function DotChart({ txs, now, days = 0, rows = 7, blank, onPoint }: { txs?: Tx[]; now?: number; days?: number; rows?: number; blank?: boolean; onPoint?: (p: Point | null) => void }) {
  const [at, setAt] = useState<number | null>(null);
  const list = txs && now !== undefined ? columns(txs, now, days) : [];
  const top = Math.max(1, ...list.map((p) => p.value));
  const lit = (i: number) => (blank || !list.length || !list[i].value ? 0 : Math.max(1, Math.round((list[i].value / top) * rows)));
  const dots = (cols: number[], on: boolean) => cols.map((i) => Array.from({ length: rows }, (_, r) => r).filter((r) => rows - r <= lit(i) === on).map((r) => `M${i * GAP + 4} ${r * GAP + 4}h.01`).join("")).join("");
  const all = Array.from({ length: COLS }, (_, i) => i), others = at === null ? all : all.filter((i) => i !== at);
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (blank || !list.length) return;
    const box = e.currentTarget.getBoundingClientRect(), i = Math.min(COLS - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * COLS)));
    setAt(i); onPoint?.(list[i]);
  };
  const leave = () => { setAt(null); onPoint?.(null); };
  return (
    <svg viewBox={`0 0 ${COLS * GAP} ${rows * GAP}`} className="block w-full touch-pan-y" role="img" aria-label="Balance over time" strokeLinecap="round" strokeWidth="4.4" onPointerDown={pick} onPointerMove={pick} onPointerUp={leave} onPointerLeave={leave} onPointerCancel={leave}>
      <defs><linearGradient id="past" gradientUnits="userSpaceOnUse" x1="0" x2={COLS * GAP} y1="0" y2="0"><stop offset="0" stopColor="#f2f2f5" stopOpacity=".35" /><stop offset="1" stopColor="#f2f2f5" /></linearGradient></defs>
      <path d={dots(all, false)} stroke="#f2f2f5" strokeOpacity=".1" />
      <path d={dots(others, true)} stroke={at === null ? "url(#past)" : "#9a9aa6"} />
      {at !== null && <path d={dots([at], true)} stroke="#f2f2f5" strokeWidth="6" />}
    </svg>
  );
}

const when = (time: number) => new Date(time * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** An amount in large type, its decimals smaller. */
export function Big({ units, decimals = 9, symbol = "SOL", most = 4 }: { units?: bigint; decimals?: number; symbol?: string; most?: number }) {
  const hide = usePrivate(), [whole, part] = units === undefined ? ["", ""] : brief(units, decimals, most).split(".");
  if (units === undefined) return <p className="dots mt-2 h-10 w-44" role="status" aria-label="Loading balance" />;
  return <p className={`break-all font-display font-semibold leading-none tracking-tight ${(whole + (part ?? "")).length > 9 ? "text-[36px]" : "text-[46px]"}`}>{hide ? <span className="tracking-[0.12em]">{DOTS}</span> : <>{whole}{part && <span className="text-[0.62em] text-silver">.{part}</span>}</>}<span className="ml-2 text-xl tracking-normal text-silver">{symbol}</span></p>;
}

export function BalanceCard({ address, spendable, txs }: { address: string; spendable?: number; txs?: Tx[] }) {
  const router = useRouter(), hide = usePrivate(); const [point, setPoint] = useState<Point | null>(null); const [copied, setCopied] = useState(false);
  const copy = async () => { if (await copyText(address)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } else router.push("/receive"); };
  return (
    <section aria-label="Balance" className="card mt-4 rounded-[28px] p-5">
      <div className="flex items-center justify-between text-sm">
        <button onClick={() => setPrivate(!hide)} aria-label={hide ? "Show balances" : "Hide balances"} className="-my-2 flex items-center gap-2 py-2 text-silver">{point ? when(point.time) : "Balance"}{!point && <Icon n={hide ? "eyeOff" : "eye"} s={17} />}</button>
        <button onClick={copy} aria-label={copied ? "Address copied" : "Copy your address"} className="-my-1 flex min-h-9 items-center gap-1.5 rounded-full bg-bone/10 px-3 font-mono text-xs">{copied ? "Copied" : short(address)}<Icon n={copied ? "check" : "copy"} s={14} /></button>
      </div>
      <div className="mb-5 mt-2 min-h-12"><Big units={point ? BigInt(Math.round(point.value)) : spendable === undefined ? undefined : BigInt(spendable)} /></div>
      <DotChart txs={txs} now={spendable} blank={hide} onPoint={setPoint} />
    </section>
  );
}
