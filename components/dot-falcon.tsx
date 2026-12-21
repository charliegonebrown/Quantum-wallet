"use client";
/**
 * Talon's falcon as a cloud of dots in 3D: the mark's shape, given thickness
 * by how far each point is from its edge, wings swept back, turning slowly and
 * leaning toward a finger or the pointer. Canvas only, no libraries.
 */
import { useEffect, useRef } from "react";

const MARK = [
  "M29.5 26L21 15L4 8L7 20L15 25.5L8.5 26L13 35.5L21 36L16.5 40.5L23 47L29 40.5ZM35 40.5L41 47L47.5 40.5L43 36L51 35.5L55.5 26L49 25.5L57 20L60 8L43 15L34.5 26Z",
  "M32 8L37.8 12.5L38.6 19L35 24.5L36.2 38L39.5 50L32 58L24.5 50L27.8 38L29 24.5L25.4 19L26.2 12.5ZM27.4 14.2L31 16.8L28.4 17.8ZM35.6 17.8L33 16.8L36.6 14.2ZM32 18.6L33.9 20.8L32 25.5L30.1 20.8Z",
];

/** The points: x, y, z in the mark's 64-unit space, centred. */
function cloud(step = 0.72) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  const paths = MARK.map((d) => new Path2D(d));
  const n = Math.ceil(64 / step), inside = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * step + step / 2, y = j * step + step / 2;
    inside[j * n + i] = paths.some((p) => ctx.isPointInPath(p, x, y, "evenodd")) ? 1 : 0;
  }
  // How many cells to the nearest edge: the deeper inside, the thicker.
  const far = new Int16Array(n * n).fill(-1), queue: number[] = [];
  for (let k = 0; k < n * n; k++) if (!inside[k]) { far[k] = 0; queue.push(k); }
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], i = k % n, j = (k / n) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + a, jj = j + b, kk = jj * n + ii;
      if (ii >= 0 && jj >= 0 && ii < n && jj < n && far[kk] < 0) { far[kk] = far[k] + 1; queue.push(kk); }
    }
  }
  const out: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, d = far[k];
    if (!inside[k]) continue;
    const x = i * step + step / 2 - 32, y = j * step + step / 2 - 33;
    const sweep = -0.0065 * x * x; // wings swept back
    const h = 3.4 * Math.sqrt(Math.min(d, 7) / 7);
    out.push(x, y, sweep + h);
    if ((i + j) % 2 === 0) out.push(x, y, sweep - h);
    // The edge as a wall of dots, so it reads as solid when side-on.
    if (d === 1) for (let s = -1; s <= 1; s += 0.5) out.push(x, y, sweep + s * h);
  }
  return Float32Array.from(out);
}

export function DotFalcon({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext("2d")!;
    const pts = cloud(), count = pts.length / 3;
    const sx = new Float32Array(count), sy = new Float32Array(count), sz = new Float32Array(count), order = new Uint32Array(count);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, frame = 0, visible = true, lean = { x: 0, y: 0 }, aim = { x: 0, y: 0 };
    const size = () => {
      dpr = Math.min(devicePixelRatio || 1, 2); const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height; canvas.width = w * dpr; canvas.height = h * dpr;
    };
    const draw = (t: number) => {
      lean.x += (aim.x - lean.x) * 0.06; lean.y += (aim.y - lean.y) * 0.06;
      const yaw = (still ? 0.45 : Math.sin(t / 2600) * 0.62) + lean.x * 0.5, pitch = 0.16 + lean.y * 0.3;
      const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const scale = Math.min(w, h) / 70, D = 120;
      for (let k = 0; k < count; k++) {
        const x = pts[k * 3], y = pts[k * 3 + 1], z = pts[k * 3 + 2];
        const x1 = x * cy + z * syw, z1 = -x * syw + z * cy;
        const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
        const f = D / (D - z2);
        sx[k] = w / 2 + x1 * f * scale; sy[k] = h / 2 + y2 * f * scale; sz[k] = z2; order[k] = k;
      }
      order.sort((a, b) => sz[a] - sz[b]);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      for (let q = 0; q < count; q++) {
        const k = order[q], depth = Math.max(0, Math.min(1, (sz[k] + 8) / 16));
        const c = Math.round(62 + depth * 180); // #3e3e45 far, near white close
        ctx.fillStyle = `rgb(${c},${c},${Math.min(255, c + 6)})`;
        ctx.beginPath(); ctx.arc(sx[k], sy[k], scale * (0.16 + depth * 0.2), 0, 6.2832); ctx.fill();
      }
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const point = (e: PointerEvent) => { aim = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }; };
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; cancelAnimationFrame(frame); if (visible) frame = requestAnimationFrame(draw); });
    size(); seen.observe(canvas); addEventListener("resize", size); addEventListener("pointermove", point, { passive: true });
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); seen.disconnect(); removeEventListener("resize", size); removeEventListener("pointermove", point); };
  }, []);
  return <canvas ref={ref} role="img" aria-label="Talon's falcon, drawn in dots" className={className} />;
}
