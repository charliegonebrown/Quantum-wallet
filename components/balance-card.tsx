"use client";
import { useState } from "react";
import { Fingerprint, Pills } from "@/components/ui";
import { short, sol, type Tx } from "@/lib/wallet";

const RANGES = { "1D": 1, "1W": 7, "1M": 30, All: 0 } as const;
type Range = keyof typeof RANGES;
const W = 330, H = 120;

/** What the balance was after each transfer, worked back from what it is now. */
function steps(txs: Tx[], now: number): { time: number; value: number }[] {
  const points: { time: number; value: number }[] = []; let value = now;
  for (const t of txs) { if (!t.time) continue; points.unshift({ time: t.time, value: Math.max(0, value) }); value += t.kind === "sent" ? t.amount : -t.amount; }
  if (points.length) points.unshift({ time: 0, value: Math.max(0, value) });
  return points;
}

/** The chart before there is anything to draw: its dotted lines, and liquid at rest. */
function Empty() {
  // One period is as wide as the view, so moving by it loops without a seam.
  const wave = (level: number, height: number) => { const q = (W + 7) / 4; return `M0 ${level}${[0, 1, 2, 3].map(() => `q${q / 2} ${-height} ${q} 0t${q} 0`).join("")}V${H}H0Z`; };
  return (
    <svg viewBox={`0 -26 ${W + 7} ${H + 33}`} className="w-full overflow-hidden rounded-b-2xl" aria-hidden>
      {[0, 0.5, 1].map((g) => <line key={g} x1="0" x2={W + 7} y1={H * g} y2={H * g} stroke="#0b0b0a" strokeOpacity=".22" strokeDasharray="3 5" />)}
      <path className="wave-slow" d={wave(88, 12)} fill="#0b0b0a" fillOpacity=".08" /><path className="wave" d={wave(97, 9)} fill="#0b0b0a" fillOpacity=".13" />
    </svg>
  );
}

export function BalanceCard({ address, spendable, txs }: { address: string; spendable?: number; txs?: Tx[] }) {
  const [range, setRange] = useState<Range>("All"); const [at, setAt] = useState<number | null>(null);
  const now = (spendable ?? 0) / 1e9, today = Date.now() / 1000;
  const all = spendable === undefined || !txs ? [] : steps(txs, now);
  const first = all[1]?.time ?? today;
  const start = RANGES[range] ? today - RANGES[range] * 86400 : first - Math.max(60, (today - first) * 0.12);
  const before = all.filter((p) => p.time <= start).at(-1)?.value ?? 0;
  const line = [{ time: start, value: before }, ...all.filter((p) => p.time > start), { time: today, value: now }];
  const top = Math.max(...line.map((p) => p.value)) * 1.25 || 1;
  const x = (time: number) => ((time - start) / (today - start)) * W, y = (value: number) => H - (value / top) * H;
  const path = line.map((p, i) => (i ? `H${x(p.time).toFixed(1)}V${y(p.value).toFixed(1)}` : `M0 ${y(p.value).toFixed(1)}`)).join("");
  const time = at === null ? today : start + (at / W) * (today - start);
  const point = line.filter((p) => p.time <= time).at(-1) ?? line[0];
  const [whole, part] = spendable === undefined ? ["–", ""] : now.toFixed(4).split(".");
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.min(W, Math.max(0, ((e.clientX - box.left) / box.width) * (W + 7)))); };
  const px = x(time), bubble = Math.min(W - 34, Math.max(34, px));
  return (
    <section className="mt-5 rounded-[32px] gold p-5 text-ink">
      <div className="flex items-center justify-between text-sm font-medium"><span>Balance</span><span className="rounded-full gold-clear px-3 py-1 font-mono text-xs">{short(address)}</span></div>
      <div className="mt-2 flex items-center justify-between gap-3"><p className={`font-display font-semibold leading-none tracking-tight ${whole.length > 2 ? "text-[38px]" : "text-[52px]"}`}>{part ? Number(whole).toLocaleString("en-US") : whole}{part && <span className="text-3xl">.{part}</span>}<span className="ml-2 text-xl">SOL</span></p><Fingerprint address={address} size={54} className="text-ink" /></div>
      {all.length ? (
        <svg viewBox={`0 -26 ${W + 7} ${H + 33}`} className="mt-4 w-full touch-pan-y" role="img" aria-label={`Balance over time, now ${sol(spendable!)} SOL`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
          <defs><linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0b0b0a" stopOpacity=".22" /><stop offset="1" stopColor="#0b0b0a" stopOpacity="0" /></linearGradient></defs>
          {[0, 0.5, 1].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="#0b0b0a" strokeOpacity=".18" strokeDasharray="3 5" />)}
          <path d={`${path}V${H}H0Z`} fill="url(#fade)" /><path d={path} fill="none" stroke="#0b0b0a" strokeWidth="2.5" strokeLinejoin="round" />
          <line x1={px} x2={px} y1={y(point.value)} y2={H} stroke="#0b0b0a" strokeDasharray="3 4" /><circle cx={px} cy={y(point.value)} r="5" fill="#0b0b0a" stroke="#ffd500" strokeWidth="2" />
          <g transform={`translate(${bubble} ${y(point.value) - 20})`}><rect x="-34" y="-11" width="68" height="22" rx="11" fill="#0b0b0a" /><text textAnchor="middle" y="4" fontSize="12" fontWeight="600" fill="#ffd500">{point.value.toFixed(4)}</text></g>
        </svg>
      ) : (
        <div className="relative mt-4"><Empty /><p className="absolute inset-x-0 top-[26%] text-center text-[13px] font-medium">{txs ? "Your balance shows here after a deposit" : "Loading…"}</p></div>
      )}
      <div className="mt-4"><Pills dark options={Object.keys(RANGES) as Range[]} value={range} onChange={setRange} /></div>
    </section>
  );
}
