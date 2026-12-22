"use client";
/**
 * Talon's falcon as a cloud of dots in 3D: the mark's shape on a triangular
 * lattice, its beak standing forward and its brow swept back, turning slowly
 * and leaning toward a finger or the pointer. Canvas only, no libraries.
 */
import { useEffect, useRef } from "react";
import { BROW, EYES } from "@/components/mark";

/** Whether a point is inside a shape, read from a small picture of it: quicker than asking the path each time. */
function filled(shape: string) {
  const canvas = document.createElement("canvas"), size = 400, zoom = size / 100; canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!; ctx.scale(zoom, zoom); ctx.fill(new Path2D(shape));
  const { data } = ctx.getImageData(0, 0, size, size);
  return (x: number, y: number) => x >= 0 && y >= 0 && x < 100 && y < 100 && data[(((y * zoom) | 0) * size + ((x * zoom) | 0)) * 4 + 3] > 127;
}
const AROUND = Array.from({ length: 12 }, (_, a) => [Math.cos((a * Math.PI) / 6), Math.sin((a * Math.PI) / 6)]);

/** The points: x, y, z in the mark's 100-unit space, centred, and 1 for an eye's. */
function cloud(step = 1.32) {
  const face = filled(BROW), eyes = filled(EYES), row = (step * Math.sqrt(3)) / 2, out: number[] = [];
  /** How far in from the edge, up to `most`: the deeper, the thicker. */
  const depth = (x: number, y: number, most: number) => {
    let d = most;
    for (const [cx, cy] of AROUND) for (let r = step; r < d; r += step) if (!face(x + cx * r, y + cy * r)) { d = r; break; }
    return d;
  };
  for (let j = 0, y = 6; y < 94; y += row, j++) for (let i = -40; i <= 40; i++) {
    const x = 50 + (i + (j % 2 ? 0.5 : 0)) * step, u = x - 50, v = y - 48;
    if (face(x, y)) {
      const beak = Math.max(0, 1 - Math.abs(u) / 13) * Math.min(1, Math.max(0, (y - 30) / 22));
      const z = -0.0062 * u * u + 11 * beak * (1 - Math.max(0, y - 62) / 48), h = 4.6 * Math.sqrt(depth(x, y, 7) / 7);
      out.push(u, v, z + h, 0);
      if ((i + j) % 2 === 0) out.push(u, v, z - h, 0);
    } else if (eyes(x, y)) {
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
    // Dots go into sixteen layers, far to near, and each layer is one fill, however many dots.
    const LAYERS = 16, layers = Array.from({ length: LAYERS * 2 }, (): number[] => []);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, frame = 0, drawn = 0, visible = true; const lean = { x: 0, y: 0 }; let aim = { x: 0, y: 0 };
    const grey = Array.from({ length: LAYERS }, (_, i) => { const c = Math.round(54 + (i / (LAYERS - 1)) ** 1.6 * 192); return `rgb(${c},${c},${Math.min(255, c + 5)})`; });
    const draw = (t: number) => {
      // It turns slowly: thirty frames a second are plenty, and half the battery.
      if (!still && t - drawn < 30) { frame = requestAnimationFrame(draw); return; }
      drawn = t;
      lean.x += (aim.x - lean.x) * 0.06; lean.y += (aim.y - lean.y) * 0.06;
      const yaw = (still ? 0.32 : Math.sin(t / 2600) * 0.55) + lean.x * 0.4, pitch = (still ? 0 : Math.sin(t / 3900) * 0.08) + lean.y * 0.28;
      const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), scale = Math.min(w / 104, h / 92), far = 210;
      for (const layer of layers) layer.length = 0;
      for (let k = 0; k < count; k++) {
        const x = pts[k * 4], y = pts[k * 4 + 1], z = pts[k * 4 + 2], eye = pts[k * 4 + 3];
        const x1 = x * cy + z * syw, z1 = -x * syw + z * cy, y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, f = far / (far - z2);
        const near = Math.max(0, Math.min(1, (z2 + 26) / 42)), g = Math.round(near * (LAYERS - 1));
        layers[g * 2 + (eye ? 0 : 1)].push(w / 2 + x1 * f * scale, h / 2 + y2 * f * scale, scale * (eye ? 0.62 : 0.2 + near * 0.36));
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      layers.forEach((layer, i) => {
        if (!layer.length) return;
        // The eyes are bright at any depth.
        ctx.fillStyle = grey[i % 2 ? i >> 1 : LAYERS - 1]; ctx.beginPath();
        for (let q = 0; q < layer.length; q += 3) { ctx.moveTo(layer[q] + layer[q + 2], layer[q + 1]); ctx.arc(layer[q], layer[q + 1], layer[q + 2], 0, 6.2832); }
        ctx.fill();
      });
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const start = () => { cancelAnimationFrame(frame); drawn = 0; frame = requestAnimationFrame(draw); };
    const size = new ResizeObserver(([e]) => { dpr = Math.min(devicePixelRatio || 1, 2); w = e.contentRect.width; h = e.contentRect.height; canvas.width = w * dpr; canvas.height = h * dpr; start(); });
    const point = (e: PointerEvent) => { aim = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }; };
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); else cancelAnimationFrame(frame); });
    size.observe(canvas); seen.observe(canvas); addEventListener("pointermove", point, { passive: true });
    return () => { cancelAnimationFrame(frame); size.disconnect(); seen.disconnect(); removeEventListener("pointermove", point); };
  }, []);
  // A canvas holds on to the height it last had. In a box of its own, it shrinks when the screen needs the room.
  return <div className={`relative ${className}`}><canvas ref={ref} role="img" aria-label="Talon's falcon, drawn in dots" className="absolute inset-0 h-full w-full" /></div>;
}
