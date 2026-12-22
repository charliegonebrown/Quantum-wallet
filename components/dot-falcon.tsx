"use client";
/**
 * Talon's falcon as a cloud of dots in 3D: the mark's shape on a triangular
 * lattice, its beak standing forward and its brow swept back, turning slowly
 * and leaning toward a finger or the pointer. Canvas only, no libraries.
 */
import { useEffect, useRef } from "react";
import { BROW, EYES } from "@/components/mark";

/** The points: x, y, z in the mark's 100-unit space, centred, and 1 for an eye's. */
function cloud(step = 1.32) {
  const ctx = document.createElement("canvas").getContext("2d")!, face = new Path2D(BROW), eyes = new Path2D(EYES);
  const row = (step * Math.sqrt(3)) / 2, out: number[] = [];
  const inside = (x: number, y: number) => ctx.isPointInPath(face, x, y);
  /** How far in from the edge, up to `most`: the deeper, the thicker. */
  const depth = (x: number, y: number, most: number) => {
    let d = most;
    for (let a = 0; a < 12; a++) { const cx = Math.cos((a * Math.PI) / 6), cy = Math.sin((a * Math.PI) / 6); for (let r = step; r < d; r += step) if (!inside(x + cx * r, y + cy * r)) { d = r; break; } }
    return d;
  };
  for (let j = 0, y = 6; y < 94; y += row, j++) for (let i = -40; i <= 40; i++) {
    const x = 50 + (i + (j % 2 ? 0.5 : 0)) * step, u = x - 50, v = y - 48;
    if (inside(x, y)) {
      const beak = Math.max(0, 1 - Math.abs(u) / 13) * Math.min(1, Math.max(0, (y - 30) / 22));
      const z = -0.0062 * u * u + 11 * beak * (1 - Math.max(0, y - 62) / 48), h = 4.6 * Math.sqrt(depth(x, y, 7) / 7);
      out.push(u, v, z + h, 0);
      if ((i + j) % 2 === 0) out.push(u, v, z - h, 0);
    } else if (ctx.isPointInPath(eyes, x, y)) {
      // Round, like a lens.
      const cx = x > 50 ? 76.7 : 23.3, r = Math.hypot(x - cx, y - 58) / 12.6;
      out.push(u, v, -5 + 6 * Math.sqrt(Math.max(0, 1 - r * r)), 1);
    }
  }
  return Float32Array.from(out);
}

export function DotFalcon({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext("2d")!;
    const pts = cloud(), count = pts.length / 4;
    const sx = new Float32Array(count), sy = new Float32Array(count), sz = new Float32Array(count), order = Uint32Array.from({ length: count }, (_, k) => k);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, frame = 0, visible = true; const lean = { x: 0, y: 0 }; let aim = { x: 0, y: 0 };
    // Sixteen greys, far to near: one fill each, however many dots.
    const grey = Array.from({ length: 16 }, (_, i) => { const c = Math.round(54 + (i / 15) ** 1.6 * 192); return `rgb(${c},${c},${Math.min(255, c + 5)})`; });
    const draw = (t: number) => {
      lean.x += (aim.x - lean.x) * 0.06; lean.y += (aim.y - lean.y) * 0.06;
      const yaw = (still ? 0.32 : Math.sin(t / 2600) * 0.55) + lean.x * 0.4, pitch = (still ? 0 : Math.sin(t / 3900) * 0.08) + lean.y * 0.28;
      const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), scale = Math.min(w / 104, h / 92), far = 210;
      for (let k = 0; k < count; k++) {
        const x = pts[k * 4], y = pts[k * 4 + 1], z = pts[k * 4 + 2];
        const x1 = x * cy + z * syw, z1 = -x * syw + z * cy, y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, f = far / (far - z2);
        sx[k] = w / 2 + x1 * f * scale; sy[k] = h / 2 + y2 * f * scale; sz[k] = z2;
      }
      order.sort((a, b) => sz[a] - sz[b]);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      let shade = -1;
      for (let q = 0; q < count; q++) {
        const k = order[q], near = Math.max(0, Math.min(1, (sz[k] + 26) / 42)), eye = pts[k * 4 + 3], g = eye ? 15 : Math.round(near * 15);
        if (g !== shade) { if (shade >= 0) ctx.fill(); ctx.fillStyle = grey[g]; ctx.beginPath(); shade = g; }
        const r = scale * (eye ? 0.62 : 0.2 + near * 0.36);
        ctx.moveTo(sx[k] + r, sy[k]); ctx.arc(sx[k], sy[k], r, 0, 6.2832);
      }
      if (shade >= 0) ctx.fill();
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const start = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
    const size = new ResizeObserver(([e]) => { dpr = Math.min(devicePixelRatio || 1, 2); w = e.contentRect.width; h = e.contentRect.height; canvas.width = w * dpr; canvas.height = h * dpr; start(); });
    const point = (e: PointerEvent) => { aim = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }; };
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else cancelAnimationFrame(frame); });
    size.observe(canvas); seen.observe(canvas); addEventListener("pointermove", point, { passive: true });
    return () => { cancelAnimationFrame(frame); size.disconnect(); seen.disconnect(); removeEventListener("pointermove", point); };
  }, []);
  return <canvas ref={ref} role="img" aria-label="Talon's falcon, drawn in dots" className={className} />;
}
