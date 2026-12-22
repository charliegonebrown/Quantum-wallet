"use client";
import QRCode from "qrcode";
import { useMemo } from "react";
import { Mark } from "@/components/mark";

/** Where a code of each size has its small squares, by version. Every Talon code is well under version 8. */
const SPOTS = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42]];
const QUIET = 4;
/**
 * A QR code drawn in dots, with the mark in the middle: a quarter of it can be
 * missing. The squares that scanners look for stay plain and sharp: rounded,
 * or in dots, some scanners don't find them.
 */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, dots, squares, middle } = useMemo(() => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "Q" }), size = modules.size, middle = Math.floor(size * 0.1), last = size - 7;
    const eyes = [[0, 0], [0, last], [last, 0]], inEye = (r: number, c: number) => eyes.some(([a, b]) => r >= a && r < a + 7 && c >= b && c < b + 7);
    const line = SPOTS[(size - 17) / 4] ?? [], spots = line.flatMap((r) => line.map((c) => [r, c])).filter(([r, c]) => !inEye(r, c));
    let dots = "";
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (!modules.get(r, c) || inEye(r, c) || spots.some(([a, b]) => Math.abs(a - r) <= 2 && Math.abs(b - c) <= 2)) continue;
      if (Math.abs(r - (size - 1) / 2) <= middle && Math.abs(c - (size - 1) / 2) <= middle) continue;
      dots += `M${c + 0.5} ${r + 0.5}h.01`;
    }
    const ring = (x: number, y: number, w: number) => `M${x} ${y}h${w}v${w}h-${w}zm1 1v${w - 2}h${w - 2}v-${w - 2}z`, box = (x: number, y: number, w: number) => `M${x} ${y}h${w}v${w}h-${w}z`;
    const squares = [...eyes.map(([r, c]) => ring(c, r, 7) + box(c + 2, r + 2, 3)), ...spots.map(([r, c]) => ring(c - 2, r - 2, 5) + box(c, r, 1))].join("");
    return { size, dots, squares, middle: middle * 2 + 1 };
  }, [text]);
  const at = (size - middle) / 2;
  return (
    <div role="img" aria-label={label} className="mx-auto aspect-square w-full max-w-[272px] rounded-[26px] bg-bone text-ink">
      <svg viewBox={`-${QUIET} -${QUIET} ${size + QUIET * 2} ${size + QUIET * 2}`} className="h-full w-full" aria-hidden>
        <path d={dots} stroke="currentColor" strokeWidth=".94" strokeLinecap="round" />
        <path d={squares} fill="currentColor" fillRule="evenodd" />
        <svg x={at} y={at} width={middle} height={middle} viewBox="0 0 28 28"><Mark size={28} /></svg>
      </svg>
    </div>
  );
}
